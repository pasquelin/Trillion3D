import { subsurfaceCheckerboardOn } from '../../../../sdk-core/src/contracts/subsurfaceScatteringOptions.ts'
import { resetHistory, stampFor } from '../../gpu/core/stampOnSubmit.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  cameraSeen,
  NEVER_SEEN,
  previousCameraOf,
} from '../../frame/backend/state/previousCamera.ts'
import { viewState } from '../../frame/backend/state/viewState.ts'
import { wantsContractLighting } from '../../frame/prepare/lit.ts'
import { ledgerRoom } from '../../gpu/core/deviceLedger.ts'
import { retireDisposable } from '../../gpu/core/frameRetire.ts'
import type { Velocity } from '../../post/taa/velocity.ts'
import { lightingPhase } from '../../lighting/surfaceAtlas/lighting/phase.ts'
import {
  subsurfaceReadingOf,
  type SubsurfaceReading,
} from '../../lighting/subsurfaceProfile/viewProfiles.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { encodeKernels, drawRecombine } from './encode.ts'
import {
  subsurfaceGroups,
  historyState,
  type SubsurfaceGroups,
  type SubsurfaceNeeded,
} from './groups.ts'
import { writeSubsurfaceParams, type SubsurfaceImage } from './params.ts'
import {
  subOf,
  subsurfaceShapeOf,
  subsurfaceSpecOf,
  subsurfaceTilesOf,
  type SubsurfaceViewSpec,
} from './plan.ts'
import { subsurfacePrograms, subsurfaceReady, type ShapePipelines } from './pipelines.ts'
import type { SubsurfaceShape } from './shape.ts'
import { createProfileTable, type ProfileTable } from './table.ts'
import { ensureSubsurfaceView, subsurfaceViewBytes, type SubsurfaceView } from './view.ts'
import { SSS_PARAMS } from './layout.ts'
import { createSubsurfaceDebugPixel } from './debugPixel.ts'
import { debugCursor } from '../../lighting/lightSampling/cursor.ts'
import { MODEL_SWITCH } from '../../materials/surface/pixelModel.ts'
import { taaRenderJitter } from '../../post/taa/frame.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { subsurfaceRuns } from './wanted.ts'

/** What the settings, the accumulation and the targets' size decide: the shape of the programs, the spec of the view and the pipelines of
 *  the shape, made again only when one of the four moves. */
interface SubsurfacePlan {
  settings: SubsurfaceReading['settings']
  accumulates: boolean
  allocated: readonly [number, number]
  programs: ReturnType<typeof subsurfacePrograms>
  shape: SubsurfaceShape
  spec: SubsurfaceViewSpec
  pipelines: ShapePipelines
}

/**
 * A VIEW'S SUBSURFACE SCATTERING, as its passes hold it: the profile table they made on the GPU, the view's textures and buffers, and
 * what the quality history of the sampled scattering keeps from one image to the next — which of its pair was written last, whether it
 * holds an image, and the number of that image. The settings and the profiles it is drawn by are the view's reading, which the lighting
 * reads whatever the subsurface module says (`SubsurfaceReading`, `lighting/subsurfaceProfile/viewProfiles.ts`). Kept under the view's
 * own key (`subsurfaceStates`), counted in its bytes, made by the first image of the view that draws the pass on `device`.
 */
interface SubsurfaceScattering {
  readonly device: GPUDevice
  table: ProfileTable | undefined
  view: SubsurfaceView | undefined
  needed: SubsurfaceNeeded | undefined
  plan: SubsurfacePlan | undefined
  /** The history's texture written last (the next image reads it), whether it holds an image, the image it was drawn at and the
   *  temporal revision. */
  written: 0 | 1
  valid: boolean
  seen: number
  revision: number
  refusal: { key: string; bytes: number } | undefined
  why: string | undefined
  drawn: boolean
  /** The groups of the last image drawn, which the debug views draw over (`visualize.ts`). */
  groups: SubsurfaceGroups | undefined
  /** The reading of the pixel under the debug cursor (`subsurfaceDebugPixel`), made when it is first asked. */
  pixel: ReturnType<typeof createSubsurfaceDebugPixel> | undefined
  readonly words: Float32Array<ArrayBuffer>
  /** The bytes its textures, buffers and profile table hold, read from those it holds now. */
  readonly bytes: number
  /** Its table, textures, buffers and pixel reading given back, each retired with the image that may still name it
   *  (`retire`): the next image that draws the pass makes them again. */
  dispose(): void
}

function createSubsurfaceScattering(device: GPUDevice): SubsurfaceScattering {
  const state: SubsurfaceScattering = {
    device,
    table: undefined,
    view: undefined,
    needed: undefined,
    plan: undefined,
    written: 0,
    valid: false,
    seen: NEVER_SEEN,
    revision: -1,
    refusal: undefined,
    why: undefined,
    drawn: false,
    groups: undefined,
    pixel: undefined,
    words: new Float32Array(new ArrayBuffer(SSS_PARAMS.words * 4)),
    get bytes() {
      return (state.view?.bytes ?? 0) + (state.table?.bytes ?? 0)
    },
    dispose() {
      state.view?.dispose()
      retireDisposable(device, state.table)
      retireDisposable(device, state.pixel)
      state.view = state.table = state.pixel = undefined
      state.groups = undefined
      // The images in flight wrote into the textures let go.
      resetHistory(state, { valid: false })
    },
  }
  return state
}

/** Each view's subsurface scattering (`viewState`), made by its first image that draws the pass: released with the view, its
 *  resources given back (`SubsurfaceScattering.dispose`), and counted in the view's bytes (`viewStateBytes`). */
export const subsurfaceStates = viewState<SubsurfaceScattering>(
  (state) => state.dispose(),
  (state) => state.bytes,
)

/** The plan of the image, the one held while its four decisions stand. */
function planOf(
  state: SubsurfaceScattering,
  settings: SubsurfaceReading['settings'],
  programs: ReturnType<typeof subsurfacePrograms>,
  allocated: readonly [number, number],
  accumulates: boolean,
) {
  const held = state.plan
  if (
    held &&
    held.settings === settings &&
    held.accumulates === accumulates &&
    held.programs === programs &&
    held.allocated[0] === allocated[0] &&
    held.allocated[1] === allocated[1]
  )
    return held
  const shape = subsurfaceShapeOf(settings, accumulates)
  return (state.plan = {
    settings,
    accumulates,
    allocated,
    programs,
    shape,
    spec: subsurfaceSpecOf(shape, allocated, programs.tier1),
    pipelines: programs.shapes.of(shape),
  })
}

/** The plan of this image of `rt` (`planOf`), the same at its lighting and at its passes. */
const framePlan = (
  { gpu }: WebgpuPagesRuntime,
  state: SubsurfaceScattering,
  { settings }: SubsurfaceReading,
) =>
  planOf(
    state,
    settings,
    subsurfacePrograms(state.device),
    gpu.allocatedSize,
    !!gpu.temporal?.frame.active,
  )

/** Whether the programs of the state's plan are compiled. A view that never scattered has them swapped in: its surfaces are lit as
 *  plain ones until all landed, as while the pass's code is absent. One that scatters already, its settings moved to another shape,
 *  holds the frame on them: no lesser image keeps the scattering it shows. */
const planReady = ({ run }: WebgpuPagesRuntime, state: SubsurfaceScattering) =>
  subsurfaceReady(
    state.plan!.shape,
    state.plan!.pipelines,
    state.device,
    run.gate,
    state.view !== undefined,
  )

/** What an image needs of the frame, or nothing while it lacks any of it: the device, the G-buffer with the data of a profile pixel,
 *  the depth pyramid the image drew and a lit view. */
function neededOf(rt: WebgpuPagesRuntime, state: SubsurfaceScattering, table: ProfileTable) {
  const { gpu, vis, run } = rt
  const depth = vis.gpuHiz?.depth()
  const surfaces = gpu.surfaces
  if (!gpu.device || !surfaces?.hasSubsurface || !gpu.hdrView || !depth || !run.depthDrawn)
    return undefined
  if (!wantsContractLighting(rt) || !drawsLit(run.diagnostic)) return undefined
  const views = surfaces.views()
  const velocity = gpu.velocity
  const needed = (state.needed ??= {} as SubsurfaceNeeded)
  needed.device = gpu.device
  needed.color = gpu.hdrView
  needed.normals = views[1]
  needed.base = views[0]
  needed.flags = views[3]
  needed.data = surfaces.subsurfaceView
  needed.depth = depth
  needed.table = table.view
  needed.vectors = velocity && hasMeasuredVectors(velocity) ? velocity.vectors : undefined
  return needed
}

/** Whether the velocity pass is on and measured the vectors of this image. */
const hasMeasuredVectors = (velocity: Velocity) => velocity.active && velocity.measured

/** The image's words, refilled: the last image's sizes and camera, until a session's close. */
const image: SubsurfaceImage = frameRecord({
  drawn: [1, 1],
  allocated: [1, 1],
  sub: [1, 1],
  subDrawn: [1, 1],
  tiles: [1, 1],
  mips: 1,
  projection: [],
  perspective: true,
  viewProjection: [],
  before: undefined,
  frame: 0,
  jitter: [0, 0],
  vectors: false,
  historyValid: false,
})

/** The profile table, made again when the view's profiles or the sampling channel changed; the one held, its bytes counted on the
 *  view's from the image that made it — one that cannot scatter yet (no depth, programs compiling, the budget's refusal) holds it too. */
function refreshProfileTable(
  device: GPUDevice,
  state: SubsurfaceScattering,
  reading: SubsurfaceReading,
) {
  const { samplingChannel } = reading.settings
  if (
    state.table &&
    state.table.revision === reading.registeredRevision &&
    state.table.samplingChannel === samplingChannel
  )
    return state.table
  retireDisposable(device, state.table)
  const { profiles, registeredRevision } = reading
  return (state.table = createProfileTable(device, profiles, registeredRevision, samplingChannel))
}

/** Whether the image of `rt` scatters by the view's settings: the subsurface module runs (`subsurfaceRuns`), the settings' switch and
 *  scale leave the pass on, and the surfaces may carry a pixel of a subsurface model. The one rule of the pass and of the lighting's
 *  switches (`subsurfaceSwitches`). */
const scatters = (rt: WebgpuPagesRuntime, reading: SubsurfaceReading) =>
  subsurfaceRuns(rt) && reading.settings.enabled && !!rt.gpu.surfaces?.hasSubsurface

/** The view's state where its image scatters (`scatters`), made on the session's device by its first such image; none where it does
 *  not, a view that held a profile table or textures then giving them back. Either way it has drawn nothing yet this image. */
function scatteringState(rt: WebgpuPagesRuntime, reading: SubsurfaceReading) {
  const held = subsurfaceStates.get(rt.gpu)
  if (held) held.drawn = false
  const device = rt.gpu.device
  if (!device || !scatters(rt, reading)) {
    if (held && (held.view || held.table)) held.dispose()
    return undefined
  }
  if (held) return held
  const made = createSubsurfaceScattering(device)
  subsurfaceStates.set(rt.gpu, made)
  return made
}

/**
 * THE SCREEN-SPACE SUBSURFACE SCATTERING OF THE IMAGE (`encodeSubsurfaceScattering`), after the lighting and before the sky, the fog
 * and the transparents — the `beforeSky` point of the renderer's pass slots, the view's settings read at the head of the lit image
 * (`followSubsurfaceSettings`): the lit image rewritten at the pixels of the subsurface-profile model by their scattered diffuse light.
 * 1. The tiles that hold such a pixel are found and listed (`sssMark`, `sssLists`, `sssArgsTiles`); the setup (`sssSetupMain`,
 *    `sssSetupPass`) writes their diffuse light, depth and profile at the scattering's resolution and lists the tiles by how they scatter
 *    (`sssArgsScatter`); the mip chain of the diffuse light is made when enough tiles scatter by sampling.
 * 2. The sampled scattering (`sssSampledScatter`) and the separable scattering along each axis (`sssSeparableHorizontal`,
 *    `sssSeparableVertical`), then the variance update of the sampled one (`sssVariance`), leave the scattered light.
 * 3. The recombine draws the lighting rebuilt over the tiles (`sssRecombine`) into an image of its own and the copy writes it back
 *    onto the lit image (`sssCopy`).
 * Every dispatch and draw but the classification's and the setup's is indirect, sized by the counts the pass itself made: an image with
 * no pixel of the model scatters nothing. An image the pass cannot draw just now — programs still compiling, the budget's refusal,
 * the surfaces without data — is left as lit. A view the pass draws no more — the module off, the settings' switch off, no surface
 * of the model — gives back what it held.
 */
export function encodeSubsurfaceScattering(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu, run } = rt
  const reading = subsurfaceReadingOf(rt)
  const state = scatteringState(rt, reading)
  if (!state) return
  const { device } = state
  const { settings } = reading
  const needed = neededOf(rt, state, refreshProfileTable(device, state, reading))
  const { programs, shape, spec, pipelines } = framePlan(rt, state, reading)
  if (!needed || !planReady(rt, state)) return
  if (state.refusal?.key === spec.key && ledgerRoom(device) < state.refusal.bytes) return
  const view = ensureSubsurfaceView(state, device, spec)
  state.refusal = view ? undefined : { key: spec.key, bytes: subsurfaceViewBytes(spec) }
  if (!view) return
  fillImage(rt, state, cam, shape.half, spec.sub, spec.mips)
  writeSubsurfaceParams(state.words, settings, shape.checker && settings.neighborValidation, image)
  device.queue.writeBuffer(view.buffers.params, 0, state.words)
  const groups = subsurfaceGroups(view, programs, needed)
  state.groups = groups
  encoder.clearBuffer(view.buffers.counts)
  encoder.clearBuffer(view.buffers.masks)
  const written = state.valid ? ((1 - state.written) as 0 | 1) : 0
  encodeKernels(encoder, view, groups, pipelines, shape, historyState(state.valid, written), image)
  if (settings.debugPixel && !shape.half) {
    // The pixel under the debug cursor (the middle of the image where none is set), read before the recombine rewrites the lit image.
    const [x, y] = debugCursor(rt, gpu.targetSize)
    const pixel = (state.pixel ??= createSubsurfaceDebugPixel(device))
    pixel.encode(encoder, run.frame, shape, groups.common, needed.color, view.textures.pass2, x, y)
  } else state.pixel?.forget()
  drawRecombine(encoder, view, groups, pipelines, gpu.hdrView!)
  // The history the next image reads, once this one is submitted (`stampFor`).
  if (!shape.forceSeparable) {
    const next = stampFor(encoder, state)
    next.set('written', written)
    next.set('valid', true)
    next.set('seen', run.images)
  }
  state.drawn = true
}

/** Refills the image's words and notes the revision of the temporal state this image was drawn at (a cut drops the history). */
function fillImage(
  rt: WebgpuPagesRuntime,
  state: SubsurfaceScattering,
  cam: EngineCamera,
  half: boolean,
  sub: readonly [number, number],
  mips: number,
) {
  const { gpu, run } = rt
  image.drawn = gpu.targetSize
  image.allocated = gpu.allocatedSize
  image.sub = sub
  subOf(gpu.targetSize, half, image.subDrawn)
  subsurfaceTilesOf(gpu.targetSize, half, image.tiles)
  image.mips = mips
  image.projection = cam.projection
  image.perspective = cam.perspective > 0.5
  image.viewProjection = cam.viewProjection
  const before = cameraSeen(previousCameraOf(rt), state.seen)
  image.before = before?.viewProjection
  image.frame = lightingPhase(rt)
  taaRenderJitter(rt, image.jitter)
  image.vectors = !!gpu.velocity && hasMeasuredVectors(gpu.velocity)
  // A cut, or a history whose image is not the one before: dropped, and so are the stamps in flight.
  if (run.gate.temporalRevision !== state.revision || (state.valid && !before))
    resetHistory(state, { valid: false })
  state.revision = run.gate.temporalRevision
  image.historyValid = state.valid
}

/**
 * The switches the lighting's view uniform holds of the pass this image (`MODEL_SWITCH`, `PassSlotCode.switches`): whether it runs —
 * the lit image's alpha is then the diffuse light's luminance, the surface's colour multiplied back after the scattering — and whether
 * the lit image holds the checkerboard (`SSS_LIT_WGSL`). None while the module is off, as none while the code is absent or its
 * programs compile (`planReady`): a subsurface-profile pixel is then lit as a plain surface, the image the settings' switch off
 * draws.
 */
export function subsurfaceSwitches(rt: WebgpuPagesRuntime) {
  const reading = subsurfaceReadingOf(rt)
  const state = scatteringState(rt, reading)
  if (!state) return 0
  framePlan(rt, state, reading)
  if (!planReady(rt, state)) return 0
  return (
    MODEL_SWITCH.subsurfaceScattering |
    (subsurfaceCheckerboardOn(reading.settings) ? MODEL_SWITCH.subsurfaceCheckerboard : 0)
  )
}

/** What the debug views of the subsurface scattering draw from: the groups of the last image the pass drew, none if it drew none this
 *  image, with the view's profiles and settings. */
export function subsurfaceDebugSource(rt: WebgpuPagesRuntime) {
  const state = subsurfaceStates.get(rt.gpu)
  const reading = rt.gpu.subsurface
  return state?.drawn && state.groups && reading
    ? {
        groups: state.groups,
        profiles: reading.profiles,
        settings: reading.settings,
        pixel: state.pixel,
      }
    : undefined
}

/** Requests mapping of the pixel reading, once the frame that copied it is submitted (`PassSlotCode.submitted`). */
export const subsurfaceDebugSubmitted = (rt: { gpu: WebgpuPagesRuntime['gpu'] }) =>
  subsurfaceStates.get(rt.gpu)?.pixel?.submitted()
