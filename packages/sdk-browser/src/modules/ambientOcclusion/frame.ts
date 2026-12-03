import { joined, type JoinedObject } from '../../../../sdk-core/src/runtime/joined.ts'
import { resetStamps } from '../../gpu/core/stampOnSubmit.ts'
import {
  AMBIENT_OCCLUSION_RULES,
  resolveAmbientOcclusion,
  type AmbientOcclusionMode,
  type AmbientOcclusionSettings,
  type IndirectLightState,
} from '../../../../sdk-core/src/contracts/ambientOcclusionOptions.ts'
import { settingsWatch } from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { AmbientOcclusionFrameMetrics } from '../../../../sdk-core/src/contracts/shadowMetrics.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { imagesSinceChange } from '../../frame/render/noiseFrame.ts'
import {
  cameraSeen,
  NEVER_SEEN,
  previousCameraOf,
} from '../../frame/backend/state/previousCamera.ts'
import { wantsContractLighting } from '../../frame/prepare/lit.ts'
import { ledgerRoom } from '../../gpu/core/deviceLedger.ts'
import { viewState } from '../../frame/backend/state/viewState.ts'
import { lightingPhase } from '../../lighting/surfaceAtlas/lighting/phase.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { readViewProbeSetting } from '../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { encodeHairSkyAo, releaseHairSkyAo } from '../hair/skyAo/engine.ts'
import { occlusionMode, occlusionRuns } from './wanted.ts'
import { discMethod } from './discFrame.ts'
import {
  createHorizonHistory,
  horizonMethod,
  forgettingImages,
  settlingImages,
  type HorizonHistory,
} from './horizon/frame.ts'
import type { AoMethod, AoNeeded } from './method.ts'
import type { AoImage } from './params.ts'
import {
  denoiseRayTracedAo,
  RAY_TRACED_AO_SETTLING_IMAGES,
} from './rayTraced/rayTracedAoDenoise.ts'
import {
  releaseRayTracedAo,
  rayTracedAoStage,
  rayTracedMethod,
} from './rayTraced/rayTracedAoMethod.ts'
import { aoTextureNamed, aoViewBytes, ensureAoView, type AoView, type AoViewSpec } from './view.ts'

/** The method the settings ask for, made for them (the horizon method over the history the state keeps). */
const methodOf = (settings: AmbientOcclusionSettings, history: HorizonHistory): AoMethod =>
  settings.method === 'horizon' ? horizonMethod(settings, history) : discMethod(settings)

/** The view a refused spec asked for and the bytes it would take: asked again once the device's room holds them, or the spec moves. */
interface Refusal {
  readonly spec: AoViewSpec
  readonly bytes: number
}

/** The occlusion a view keeps: its settings read once and again when one moved, the method they make — over the history the
 *  horizon method keeps through a change of settings —, the textures it draws, what the lighting reads this image (`output`: none
 *  where the image drew none, `why` then names the budget's refusal where that was the cause) and the objects an image
 *  refills instead of making. Kept under the view's own key (`occlusions`), counted in its bytes. */
export interface AmbientOcclusion extends JoinedObject {
  readonly watch: ReturnType<typeof settingsWatch<typeof AMBIENT_OCCLUSION_RULES>>
  settings: AmbientOcclusionSettings
  method: AoMethod
  /** The ray-traced method, made for the settings (`settings.rayTraced`): the image draws it in the place of `method` where the scene trace is there for it (`rayTracedAoStage`). */
  rayTraced: AoMethod
  /** Whether the last image's occlusion was the ray-traced one, denoised with a history over the images. */
  denoised: boolean
  readonly history: HorizonHistory
  /** What the image's indirect light is, read each image (`occlusionMode`) into this one object: none is made a frame. */
  readonly indirect: IndirectLightState
  /** What an image needs of the frame and what the passes are told of it: filled once, refilled each image. */
  needed: AoNeeded | undefined
  readonly image: AoImage
  view: AoView | undefined
  output: GPUTextureView | undefined
  /** How the lighting applies the texture this image — its mode's code and share (`DeferredLighting.setAmbientOcclusion`) — and
   *  why a view could not be made: the budget's reason. */
  code: number
  amount: number
  why: string | undefined
  refusal: Refusal | undefined
  /** The revision of the temporal state the last image was drawn at: another one drops the horizon method's history. */
  revision: number
  /** Bytes the textures hold. */
  readonly bytes: number
  /** What the frame's metrics last published of it (`ambientOcclusionMetrics`): made anew only
   *  where a value moved, never rewritten, so a result a caller holds stays its own. */
  metrics: AmbientOcclusionFrameMetrics | undefined
  /** Gives the textures back. */
  dispose(): void
}

/** An occlusion with nothing drawn yet. */
function createAmbientOcclusion(): AmbientOcclusion {
  const watch = settingsWatch(AMBIENT_OCCLUSION_RULES)
  const settings = resolveAmbientOcclusion(watch.read({}))
  const history = createHorizonHistory()
  const state: AmbientOcclusion = joined({
    watch,
    settings,
    method: methodOf(settings, history),
    rayTraced: rayTracedMethod(settings.rayTraced),
    denoised: false,
    history,
    indirect: { bounce: false, nearOcclusion: true },
    needed: undefined,
    image: {
      view: [0, 0],
      extent: [0, 0],
      projection: [],
      world: [],
      perspective: true,
      noiseIndex: 0,
      counted: NEVER_SEEN,
      frame: 0,
      viewProjection: [],
      historyCut: false,
      before: undefined,
      accumulates: false,
    },
    view: undefined,
    output: undefined,
    code: 0,
    amount: 0,
    why: undefined,
    refusal: undefined,
    revision: -1,
    metrics: undefined,
    get bytes() {
      return state.view?.bytes ?? 0
    },
    dispose() {
      state.view?.dispose()
      state.view = state.output = undefined
      history.view = undefined
      history.valid = false
      history.images = 0
      history.seen = NEVER_SEEN
      // The images in flight drew on the textures let go: none of their stamps is applied.
      resetStamps(history)
    },
  })
  return state
}

/** Each view's occlusion (`viewState`), made by its first image that encodes it: released with the view, its textures
 *  given back (`AmbientOcclusion.dispose`), and counted in the view's bytes (`viewStateBytes`). */
export const occlusions = viewState<AmbientOcclusion>(
  (state) => state.dispose(),
  (state) => state.bytes,
)

/** A view's share of the GPU group as the release reads it: its key, and the strands' view on
 *  which the occlusion's code lays their sky occlusion. */
type ViewShare = { viewKey?: object } & Parameters<typeof releaseHairSkyAo>[0]

/** A view parked or let go (`PassSlotCode.releaseView`), the module's stop (`releaseOcclusion`) or
 *  an image of a view with the module off (`drawOff`): what the occlusion holds for the view of
 *  `gpu` given back — its state (`occlusions`: its textures, uniforms and bind groups, the horizon
 *  search's history), its ray-traced method's uniforms, groups and denoiser history, and the
 *  strands' sky occlusion its code laid on the view (`releaseHairSkyAo`: their texture at the
 *  occlusion's size, its parameters and group) —, each retired with the image that may still name
 *  it. Whether it held any. A view with no key of its own held no state, and is given none. */
export function releaseOcclusionView(gpu: ViewShare) {
  const strands = releaseHairSkyAo(gpu)
  if (!gpu.viewKey) return strands
  releaseRayTracedAo(gpu)
  return occlusions.release(gpu) || strands
}

/** Whether the view's occlusion still builds its temporal history: the last image drew the horizon method with its temporal filter,
 *  and fewer images than it takes to bring the history within a tenth of its limit (`settlingImages`) were drawn on it, or fewer than it takes
 *  the history to forget a change since the view last changed (`forgettingImages`, `imagesSinceChange`) — a quiet view is drawn again till then,
 *  not held on an occlusion of one image, two directions a pixel and a phase of the turn, nor on the residue of the light before a caster stopped. */
export function ambientOcclusionSettling(rt: WebgpuPagesRuntime) {
  const state = occlusions.get(rt.gpu)
  if (!state?.output) return false
  // The ray-traced occlusion's denoiser accumulates one sample an image up to its limit.
  if (state.denoised) return imagesSinceChange(rt.run) < RAY_TRACED_AO_SETTLING_IMAGES
  const { method, horizon } = state.settings
  return (
    method === 'horizon' &&
    horizon.temporal &&
    (state.history.images < settlingImages(horizon.blend) ||
      imagesSinceChange(rt.run) < forgettingImages(horizon.blend))
  )
}

/** What an image needs of the frame to draw the occlusion, or nothing while it lacks any of it: the device, the G-buffer, the
 *  depth pyramid the image drew, a lit view and the lighting's stand-in; the vectors of motion where the velocity stage
 *  measured them. The state's one object, refilled. */
function neededOf(rt: WebgpuPagesRuntime, state: AmbientOcclusion) {
  const { gpu, vis, run } = rt
  const depth = vis.gpuHiz?.depth()
  if (!gpu.device || !gpu.surfaces || !gpu.deferred || !depth || !run.depthDrawn) return undefined
  if (!wantsContractLighting(rt) || !drawsLit(run.diagnostic)) return undefined
  const { velocity } = gpu
  const needed = (state.needed ??= {
    device: gpu.device,
    normals: gpu.surfaces.views()[1],
    depth,
    empty: gpu.deferred.placeholders.ambientOcclusion,
    vectors: undefined,
    rt,
    traced: undefined,
  })
  needed.device = gpu.device
  needed.normals = gpu.surfaces.views()[1]
  needed.depth = depth
  needed.empty = gpu.deferred.placeholders.ambientOcclusion
  needed.vectors = velocity?.active && velocity.measured ? velocity.vectors : undefined
  needed.rt = rt
  needed.traced = undefined
  return needed
}

/** What the lighting does with the occlusion this image (`DeferredLighting.setAmbientOcclusion`) in a mode that draws it:
 *  the mode's code — 1 for the scene's emission and sky light, 2 for the view probes' light — and the share it
 *  applies at, written on the state. */
function applyOf(
  rt: WebgpuPagesRuntime,
  state: AmbientOcclusion,
  mode: Exclude<AmbientOcclusionMode, 'none'>,
) {
  state.code = mode === 'scene' ? 1 : 2
  state.amount =
    mode === 'scene'
      ? state.settings.staticFraction
      : readViewProbeSetting(rt, 'viewProbeOcclusionIntensity')
}

/** The module off (`occlusionRuns`): what the view still holds of the occlusion given back
 *  (`releaseOcclusionView`, the strands' sky occlusion with it, of a view the module's stop never
 *  walked too — a capture's own) — none once the stop gave it back —, no record made nor settings
 *  read, and the lighting told none, its stand-in bound; the metric reads the row's of a view that
 *  draws none (`occlusionIdleMetric`). */
function drawOff(
  gpu: WebgpuPagesRuntime['gpu'],
  deferred: NonNullable<WebgpuPagesRuntime['gpu']['deferred']>,
) {
  releaseOcclusionView(gpu)
  deferred.setAmbientOcclusion(0, 0)
}

/** The image drew no occlusion: the lighting is told none, whatever the texture it read last. */
function drawNone(
  state: AmbientOcclusion,
  deferred: NonNullable<WebgpuPagesRuntime['gpu']['deferred']>,
) {
  state.output = undefined
  state.denoised = false
  state.code = state.amount = 0
  deferred.setAmbientOcclusion(0, 0)
}

/** The occlusion of the view of `rt`, made at its first reading, its settings read and, where one
 *  moved, its method and its ray-traced method made again for them. */
function followedOcclusion(rt: WebgpuPagesRuntime) {
  let state = occlusions.get(rt.gpu)
  if (!state) occlusions.set(rt.gpu, (state = createAmbientOcclusion()))
  const values = state.watch.read(rt.context)
  if (state.watch.moved) {
    state.settings = resolveAmbientOcclusion(values)
    state.method = methodOf(state.settings, state.history)
    state.rayTraced = rayTracedMethod(state.settings.rayTraced)
  }
  return state
}

/**
 * The code's ask at each frame's entry and at the preparation's end (`PassSlotCode.ask`, called
 * where the image wants the occlusion): the programs of the search the settings name
 * (`AoMethod.ready`) where its mode draws one, asked before the session's first image — the
 * preparation waits for them, so no image is held on them —, started after it. Before, they were
 * first asked by the encode of an image, so the image after it, the view still loading, was held
 * on them. The ray-traced method's stage is asked by its own reading (`rayTracedAoStage`); the
 * search stays its fallback, asked with it. Allocation-free once the view's state is made.
 */
export function askAmbientOcclusion(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const state = followedOcclusion(rt)
  if (occlusionMode(rt, state.settings, false, state.indirect) === 'none') return
  state.method.ready(device, rt.run.gate)
}

/**
 * THE AMBIENT OCCLUSION OF THE IMAGE (`encodeAmbientOcclusion`), after the depth pyramid and before the lighting, which
 * reads the texture it leaves (`DirectLightResources.ambientOcclusion`) and applies it as the mode says
 * (`ambientOcclusionMode`: where no global illumination is on, or, asked, over the probes' light). An image the mode draws
 * nothing in — the switch off, an intensity of 0, no resolution, the bounce with the probes' own occlusion — keeps no
 * texture, makes no pass and binds nothing but the lighting's stand-in; one that cannot draw it just now — programs still
 * compiling, no depth drawn this image, the budget's refusal (not asked again until the device's room holds the view) — is lit
 * without it, its textures kept through a frame that lacks the depth. The method the settings name (`ambientOcclusionAlgorithm`)
 * draws the passes. The module off, nothing of it is read, kept nor drawn (`drawOff`).
 */
export function encodeAmbientOcclusion(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu } = rt
  const deferred = gpu.deferred
  if (!deferred) return
  if (!occlusionRuns(rt)) return drawOff(gpu, deferred)
  const state = followedOcclusion(rt)
  // The ray-traced method takes the image where it is wanted and the lighting made the scene trace for it; else the search is drawn, as its own switch says.
  const traced = state.settings.rayTraced.wanted ? rayTracedAoStage(rt) : undefined
  const { settings } = state
  const mode = occlusionMode(rt, settings, !!traced, state.indirect)
  if (!traced) {
    releaseRayTracedAo(gpu)
    state.denoised = false
  }
  if (mode === 'none') {
    state.dispose()
    state.why = state.refusal = undefined
    return drawNone(state, deferred)
  }
  const method = traced ? state.rayTraced : state.method
  const inputs = neededOf(rt, state)
  if (!inputs || !method.ready(inputs.device, rt.run.gate)) return drawNone(state, deferred)
  inputs.traced = traced
  const spec = method.spec(gpu.allocatedSize, !!gpu.temporal?.frame.active)
  const { refusal } = state
  if (refusal?.spec === spec && ledgerRoom(inputs.device) < refusal.bytes)
    return drawNone(state, deferred)
  const view = ensureAoView(state, inputs.device, spec)
  state.refusal = view ? undefined : { spec, bytes: aoViewBytes(spec) }
  if (!view) return drawNone(state, deferred)
  state.output = method.draw(encoder, view, inputs, imageOf(rt, cam, method.extent, state))
  state.denoised =
    !!traced && denoiseRayTracedAo(rt, encoder, cam, settings.rayTraced, state.output)
  // The strands darken the surfaces about them (`hairSkyAO`): the occlusion the lighting reads is the least of the two.
  const drawn = aoTextureNamed(view.spec, 'ao')
  if (drawn && state.output)
    state.output =
      encodeHairSkyAo(
        rt,
        inputs.device,
        encoder,
        state.output,
        drawn.size,
        inputs.normals,
        settings,
      ) ?? state.output
  applyOf(rt, state, mode)
  deferred.setAmbientOcclusion(state.code, state.amount)
}

/** Refills the image's words — what the passes tell of it — and notes the revision it was drawn at. */
function imageOf(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  extent: AoImage['extent'],
  state: AmbientOcclusion,
) {
  const { image } = state
  image.view = rt.gpu.targetSize
  image.extent = extent
  image.projection = cam.projection
  image.world = cam.world
  image.perspective = cam.perspective > 0.5
  image.noiseIndex = lightingPhase(rt)
  image.frame = rt.run.frame
  image.counted = rt.run.images
  image.viewProjection = cam.viewProjection
  image.accumulates = !!rt.gpu.temporal?.frame.active
  // The camera the history's image was drawn with: the view's, where that image is the one before; a history that skipped an
  // image holds none and starts again, as after a cut.
  image.before = cameraSeen(previousCameraOf(rt), state.history.seen)
  image.historyCut =
    rt.run.gate.temporalRevision !== state.revision || (state.history.valid && !image.before)
  state.revision = rt.run.gate.temporalRevision
  return image
}

/** What the frame's metrics publish of the occlusion: which method, whether the image drew it, the bytes it holds and, where a
 *  view could not be made, the budget's reason — the record the state last published (`AmbientOcclusion.metrics`) while none of
 *  them moved, so a read at rest makes none; a new one where one did, the one a caller holds never rewritten. */
export function ambientOcclusionMetrics(state: AmbientOcclusion | undefined) {
  if (!state) return undefined
  const { method } = state.settings
  const drawn = state.output !== undefined,
    { bytes } = state,
    why = state.why ?? null
  const last = state.metrics
  if (last?.method === method && last.drawn === drawn && last.bytes === bytes && last.why === why)
    return last
  return (state.metrics = { method, drawn, bytes, why })
}
