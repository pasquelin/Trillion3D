import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { multiplyMatrix4, negateRowMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import {
  SCREEN_SPACE_TRACING_RULES,
  resolveScreenSpaceMethod,
  screenIndirectOn,
  screenReflectionsOn,
} from '../../../../sdk-core/src/contracts/screenSpaceTracingOptions.ts'
import {
  resolveSettings,
  readSettingsStamped,
  settingsRevision,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import { reflects } from '../../frame/backend/state/viewOverrides.ts'
import { exposureChange, preExposureOf } from '../../post/exposure/pre.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import type { LandingGate } from '../deferred/compileLedger.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { skyLightReadOf } from '../../frame/render/skyLightState.ts'
import { noiseFrame } from '../../frame/render/noiseFrame.ts'
import { wantsContractLighting } from '../../frame/prepare/lit.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { viewProbeVectors } from '../bounce/screen/vectorSource.ts'
import {
  createScreenSpaceTargets,
  createScreenSpaceViewBuffer,
  encodeHalfResColor,
  encodeReducedColor,
  encodeScreenDiffuse,
  encodeScreenReflectionCompose,
  encodeScreenReflectionTemporal,
  encodeScreenReflections,
  screenReflectionProgramsStarted,
  type ScreenSpaceInputs,
  type ScreenSpaceTargets,
} from './frame.ts'
import {
  SCREEN_REFLECTION_LEVEL_CODE,
  pixelRadiusScale,
  reducedColorScaleBias,
  reducedColorSize,
  previousScreenScaleBias,
  screenReflectionParams,
} from './screenSpaceQuality.ts'
import {
  createDenoiseMeta,
  createDenoiseSignal,
  encodeDenoise,
  encodeDenoiseKeep,
  keptDepthBefore,
  type DenoiseMeta,
  type DenoiseRun,
  type DenoiseSignalState,
  type DenoiseSource,
} from './denoise/frame.ts'
import type { DenoiseSignal } from './denoise/signalWgsl.ts'
import { denoiseRun } from './denoise/run.ts'
import {
  SCREEN_SPACE_VIEW_WORDS,
  writeScreenSpaceView,
  type ScreenSpaceViewFields,
} from './screenSpaceView.ts'
import { turnOnSubmit } from '../../gpu/core/turnOnSubmit.ts'
import { followsLast } from '../../frame/loop/imageNumber.ts'
import { retire, retireDisposable } from '../../gpu/core/frameRetire.ts'
import { madeTextureBytes } from '../../gpu/core/textureBytes.ts'
import type { HeldImage } from '../reflections/litImage.ts'
import {
  screenReflectionPlan,
  screenReflectionTemporalRequired,
  screenReflectionTurn,
  screenReflectionTileMaxRoughness,
} from './settings.ts'
import {
  screenIndirectHistoryMost,
  screenReflectionHistoryMost,
  stampScreenHistory,
} from './settling.ts'

/** What a runtime keeps of the screen-space traces: the targets of its size, the view uniform and the sampler of the image held. */
interface Held {
  /** The device the resources are made on: the release retires them there. */
  device: GPUDevice
  targets: ScreenSpaceTargets
  /** What the targets were made for — the image's size, the indirect light's ratio and the
   *  stencil —, compared by number at each image (`heldFor`). */
  width: number
  height: number
  ratio: 1 | 2
  withStencil: boolean
  view: GPUBuffer
  sampler: GPUSampler
  /** The bilinear sampler the half-resolution image is read with. */
  bilinear: GPUSampler
  /** The turn of the reflections' temporal history, and the view's image that last wrote it (`turnOnSubmit`). */
  turn: number
  lastFrame: number
  /** The inputs written for the image `inputsFrame`: the passes beside the traces read them as they are. */
  inputs?: ScreenSpaceInputs
  inputsFrame?: number
  /** The denoiser's state: a signal's textures, the surface kept for the accumulation, the occlusion of a denoiser that is off (all ones). */
  denoise: {
    signals: Partial<Record<DenoiseSignal, DenoiseSignalState>>
    meta?: DenoiseMeta
    white?: { texture: GPUTexture; view: GPUTextureView }
  }
}
const held = new WeakMap<object, Held>()

/** Frees what a runtime's screen-space state holds, at once. */
function releaseHeld(state: Held) {
  state.targets.destroy()
  state.view.destroy()
  for (const signal of Object.values(state.denoise.signals)) signal?.destroy()
  state.denoise.meta?.destroy()
  state.denoise.white?.texture.destroy()
}

/** What a runtime's screen-space state holds, as a part retired whole with its bytes declared
 *  (`retireDisposable`): its targets, its view's uniform, its denoiser's signals, kept surfaces
 *  and white occlusion. */
function heldPart(state: Held) {
  const { signals, meta, white } = state.denoise
  let bytes = state.targets.bytes + state.view.size + (meta?.bytes ?? 0)
  for (const signal of Object.values(signals)) bytes += signal?.bytes ?? 0
  if (white) bytes += madeTextureBytes(white.texture)
  return { bytes, dispose: () => releaseHeld(state) }
}

/** The view's settings, those of the context last read (`resolveValues`). */
let values = resolveSettings(SCREEN_SPACE_TRACING_RULES, {})
/** The reflections' plan of the settings in `values`. */
let plan = screenReflectionPlan(values)
/** Each context's settings, read by the stamped reader into its own object (an image where none was written costs a compare), and the
 *  reflections' plan made of them: two contexts drawn in turn — the main view and a camera beside it — read and plan nothing again. */
const readings = new WeakMap<object, { values: typeof values; plan: typeof plan }>()

/** The settings of `context` read into its own `values`, and the plan made again of them where they were read again: an image makes none. */
function resolveValues(context: WebgpuPagesRuntime['context']) {
  let reading = readings.get(context)
  if (!reading)
    readings.set(
      context,
      (reading = { values: resolveSettings(SCREEN_SPACE_TRACING_RULES, {}), plan }),
    )
  if (readSettingsStamped(SCREEN_SPACE_TRACING_RULES, context, reading.values))
    reading.plan = screenReflectionPlan(reading.values)
  values = reading.values
  plan = reading.plan
}

const words = new Float32Array(SCREEN_SPACE_VIEW_WORDS)
const unsigned = new Uint32Array(words.buffer)
const inverseProjection = new Float64Array(16)
const view = new Float64Array(16)
const flipped = new Float64Array(16)
const viewToWorld = new Float64Array(16)
const clipToWorld = new Float64Array(16)
const prevClipToWorld = new Float64Array(16)
const clipToPrevClip = new Float64Array(16)
const viewProjectionNow = new Float64Array(16)

/** Whether the view's reflections are the screen-space trace this image: the method says so, the view holds the last lit image to read
 *  and the trace's programs landed. Those are started from the first image the method names the screen in, held image or not, so
 *  the image that first holds one finds them made; no image waits for them (`screenReflectionProgramsStarted`, #1677). */
export function screenReflectionsAsked(
  rt: WebgpuPagesRuntime,
  reflecting: boolean,
  sceneTraces: boolean,
) {
  resolveValues(rt.context)
  const reflection = rt.gpu.reflection,
    device = rt.gpu.device
  const ready =
    reflecting &&
    !!device &&
    !!reflection &&
    !!rt.gpu.surfaces &&
    !!rt.vis.gpuHiz?.depth() &&
    wantsContractLighting(rt) &&
    drawsLit(rt.run.diagnostic)
  // The scene's trace answers where the method names it and it runs; else the screen, from any method but off.
  if (
    !ready ||
    resolveScreenSpaceMethod(
      values.reflectionTraceKind,
      sceneTraces,
      screenReflectionsOn(values, true),
      true,
    ) !== 'screen'
  )
    return false
  return programsLanded(rt, device) && reflection.lit.held.valid
}

/** Where each runtime found the screen reflections' programs landed (`screenReflectionsAsked`), for each settings context the frame
 *  reads: its device, the revision of the context's settings (`settingsRevision`) and whether the temporal filter was required. A
 *  compiled program stays compiled on its device: an image whose settings stand looks up none of them, contexts drawn in turn included. */
const reflectionsLanded = new WeakMap<
  WebgpuPagesRuntime,
  WeakMap<object, { device: GPUDevice; revision: number; temporal: boolean }>
>()

/** Whether the screen reflections' programs of the settings of `rt.context`, resolved into `values`, landed: started till they did
 *  (`valuesProgramsStarted`), then read from the context's latch while the device, its revision and the temporal filter stand. A
 *  context nothing tracks has the revision `NaN`, equal to none: it is looked up at each image. */
function programsLanded(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const context = rt.context,
    revision = settingsRevision(context),
    temporal = !!rt.gpu.temporal?.frame?.active
  let latches = reflectionsLanded.get(rt)
  const at = latches?.get(context)
  if (at?.device === device && at.revision === revision && at.temporal === temporal) return true
  if (!valuesProgramsStarted(device, rt.run.gate, temporal)) return false
  if (!latches) reflectionsLanded.set(rt, (latches = new WeakMap()))
  latches.set(context, { device, revision, temporal })
  return true
}

/** The screen reflections' programs of the settings last resolved into `values`, started
 *  (`screenReflectionProgramsStarted`); `temporalActive`, whether the view runs a temporal filter. */
const valuesProgramsStarted = (device: GPUDevice, gate: LandingGate, temporalActive: boolean) =>
  screenReflectionProgramsStarted(
    device,
    gate,
    plan,
    values.screenReflectionHalfResColor,
    screenReflectionTemporalRequired(values, temporalActive),
  )

/** What each runtime last started the screen reflections' programs for (`startScreenReflectionPrograms`): its
 *  device, the main view's settings context — a camera's, read over the session's, shares its revision (`cameraPost.ts`) —,
 *  the revision of its settings (`settingsRevision`) and whether the temporal filter was required. */
const reflectionsStarted = new WeakMap<
  WebgpuPagesRuntime,
  { device: GPUDevice; context: object; revision: number; temporal: boolean }
>()

/** By prepare once the programs the first image binds landed, and by each frame entry (`startProgramsAhead`): the programs the screen
 *  reflections of the main view bind, started, no frame held (#1677). Started where the view reflects and the method names the screen
 *  while the scene's trace draws nothing — the first images' case, the scene's programs being started, never asked —: the image that
 *  first holds one finds them made (`screenReflectionsAsked`). Once a device, a settings context, its revision and a temporal filter
 *  (`reflectionsStarted`): an entry whose settings stand reads none of them, makes no plan and looks up no program. */
export function startScreenReflectionPrograms(rt: WebgpuPagesRuntime) {
  const device = rt.gpu.device
  if (
    !device ||
    !rt.gpu.reflection ||
    !wantsContractLighting(rt) ||
    !drawsLit(rt.run.diagnostic) ||
    !reflects(rt.views.main.overrides)
  )
    return
  // The programs serve the main view: its settings are the context it last drew in — its camera's
  // post-process over the session's (`cameraPost.ts`) —, whichever context the entry runs in (the
  // session's frame, the loop's entry, a view drawn beside); the session's before it drew.
  const context = (rt.views.main.postContext ?? rt.context) as WebgpuPagesRuntime['context'],
    revision = settingsRevision(context),
    temporalActive = !!rt.gpu.temporal?.frame?.active,
    at = reflectionsStarted.get(rt)
  // A context nothing tracks has the revision `NaN`, equal to none: it is read at each entry.
  if (
    at?.device === device &&
    at.context === context &&
    at.revision === revision &&
    at.temporal === temporalActive
  )
    return
  reflectionsStarted.set(rt, { device, context, revision, temporal: temporalActive })
  resolveValues(context)
  const method = resolveScreenSpaceMethod(
    values.reflectionTraceKind,
    false,
    screenReflectionsOn(values, true),
    true,
  )
  if (method === 'screen') valuesProgramsStarted(device, rt.run.gate, temporalActive)
}

/** What a runtime keeps for this image's size and plan: made where there is none or the size, the indirect light's ratio or the stencil changed.
 *  @internal Read by heldForAlloc.test.ts. */
export function heldFor(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  width: number,
  height: number,
  plan: ReturnType<typeof screenReflectionPlan>,
) {
  const ratio = values.diffuseBounceHalfResolution ? 2 : 1
  let state = held.get(viewKey(rt.gpu))
  if (
    !state ||
    state.width !== width ||
    state.height !== height ||
    state.ratio !== ratio ||
    state.withStencil !== plan.stencil ||
    state.device !== device
  ) {
    // Retired, not destroyed: earlier commands of this image may name what it held (a replaced device runs nothing more: it goes at once).
    if (state) {
      const old = state
      retireDisposable(old.device, heldPart(old), old.device !== device)
    }
    state = {
      device,
      targets: createScreenSpaceTargets(device, width, height, ratio, plan.stencil),
      width,
      height,
      ratio,
      withStencil: plan.stencil,
      view: createScreenSpaceViewBuffer(device),
      sampler: device.createSampler({ magFilter: 'nearest', minFilter: 'nearest' }),
      bilinear: device.createSampler({ magFilter: 'linear', minFilter: 'linear' }),
      turn: 0,
      lastFrame: -2,
      denoise: { signals: {} },
    }
    held.set(viewKey(rt.gpu), state)
  }
  return state
}

/** The view's matrices, into the scratch ones: the projection the depth was drawn with, the view space it implies (z forward), and the last image's. */
function writeViewMatrices(
  projection: ArrayLike<number>,
  vp: ArrayLike<number>,
  lastViewProjection: Float64Array,
) {
  invertMatrix4(inverseProjection, projection)
  multiplyMatrix4(view, inverseProjection, vp as Float64Array)
  negateRowMatrix4(flipped, view, 2)
  invertMatrix4(viewToWorld, flipped)
  viewProjectionNow.set(vp)
  invertMatrix4(clipToWorld, viewProjectionNow)
  invertMatrix4(prevClipToWorld, lastViewProjection)
  multiplyMatrix4(clipToPrevClip, lastViewProjection, clipToWorld)
}

/** The reflections' four numbers of the view: the parameters' first three, then what the held image's light is multiplied by to be this image's (`held`). */
const reflectionFields = (
  code: number,
  turn: number,
  held: number,
): [number, number, number, number] => [
  ...(screenReflectionParams(
    values.screenReflectionIntensity,
    values.screenReflectionMaxRoughness,
    code,
    false,
    turn,
  ).slice(0, 3) as [number, number, number]),
  held,
]

/** @internal
 * THE SCREEN TRACES' PRE-EXPOSURE: every light they keep — the rays' answers, the reduced image, the reflections and their history, the
 * indirect light and the denoiser's history — is held under the image's pre-exposure `now`, as the view probes keep theirs, so that their half
 * floats neither clip a bright light nor lose a dark one's precision. `held`, what the held lit image's light (under its own pre-exposure
 * `heldUnder`) is multiplied by to be this image's; `history`, what the histories written at the image before (`previous`) are; `weight`, the
 * scale of the temporal filter's luma weight, which weighs the light as the scene's (its pre-exposure taken out).
 */
export const screenSpaceExposure = (
  { now, previous }: { now: number; previous: number },
  heldUnder: number,
) => ({
  now,
  held: exposureChange(now, heldUnder),
  history: exposureChange(now, previous),
  weight: 1 / now,
})

/** Where a view of `width` × `height` pixels, held whole from its corner, reads its reduced colour chain. */
const reducedChain = (width: number, height: number) =>
  reducedColorScaleBias([width, height], [width, height], [0, 0], reducedColorSize(width, height))

/** The fields of the view uniform of this image: the matrices, the sizes of the chain, the frame, the reflections' parameters and the temporal filter's jitter;
 *  `history`, whether that filter ran in the image before: its history is under that image's pre-exposure, and one older is left unread. */
function viewFields(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  targets: Pick<ScreenSpaceTargets, 'ratio' | 'tilesAcross' | 'tilesDown'>,
  plan: ReturnType<typeof screenReflectionPlan>,
  reflection: NonNullable<WebgpuPagesRuntime['gpu']['reflection']>,
  lastHeld: PreviousImage,
  history: boolean,
): ScreenSpaceViewFields {
  const [width, height] = rt.gpu.targetSize
  const { frame } = reflection
  const projection = cam.projection
  const vp = frame.viewProjection
  writeViewMatrices(projection, vp, lastHeld.viewProjection)
  const perspective = cam.perspective !== 0
  const tan = perspective ? 1 / projection[0] : 1
  const code = SCREEN_REFLECTION_LEVEL_CODE[plan.quality]
  const taa = rt.gpu.temporal?.frame
  const frameIndex = noiseFrame(rt) % 8
  const turn = screenReflectionTurn(!!taa?.active, taa?.sample ?? 0, noiseFrame(rt))
  const jitter = frame.jitter ?? [0, 0]
  const exposure = screenSpaceExposure(preExposureOf(rt), lastHeld.preExposure)
  const chain = reducedChain(width, height)
  return {
    worldToClip: vp,
    clipToWorld,
    worldToView: flipped,
    viewToWorld,
    clipToPrevClip,
    prevClipToWorld,
    depth: [-projection[10], projection[14], -projection[11], projection[15]],
    size: [width, height],
    perspective,
    origin: [frame.eye[0], frame.eye[1], frame.eye[2]],
    forward: [flipped[2], flipped[6], flipped[10]],
    pixelRadius: pixelRadiusScale(perspective, tan, width),
    projectionScale: [projection[0], projection[5]],
    previous: previousScreenScaleBias(lastHeld.size, [0, 0], lastHeld.size),
    reduced: [...chain.scaleBias],
    reducedLimit: [chain.uvMax[0], chain.uvMax[1], targets.ratio, 0.5],
    frame: [frameIndex, turn, rt.run.frame, code],
    reflection: reflectionFields(code, turn, exposure.held),
    tiles: [targets.tilesAcross, targets.tilesDown, 0, screenReflectionTileMaxRoughness(values)],
    minSpecular: values.screenReflectionTilesMinSpecular,
    preExposure: exposure.now,
    sky: [values.screenGiSkyDistance, exposure.held],
    temporal: [
      (jitter[0] * width) / 2,
      (jitter[1] * height) / 2,
      exposure.history,
      frame.historyCut || !history ? 1 : 0,
    ],
    blur: [
      values.screenReflectionFilterSize,
      values.screenReflectionCatmullRom ? 1 : 0,
      exposure.weight,
    ],
  }
}

/** The targets, the view uniform and the inputs of this image, written and ready: what both traces share. */
function prepare(rt: WebgpuPagesRuntime, device: GPUDevice, cam: EngineCamera) {
  const reflection = rt.gpu.reflection!
  const [width, height] = rt.gpu.targetSize
  const state = heldFor(rt, device, width, height, plan)
  const inputs = writeInputs(
    rt,
    device,
    cam,
    state.targets,
    plan,
    state.view,
    state.sampler,
    reflection.lit.held,
    followsLast(state.lastFrame, rt.run.viewImages),
  )
  state.inputs = inputs
  state.inputsFrame = rt.run.frame
  return { state, inputs, plan, reflection }
}

/** The view uniform `view` written for this image and the inputs of the passes that read the frame as the traces do. */
function writeInputs(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
  targets: Pick<ScreenSpaceTargets, 'ratio' | 'tilesAcross' | 'tilesDown'>,
  plan: ReturnType<typeof screenReflectionPlan>,
  view: GPUBuffer,
  sampler: GPUSampler,
  previous: PreviousImage = rt.gpu.reflection!.lit.held,
  history = false,
): ScreenSpaceInputs {
  const reflection = rt.gpu.reflection!
  const surfaces = rt.gpu.surfaces!
  writeScreenSpaceView(
    words,
    unsigned,
    viewFields(rt, cam, targets, plan, reflection, previous, history),
  )
  device.queue.writeBuffer(view, 0, words)
  const views = surfaces.views()
  return {
    view,
    depth: rt.vis.gpuHiz!.depth()!,
    normals: views[1],
    flags: views[3],
    lobes: surfaces.lobesView,
    vectors: viewProbeVectors(rt) ?? reflection.noVectors,
    sampler,
  }
}

/** The view uniform of the passes beside the traces that read the frame as they do (the shadow denoiser, the planar reflections) where the traces made none this image,
 *  once a view, and the inputs written for the image `frame` (one image writes them once, whoever asks first). */
type Beside = { device: GPUDevice; view: GPUBuffer; frame?: number; inputs?: ScreenSpaceInputs }
/** A view's, in two: `traces` for the passes that read the lit image's last view-projection, `kept` for a pass that keeps the last image's itself (`PreviousImage`): the shadow denoiser, which runs in views that reflect nothing. */
const beside = new WeakMap<object, { traces?: Beside; kept?: Beside }>()
/** What the last image left of its view, where a pass reprojects from it: the view-projection it was drawn with, its size and its pre-exposure (a lit image held, `HeldImage`, is one). */
export type PreviousImage = Pick<HeldImage, 'viewProjection' | 'size' | 'preExposure'>
const NO_TARGETS = { ratio: 1, tilesAcross: 0, tilesDown: 0 } as const

/** Whether the view holds what `screenSpaceFrameInputs` needs: the reflection state staged for this image (its view-projection and the held image's), the surfaces and the depth pyramid. */
export const screenSpaceFrameReady = (rt: WebgpuPagesRuntime) =>
  rt.gpu.reflection?.stagedFrame === rt.run.frame && !!(rt.gpu.surfaces && rt.vis.gpuHiz?.depth())

/**
 * The inputs of this image for a pass beside the screen-space traces that reads the frame as they do (the view's matrices, the depth pyramid, the surface's targets, the vectors): written
 * once called. None while the view holds no reflection state, surfaces or depth pyramid.
 */
export function screenSpaceFrameInputs(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
  previous?: PreviousImage,
): ScreenSpaceInputs | undefined {
  if (!screenSpaceFrameReady(rt)) return undefined
  const key = viewKey(rt.gpu)
  const depth = rt.vis.gpuHiz!.depth()
  // Written this image from this view's depth pyramid: the traces' inputs are the ones to read (their view holds the lit image's last view-projection, so not for a `previous` of the pass's own), else the ones a pass beside them wrote.
  const traced = previous ? undefined : held.get(key)
  if (traced?.inputsFrame === rt.run.frame && traced.inputs?.depth === depth) return traced.inputs
  const sides = beside.get(key) ?? {}
  beside.set(key, sides)
  const side = previous ? 'kept' : 'traces'
  let mine = sides[side]
  if (mine?.device === device && mine.frame === rt.run.frame && mine.inputs?.depth === depth)
    return mine.inputs
  // Made on another device (the view moved): its uniform goes with it, the inputs are written again on this one.
  if (mine && mine.device !== device) {
    const old = mine
    retire(old.device, old.view, true)
    mine = undefined
  }
  if (!mine) mine = sides[side] = { device, view: createScreenSpaceViewBuffer(device) }
  resolveValues(rt.context)
  mine.frame = rt.run.frame
  return (mine.inputs = writeInputs(
    rt,
    device,
    cam,
    NO_TARGETS,
    plan,
    mine.view,
    postSamplers(device).point,
    previous,
  ))
}

/** The surfaces the view keeps for its next image: the depth, with the normals an accumulation compares where `normals`; made where it holds none or
 *  the others, those retired. */
function keptSurface(device: GPUDevice, state: Held, normals: boolean) {
  const { denoise, targets } = state
  if (denoise.meta && denoise.meta.normals.length > 0 !== normals) letSurfaceGo(state)
  return (denoise.meta ??= createDenoiseMeta(device, targets.width, targets.height, normals))
}

/** Frees the kept surfaces, retired with their bytes: earlier commands of this image may name them. */
function letSurfaceGo(state: Held) {
  const { meta } = state.denoise
  if (!meta) return
  retireDisposable(state.device, { bytes: meta.bytes, dispose: () => meta.destroy() })
  state.denoise.meta = undefined
}

/** Denoises `source` (the trace's output) as `signal`, at `ratio` pixels a texel, and keeps the surface for the next image when it accumulates. */
function runDenoise(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  state: Held,
  inputs: ScreenSpaceInputs,
  signal: DenoiseSignal,
  ratio: 1 | 2,
  source: DenoiseSource,
  run: DenoiseRun,
) {
  const { width, height } = state.targets
  const signals = state.denoise.signals
  const mine = (signals[signal] ??= createDenoiseSignal(device, signal, width, height, ratio))
  const meta = run.temporal ? keptSurface(device, state, true) : undefined
  const result = encodeDenoise(device, encoder, mine, meta, inputs, source.a, source, run)
  if (meta) encodeDenoiseKeep(device, encoder, meta, inputs, source.a, run.frame, width, height)
  return result
}

/**
 * The image's reflections traced from the screen, in the place of the scene's trace: the rays march the depth pyramid and read the last lit image,
 * the temporal filter blends them with the image before when it is asked, and the result is composed with the sky light into the reflection target
 * the opaque resolve reads (`ScreenReflection.target`, layer 0). Call it where `screenReflectionsAsked` says so; the trace of the scene is not run then.
 */
export function encodeScreenSpaceReflections(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { state, inputs, plan, reflection } = prepare(rt, device, cam)
  // The rays read the last lit image, or its half-resolution mean through a bilinear sampler.
  let colour = reflection.lit.image.view
  if (values.screenReflectionHalfResColor) {
    encodeHalfResColor(device, encoder, state.targets, colour)
    colour = state.targets.halfResView
  }
  const reads = values.screenReflectionHalfResColor
    ? { ...inputs, sampler: state.bilinear }
    : inputs
  encodeScreenReflections(device, encoder, state.targets, reads, colour, plan)
  const taaActive = !!rt.gpu.temporal?.frame?.active
  stampScreenHistory(rt, 'reflections', screenReflectionHistoryMost(values, taaActive))
  let traced = state.targets.reflectionView
  if (plan.denoise) {
    // The denoiser replaces the temporal filter: reconstruction along the lobe, pre-convolutions, accumulation.
    traced = runDenoise(
      device,
      encoder,
      state,
      inputs,
      'reflections',
      1,
      { a: state.targets.reflectionView, b: state.targets.confusionTarget().view },
      denoiseRun(
        rt,
        values.screenReflectionDenoiserSamples,
        values.screenReflectionDenoiserPreConvolution,
        values.screenReflectionDenoiserTemporal,
      ),
    ).a
  } else if (screenReflectionTemporalRequired(values, taaActive)) {
    encodeScreenReflectionTemporal(device, encoder, state.targets, inputs, state.turn)
    traced = state.targets.historyViews[state.turn % 2]
    turnOnSubmit(encoder, state, state.turn + 1, rt.run.viewImages)
  }
  encodeScreenReflectionCompose(
    device,
    encoder,
    state.targets,
    inputs,
    traced,
    reflection.targetView,
    skyLightReadOf(rt),
  )
}

/**
 * THE SCREEN INDIRECT LIGHT'S OUTPUT, for the pass that composes it with the indirect light (the view probes' integration):
 * - `diffuse`: a view of an `rgba16float` texture of `size` texels, one per `ratio` (1 or 2) pixels of the image on each axis (texel `t` stands for the
 *   pixel centre `t * ratio + 0.5`; a pixel reads the texel `floor(pixel / ratio)`). `rgb` is the MEAN RADIANCE the
 *   cosine-weighted rays brought back, under the image's pre-exposure (`screenSpaceExposure`; the words' writer is told so,
 *   `IndirectSource.preExposure`): the irradiance is pi times it, the diffuse light albedo times it. A ray that hit nothing brought none. `a` is 1.
 * - `occlusion`: a view of a texture of the same texels (`r32float`, or, from the denoiser, `rg32float`: the first channel is the one): ONE MINUS the share of the rays that hit (0 where all hit, 1 where none): the
 *   openness the rays found, the ambient occlusion factor to multiply the sky light by; 1 at a pixel nothing was traced for.
 * A pixel nothing was traced for (no surface, the far plane, an unlit surface) holds zero radiance and an occlusion of 1. With `screenGiDenoiser` the two are
 * the denoiser's result (the light's `a` stays 1); without it, the light is the rays' mean and the occlusion is 1 everywhere.
 */
export interface ScreenIndirectOutput {
  readonly diffuse: GPUTextureView
  readonly occlusion: GPUTextureView
  readonly ratio: 1 | 2
  readonly size: readonly [number, number]
}

/** Whether the view's indirect diffuse light is the screen's this image: the method names it and the last lit image and the depth it kept are held. */
export function screenIndirectAsked(rt: WebgpuPagesRuntime, sceneOn: boolean) {
  resolveValues(rt.context)
  const reflection = rt.gpu.reflection
  return (
    !!reflection &&
    !!rt.gpu.surfaces &&
    !!rt.vis.gpuHiz?.depth() &&
    wantsContractLighting(rt) &&
    drawsLit(rt.run.diagnostic) &&
    resolveScreenSpaceMethod(
      values.globalIlluminationMethod,
      sceneOn,
      screenIndirectOn(values, reflection.lit.held.valid),
      false,
    ) === 'screen'
  )
}

/**
 * Traces the screen indirect light of this image (the last lit image reduced, then the rays) and returns its output (`ScreenIndirectOutput`). The
 * reduction places the last image's light by the depth that image showed: the one the scene's reflection trace kept (`ScreenReflection.depthView`)
 * where it ran in that image (`ReflectionFrame.depthKept`), else the one these traces keep of every image they run in (`encodeDenoiseKeep`); where
 * neither holds it, this image's own, as the scene's trace reads where it holds none (`reflectionKeptDepth`, `past.ts`).
 * These traces keep none where nothing reads it: no denoiser accumulates, and the scene's trace, which draws this image's reflections
 * (`reflections`), keeps the depth the next image reads.
 */
export function encodeScreenSpaceIndirect(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  reflections?: 'scene' | 'screen',
): ScreenIndirectOutput {
  const { state, inputs, reflection } = prepare(rt, device, cam)
  const { targets } = state
  const image = rt.run.viewImages
  const accumulates =
    (values.screenGiDenoiser && values.screenGiDenoiserTemporal) ||
    (reflections === 'screen' && plan.denoise && values.screenReflectionDenoiserTemporal)
  const { depthKept } = reflection.frame
  if (!accumulates && depthKept && reflections === 'scene') letSurfaceGo(state)
  else keptSurface(device, state, accumulates)
  const { meta } = state.denoise
  const kept = depthKept ? reflection.depthView : keptDepthBefore(meta!, image)
  const { diffuseView, occlusionView } = targets.indirectTargets()
  // This image's surface, kept for the next image's reduction and accumulation (the denoiser's own keep then finds it done).
  const { width, height } = targets
  const own =
    meta && encodeDenoiseKeep(device, encoder, meta, inputs, diffuseView, image, width, height)
  encodeReducedColor(
    device,
    encoder,
    targets,
    inputs,
    reflection.lit.image.view,
    (kept ?? own)!,
    image,
  )
  encodeScreenDiffuse(device, encoder, targets, inputs, values.screenGiLevel)
  stampScreenHistory(rt, 'indirect', screenIndirectHistoryMost(values))
  const size = [
    ceilDiv(targets.width, targets.ratio),
    ceilDiv(targets.height, targets.ratio),
  ] as const
  if (!values.screenGiDenoiser) {
    // No denoiser: the rays' mean is the light, and nothing is occluded.
    const white = (state.denoise.white ??= whiteOcclusion(device, size))
    return { diffuse: diffuseView, occlusion: white.view, ratio: targets.ratio, size }
  }
  const denoised = runDenoise(
    device,
    encoder,
    state,
    inputs,
    'indirect',
    targets.ratio,
    { a: diffuseView, b: occlusionView },
    denoiseRun(rt, values.screenGiDenoiserSamples, 0, values.screenGiDenoiserTemporal),
  )
  return {
    diffuse: denoised.a,
    occlusion: denoised.b,
    ratio: targets.ratio,
    size,
  }
}

/** A texture of `size` texels all ones: the occlusion of an indirect light that is not denoised. */
function whiteOcclusion(device: GPUDevice, size: readonly [number, number]) {
  const texture = device.createTexture({
    label: 'Trillion3D screen diffuse occlusion (none)',
    size: [size[0], size[1]],
    format: 'r32float',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  })
  device.queue.writeTexture(
    { texture },
    new Float32Array(size[0] * size[1]).fill(1),
    { bytesPerRow: size[0] * 4 },
    [size[0], size[1]],
  )
  return { texture, view: texture.createView() }
}

/** Frees what the screen-space traces kept for a view's `gpu`, and the view uniform the passes beside them made where the traces made none (the shadow denoiser's own is let go with its state, `releaseBesideInputs`). Retired, never destroyed at once: the commands of this image already encoded may still name them. */
export function releaseScreenSpaceTracing(gpu: { viewKey?: object }) {
  const key = viewKey(gpu)
  const state = held.get(key)
  if (state) retireDisposable(state.device, heldPart(state))
  held.delete(key)
  releaseBesideInputs(gpu, 'traces')
}

/** Frees the view uniform one kind of pass beside the traces made for a view (`kept`: the shadow denoiser's, let go with its state). Retired (at once where the device was replaced). */
export function releaseBesideInputs(
  gpu: { viewKey?: object },
  side: 'traces' | 'kept',
  replaced = false,
) {
  const key = viewKey(gpu)
  const sides = beside.get(key)
  const mine = sides?.[side]
  if (!sides || !mine) return
  retire(mine.device, mine.view, replaced)
  delete sides[side]
  if (!sides.traces && !sides.kept) beside.delete(key)
}
