import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import type { ShadowValues } from '../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { noiseFrame } from '../../frame/render/noiseFrame.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import {
  computeBufferEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { dispatchOn, layoutStagesOf } from '../../gpu/core/computeStages.ts'
import { idleTooLong } from '../../gpu/core/idleKeep.ts'
import { createRuns, namedGroups, type Runs } from '../../gpu/core/encoderUniforms.ts'
import { loadOnlyUsage } from '../../gpu/core/loadOnlyTarget.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { retire, retireDisposable } from '../../gpu/core/frameRetire.ts'
import { resetHistory, stampRecord, type StampKind } from '../../gpu/core/stampOnSubmit.ts'
import { listSwapped } from '../deferred/fullscreen.ts'
import type { SelfShadowRect } from '../../modules/shadows/engine.ts'
import { groupFor } from '../../gpu/bind/cachedGroup.ts'
import {
  inputDeps,
  inputGroupEntries,
  type ScreenSpaceInputs,
} from '../screenSpaceTracing/frame.ts'
import {
  DENOISE_BINDINGS as D,
  DENOISE_PARAMS_BYTES,
  DENOISE_PARAMS_WORDS,
  writeDenoiseParams,
} from '../screenSpaceTracing/denoise/denoiseView.ts'
import {
  createDenoiseMeta,
  encodeDenoiseKeep,
  previousSlot,
  type DenoiseMeta,
} from '../screenSpaceTracing/denoise/frame.ts'
import { denoiseKeepPipeline } from '../screenSpaceTracing/denoise/pipelines.ts'
import { SCREEN_SPACE_BINDINGS as B } from '../screenSpaceTracing/rayCastWgsl.ts'
import { SCREEN_SPACE_GROUP_SIDE } from '../screenSpaceTracing/screenSpaceQuality.ts'
import {
  releaseBesideInputs,
  screenSpaceFrameInputs,
  screenSpaceFrameReady,
  type PreviousImage,
} from '../screenSpaceTracing/stage.ts'
import { inputEntries } from '../screenSpaceTracing/pipelines.ts'
import { SHADOW_DENOISE_BINDINGS as SD, type DenoiseSignalKind } from './shadowDenoiseCommonWgsl.ts'
import { occlusionStagesOf } from './occlusionDenoiseStages.ts'
import { shadowFinalWgsl, shadowInjestWgsl, shadowSpatialWgsl } from './shadowDenoiseSpatialWgsl.ts'
import { shadowTemporalWgsl } from './shadowDenoiseTemporalWgsl.ts'
import { DIFFUSE_WEIGHT_FORMAT, diffuseStagesOf } from './diffuseDenoiseStages.ts'
import {
  beginCamera,
  cameraSeen,
  NEVER_SEEN,
  NO_CAMERA,
  previousCameraOf,
} from '../../frame/backend/state/previousCamera.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'

/** A light whose ray-traced shadow is denoised: its key (it keeps a history), its rank in the light buffer, the rect of the image it was traced over and is denoised over (the drawn image whole by default; a local light's screen rect), the layers its trace wrote (the visibility, which the result goes back into, and the distance of the nearest blocker), and, for a sun, the layer of the suns' mask the result is taken into. */
export interface ShadowDenoiseJob {
  key: string | number
  rank: number
  /** Read during the call alone: the passes and the history work over a copy of their own (`clampRect`), so a caller may write
   *  the rect it hands in place from image to image. */
  rect?: SelfShadowRect
  visibility: GPUTextureView
  hits: GPUTextureView
  /** Where the denoised signal goes where it is not back into `visibility`: the diffuse signal's mean colour (its inputs, the rays' light and distances, are `visibility` and `hits`, one texel for several pixels). */
  result?: GPUTextureView
  sun?: { mask: GPUTextureView; slot: number }
}

/** What a denoiser run reads of its settings, the same for either signal: the most samples of the reconstruction, the pre-convolutions and the spread of the first (in pixels, doubling with each), whether the result
 *  accumulates over the images, and the samples and spread of the convolution of the history (1 sample runs none). */
export interface DenoiseSettings {
  reconstructionSamples: number
  preConvolution: number
  kernelSpread: number
  temporalAccumulation: boolean
  historyConvolutionSamples: number
  historyConvolutionSpread: number
  /** The diffuse signal's: the whole division of the image its rays were cast at (the texels of its inputs are that many pixels a side), and the image's turn in a cell (which of its pixels the rays were cast from). */
  upscale?: number
  turn?: number
}

const HISTORY_FORMAT = 'rgba16float'
const SIDE = SCREEN_SPACE_GROUP_SIDE
/** The spread of the first pre-convolution of the shadows, in pixels, and of their convolution of the history. */
const SHADOW_KERNEL_SPREAD = 8
const SHADOW_HISTORY_SPREAD = 1
/** The key of the occlusion's history among the lights', and of the diffuse signal's. */
const OCCLUSION_KEY = 'ambientOcclusion'
const DIFFUSE_KEY = 'skyLightDiffuse'
/** The key of the history each signal other than the lights' shadow keeps. */
const SIGNAL_KEYS = { occlusion: OCCLUSION_KEY, diffuse: DIFFUSE_KEY } as const
/** Whether the history or bind groups under `key` belong to `signal`: the shadows' are every light's, the others' each one key. */
const ownedBy = (signal: DenoiseSignalKind, key: string | number) =>
  signal === 'shadow' ? key !== OCCLUSION_KEY && key !== DIFFUSE_KEY : key === SIGNAL_KEYS[signal]

/** The passes' stages and layouts, once a device. */
const stagesOf = oncePerDevice((device: GPUDevice) => {
  const make = layoutStagesOf(device, 'Trillion3D shadow denoise')
  const params = computeUniformEntry(D.params, { minBindingSize: DENOISE_PARAMS_BYTES })
  const source = (binding: number) => computeTextureEntry(binding, 'unfilterable-float')
  const shared = [
    ...inputEntries(GPUShaderStage.COMPUTE),
    params,
    computeBufferEntry(SD.lights, 'read-only-storage'),
  ]
  const out = computeStorageTextureEntry(B.out, HISTORY_FORMAT)
  const spatial = (name: string, kernel: 'reconstruct' | 'web' | 'postFilter', entry: string) =>
    make(
      name,
      device.createShaderModule({
        label: `Trillion3D shadow denoise ${name}`,
        code: shadowSpatialWgsl(kernel),
      }),
      entry,
      [...shared, source(D.sourceA), out],
    )
  return {
    injest: make(
      'injest',
      device.createShaderModule({
        label: 'Trillion3D shadow denoise injest',
        code: shadowInjestWgsl(),
      }),
      'shadowInjest',
      [...shared, source(D.sourceA), source(D.sourceB), out],
    ),
    reconstruct: spatial('reconstruction', 'reconstruct', 'shadowReconstruct'),
    web: spatial('pre-convolution', 'web', 'shadowPreConvolve'),
    postFilter: spatial('history convolution', 'postFilter', 'shadowPostFilter'),
    temporal: make(
      'temporal',
      device.createShaderModule({
        label: 'Trillion3D shadow denoise temporal',
        code: shadowTemporalWgsl(),
      }),
      'shadowTemporal',
      [
        ...shared,
        source(D.sourceA),
        source(D.historyA),
        source(D.prevDepth),
        source(D.prevNormals),
        out,
      ],
    ),
    final: make(
      'output',
      device.createShaderModule({
        label: 'Trillion3D shadow denoise output',
        code: shadowFinalWgsl(false),
      }),
      'shadowFinal',
      [params, source(D.sourceA), computeStorageTextureEntry(B.out, 'r32float')],
    ),
    finalSun: make(
      'sun output',
      device.createShaderModule({
        label: 'Trillion3D shadow denoise sun output',
        code: shadowFinalWgsl(true),
      }),
      'shadowFinal',
      [
        params,
        source(D.sourceA),
        computeStorageTextureEntry(B.out, 'r32float', 'read-write', '2d-array'),
      ],
    ),
  }
})

/** What a light keeps: its image last run and its runs (a parameter buffer each pass of an encode, so a light's bind groups name only its own buffers and another light appearing or leaving never remakes them). */
type LightCache = Runs & { used: number }

interface Texel {
  texture: GPUTexture
  view: GPUTextureView
  /** The diffuse signal's second texture, the weight of its sample, made where that signal runs. */
  weight?: { texture: GPUTexture; view: GPUTextureView }
}
export type History = {
  pair: [Texel, Texel]
  turn: number
  last: number
  used: number
  rect: SelfShadowRect
  /** What the first encode of image `frame` read of this history (`readOf`): every encoder of that image reads and writes the same sides, whether or not another was submitted before it encoded. */
  read?: { frame: number; turn: number; last: number; rect: SelfShadowRect }
}
/** The histories an encoder advanced (the first `count`, their entries pooled, emptied past it: a
 *  light let go is held by no record) and the image it ran in (`imaged`: the denoiser's
 *  `seen`/`revision` once it is submitted), its record pooled (`stampRecord`). */
interface Staged {
  histories: { held: History | undefined; frame: number; rect: SelfShadowRect | undefined }[]
  count: number
  imaged: boolean
  frame: number
  revision: number | undefined
  /** The drawn size of that image: the next reads its size change against it once the encoder is submitted. */
  readonly size: [number, number]
}
/** What a view keeps (the images of one view, however many views share a device): the two textures the passes hand a sample to each other in, a texture the passes only bind as the scene colour (none writes it), the surface of the last images, a light's history (two textures, the one last written, the last image it ran in, the rect it was written over), the parameters of the image's passes (a buffer each) and their bind groups. All are made at the size the view's targets are allocated at. */
interface State {
  device: GPUDevice
  /** The allocated size the textures were made at, compared by number at each image (`stateFor`). */
  width: number
  height: number
  work: [Texel, Texel]
  /** The rejection pre-convolution's result, made at the first occlusion run (the shadows have none). */
  rejection?: Texel
  /** The signals that run in this state and have not let go of it: the textures they share are released with the last of them. */
  active: Set<DenoiseSignalKind>
  blank: Texel
  meta: DenoiseMeta
  histories: Map<string | number, History>
  /** What each light the denoiser ran for keeps: the image it was last run in and its bind groups (by pass and side; they name the light's own textures and the slot of its parameters). */
  lights: Map<string | number, LightCache>
  /** The entries the passes bind a texel of the work or a history through (`texelEntries`), by their
   *  first binding and whether the texel is weighed: made once, their views written in place by each
   *  pass. */
  texels: Map<number, GPUBindGroupEntry[]>
  /** The image the denoiser last ran in (`run.images`, `NEVER_SEEN` for none, the number `cameraSeen` asks the view's camera of the image before for) and the view's cut revision it saw. */
  seen: number
  revision: number | undefined
  /** What the image `image.frame` shares among its calls (one per sun pass and per local light), made at its first: whether the histories start again, what the last image left to reproject from
   *  (the view's camera of the image before, its drawn size, its pre-exposure) and the drawn size of the last image submitted (`size`, committed with it), which the next reads a size change by. */
  image: {
    frame: number
    cut: boolean
    lastRun: number
    previous: PreviousImage
    size: [number, number]
  }
}
const states = new WeakMap<object, State>()
/** The words a parameter buffer is written from (copied by the queue at the write). */
const paramWords = new Float32Array(DENOISE_PARAMS_WORDS)

const storageTexture = (
  device: GPUDevice,
  label: string,
  size: readonly [number, number],
  format: GPUTextureFormat,
) => {
  const texture = device.createTexture({
    label,
    size: [size[0], size[1]],
    format,
    usage: loadOnlyUsage() | GPUTextureUsage.STORAGE_BINDING,
  })
  return { texture, view: texture.createView() }
}

/** A texel of the signal's work or history, with the weight texture the diffuse signal adds to it where `weighed`. */
const texel = (
  device: GPUDevice,
  label: string,
  size: readonly [number, number],
  weighed = false,
): Texel => ({
  ...storageTexture(device, label, size, HISTORY_FORMAT),
  ...(weighed && {
    weight: storageTexture(device, `${label} weight`, size, DIFFUSE_WEIGHT_FORMAT),
  }),
})

/** The textures a texel holds. */
const texturesOf = (held: Texel) =>
  held.weight ? [held.texture, held.weight.texture] : [held.texture]

/** The weight texture of a work texel for the diffuse signal, made where it has none. */
const weightOf = (device: GPUDevice, held: Texel, size: readonly [number, number]) =>
  (held.weight ??= storageTexture(
    device,
    'Trillion3D shadow denoise work weight',
    size,
    DIFFUSE_WEIGHT_FORMAT,
  ))

/** The state of a view at the size its targets are allocated at, made again where that changed (the old one retired).
 *  @internal Read by shadowDenoiseRelease.test.ts. */
export function stateFor(
  gpu: Pick<WebgpuPagesRuntime['gpu'], 'allocatedSize' | 'viewKey'>,
  device: GPUDevice,
): State {
  const size = gpu.allocatedSize
  const held = states.get(viewKey(gpu))
  if (held?.width === size[0] && held.height === size[1] && held.device === device) return held
  // A resize remakes the textures only: the view uniform beside them (size independent) goes with the view or a replaced device.
  if (held && held.device !== device) releaseShadowDenoise(gpu, true)
  else releaseDenoiseState(gpu)
  const made: State = {
    device,
    width: size[0],
    height: size[1],
    work: [
      texel(device, 'Trillion3D shadow denoise work 0', size),
      texel(device, 'Trillion3D shadow denoise work 1', size),
    ],
    blank: texel(device, 'Trillion3D shadow denoise colour', [1, 1]),
    meta: createDenoiseMeta(device, size[0], size[1]),
    active: new Set(),
    histories: new Map(),
    lights: new Map(),
    texels: new Map(),
    seen: NEVER_SEEN,
    revision: undefined,
    image: {
      frame: -2,
      cut: true,
      lastRun: NEVER_SEEN,
      previous: { viewProjection: NO_CAMERA.viewProjection, size: [1, 1], preExposure: 1 },
      size: [1, 1],
    },
  }
  states.set(viewKey(gpu), made)
  return made
}

/** @internal What image `frame` reads of `held`: pinned at the image's first encode, so that a second encoder of the image, encoded after the first was submitted and advanced the turn, reads the history the first read and writes the one it wrote. */
export function readOf(held: History, frame: number) {
  if (held.read?.frame !== frame)
    held.read = { frame, turn: held.turn, last: held.last, rect: held.rect }
  return held.read
}

/** The encoder's share of what the denoiser advanced (`STAGED`): applied once that encoder is
 *  submitted, never if it is dropped, nor where the state was let go since (`resetHistory`). */
const stagedOf = (state: State, encoder: GPUCommandEncoder) => stampRecord(encoder, state, STAGED)

/** A history the encoder advanced, kept to become the one the next image reads once the encoder is submitted. */
function stage(
  state: State,
  encoder: GPUCommandEncoder,
  held: History,
  frame: number,
  rect: SelfShadowRect,
) {
  const staged = stagedOf(state, encoder)
  const { histories } = staged
  // A light staged twice (the image encoded again) advances once.
  let at = 0
  while (at < staged.count && histories[at]!.held !== held) at++
  if (at === staged.count) staged.count++
  const entry = (histories[at] ??= { held, frame, rect })
  entry.held = held
  entry.frame = frame
  entry.rect = rect
}

/** The encoder was submitted: the histories it advanced are the ones the next image reads, and the
 *  image it ran in is the one before for the next.
 *  @internal Read by shadowDenoiseRelease.test.ts. */
export const STAGED: StampKind<State, Staged> = {
  make: () => ({
    histories: [],
    count: 0,
    imaged: false,
    frame: 0,
    revision: undefined,
    size: [0, 0],
  }),
  clear(staged) {
    for (let at = 0; at < staged.count; at++) {
      const entry = staged.histories[at]!
      entry.held = undefined
      entry.rect = undefined
    }
    staged.count = 0
    staged.imaged = false
  },
  apply(state, staged) {
    for (let at = 0; at < staged.count; at++) {
      // Set below `count` (`stage`).
      const { held, frame, rect } = staged.histories[at]!
      // A light advances once an image: a second encoder of the same image that wrote it (both read the same turn) leaves the turn where the first put it.
      if (held!.last !== frame) held!.turn++
      held!.last = frame
      held!.rect = rect!
    }
    if (!staged.imaged) return
    state.seen = staged.frame
    state.revision = staged.revision
    // A list of its own: the image under way holds the one before as its previous size.
    state.image.size = [staged.size[0], staged.size[1]]
  },
}

/** The shadow denoiser's textures, histories and parameter buffers of a view let go (retired; at once where the device was replaced), the view uniform beside them kept. */
function releaseDenoiseState(gpu: { viewKey?: object }, replaced = false) {
  const old = states.get(viewKey(gpu))
  if (!old) return
  states.delete(viewKey(gpu))
  // The images in flight advanced histories let go: none of their stamps is applied.
  resetHistory(old)
  const textures = [
    ...old.work.flatMap(texturesOf),
    ...(old.rejection ? [old.rejection.texture] : []),
    old.blank.texture,
    ...[...old.histories.values()].flatMap((h) => h.pair.flatMap(texturesOf)),
  ]
  // Each retired with its bytes: the image being encoded may still name it.
  for (const texture of textures) retire(old.device, texture, replaced)
  const { meta } = old
  retireDisposable(old.device, { bytes: meta.bytes, dispose: () => meta.destroy() }, replaced)
  for (const light of old.lights.values()) light.uniforms.release(old.device, replaced)
}

/** The shadow denoiser of a view let go whole: its state and the view uniform beside it (retired; at once where the device was replaced). */
export function releaseShadowDenoise(gpu: { viewKey?: object }, replaced = false) {
  if (!states.has(viewKey(gpu))) return
  releaseBesideInputs(gpu, 'kept', replaced)
  releaseDenoiseState(gpu, replaced)
}

function dropHistory(state: State, key: string | number, held: History) {
  state.histories.delete(key)
  // Each texture retired with its bytes: the image being encoded may still name it.
  for (const texture of held.pair.flatMap(texturesOf)) retire(state.device, texture)
}

function dropLight(state: State, key: string | number, light: LightCache) {
  light.uniforms.release(state.device)
  state.lights.delete(key)
}

/** What a view lets go of while its denoiser is idle: the histories and bind groups of the shadows' lights unseen for `IDLE_KEEP_IMAGES` images (the shadows' state goes with the view's rays, `trimRayTraced`; the occlusion's stays with its own owner). Every image the rays run, whether or not a light is denoised in it. */
export function trimShadowDenoise(gpu: { viewKey?: object }, frame: number) {
  const state = states.get(viewKey(gpu))
  if (!state) return
  for (const [key, held] of state.histories)
    if (ownedBy('shadow', key) && idleTooLong(frame, held.used)) dropHistory(state, key, held)
  // The bind groups of a light unseen as long go with it (they are made again where a pass needs them).
  for (const [key, light] of state.lights)
    if (ownedBy('shadow', key) && idleTooLong(frame, light.used)) dropLight(state, key, light)
}

/** What the image shares among the denoiser's calls, made at the first, at encode (the view's camera of the image before is the history's where the denoiser ran in that image, else the histories start again). */
function beginImage(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  state: State,
  target: readonly [number, number],
) {
  const { image } = state
  const frame = rt.run.frame
  if (image.frame === frame) return image
  beginCamera(rt, cam)
  // The denoiser's own last image is the one before for it, however many still images were held between (a held image draws nothing and moves nothing): the history is whole where
  // that image is the last the view's camera was kept for and its surface was kept (submitted).
  const before = cameraSeen(previousCameraOf(rt), state.seen)
  const size: [number, number] = [target[0], target[1]]
  image.cut =
    !before ||
    state.revision !== rt.run.gate.temporalRevision ||
    state.meta.keptFrame !== state.seen
  image.lastRun = state.seen
  image.previous = {
    viewProjection: (before ?? NO_CAMERA).viewProjection,
    size: before ? image.size : size,
    preExposure: preExposureOf(rt).previous,
  }
  image.frame = frame
  return image
}

/** The buffer of the light's next pass, written with `fields`: one a pass, since the passes are encoded before any is submitted. */
function paramsFor(
  device: GPUDevice,
  light: LightCache,
  encoder: GPUCommandEncoder,
  fields: Parameters<typeof writeDenoiseParams>[1],
) {
  const params = light.uniforms.next(device, encoder)
  writeDenoiseParams(paramWords, fields)
  device.queue.writeBuffer(params.buffer, 0, paramWords)
  return params
}

/** The history of a light at the size the view's targets are allocated at, made where it has none. */
function historyFor(
  device: GPUDevice,
  state: State,
  key: string | number,
  size: readonly [number, number],
  rect: SelfShadowRect,
  weighed: boolean,
) {
  let held = state.histories.get(key)
  if (!held) {
    held = {
      rect,
      pair: [
        texel(device, 'Trillion3D shadow denoise history 0', size, weighed),
        texel(device, 'Trillion3D shadow denoise history 1', size, weighed),
      ],
      turn: 0,
      last: -2,
      used: 0,
    }
    state.histories.set(key, held)
  }
  return held
}

/** The pipelines of every pass of the denoiser and of the pass that keeps the surface for the next image, once a device. */
const pipelinesOf = oncePerDevice((device: GPUDevice) => [
  ...Object.values(stagesOf(device)).map((stage) => stage.pipeline),
  denoiseKeepPipeline(device),
])
/** The same for the occlusion's. */
const occlusionPipelinesOf = oncePerDevice((device: GPUDevice) => [
  ...Object.values(occlusionStagesOf(device)).map((stage) => stage.pipeline),
  denoiseKeepPipeline(device),
])
/** The same for the diffuse signal's. */
const diffusePipelinesOf = oncePerDevice((device: GPUDevice) => [
  ...Object.values(diffuseStagesOf(device)).map((stage) => stage.pipeline),
  denoiseKeepPipeline(device),
])

/** What the denoiser needs of the view this image, nothing made: the device, the light buffer (the shadows only), and the frame's inputs held (`screenSpaceFrameReady`). The one place the readiness is decided. */
function held(rt: WebgpuPagesRuntime, signal: DenoiseSignalKind) {
  const { device } = rt.gpu
  if (!device || !screenSpaceFrameReady(rt)) return undefined
  if (signal !== 'shadow') return { device, lights: undefined }
  const lights = rt.lights.buffer
  return lights ? { device, lights } : undefined
}

/** What a denoiser run of this image holds: the view's state, the image's shared part, the frame's inputs and the light buffer; made at encode, never to ask whether it can run. */
function prepare(rt: WebgpuPagesRuntime, cam: EngineCamera, signal: DenoiseSignalKind) {
  const ready = held(rt, signal)
  if (!ready) return undefined
  const { device, lights } = ready
  const state = stateFor(rt.gpu, device)
  const image = beginImage(rt, cam, state, rt.gpu.targetSize)
  const inputs = screenSpaceFrameInputs(rt, device, cam, image.previous)
  return inputs && { device, state, image, inputs, lights }
}

/** Whether the denoiser runs on this image, decided once for it: its inputs held and every one of its passes compiled (the missing ones swapped in, no frame held: `listSwapped`); `encodeShadowDenoise` then encodes every job it is given. A light that needs its result must keep its undenoised path where it is not. Allocates nothing: the state is made at encode. */
export const shadowDenoiseReady = (rt: WebgpuPagesRuntime) => {
  const ready = held(rt, 'shadow')
  return !!ready && listSwapped(ready.device, pipelinesOf(ready.device), rt.run.gate)
}

/** The same for the occlusion's denoiser (`encodeOcclusionDenoise`): no light buffer is asked of the view. */
export const occlusionDenoiseReady = (rt: WebgpuPagesRuntime) => {
  const ready = held(rt, 'occlusion')
  return !!ready && listSwapped(ready.device, occlusionPipelinesOf(ready.device), rt.run.gate)
}

/** The same for the diffuse signal's denoiser (`encodeDiffuseDenoise`). */
export const diffuseDenoiseReady = (rt: WebgpuPagesRuntime) => {
  const ready = held(rt, 'diffuse')
  return !!ready && listSwapped(ready.device, diffusePipelinesOf(ready.device), rt.run.gate)
}

/**
 * THE SHADOW DENOISER of the ray-traced shadows of `jobs`: for each, the trace's visibility and nearest-blocker distance become samples
 * (injestion), the reconstruction takes them in the quad-shared stochastic sets, the pre-convolutions in a web, the accumulation in time blends them with the light's history (kept from image to image),
 * an optional convolution of the history runs, and the share that arrived goes back into the visibility's layer (a sun's, into its layer of the suns' mask by the minimum). The caller has asked
 * `shadowDenoiseReady` for the image (the inputs of the frame held, no pass compiling), so every job is encoded; the histories, and the image the next reprojects from, advance once the encoder is submitted (`stampRecord`).
 * The first `count` jobs are read, so a caller hands a list it holds and writes in place from image to image.
 */
export function encodeShadowDenoise(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  settings: ShadowValues,
  jobs: readonly ShadowDenoiseJob[],
  count = jobs.length,
) {
  encodeDenoise(
    rt,
    encoder,
    cam,
    'shadow',
    {
      reconstructionSamples: settings.rayTracedShadowsDenoiserReconstructionSamples,
      preConvolution: settings.rayTracedShadowsDenoiserPreConvolution,
      kernelSpread: SHADOW_KERNEL_SPREAD,
      temporalAccumulation: settings.rayTracedShadowsDenoiserTemporalAccumulation,
      historyConvolutionSamples: settings.rayTracedShadowsDenoiserHistoryConvolutionSamples,
      historyConvolutionSpread: SHADOW_HISTORY_SPREAD,
    },
    jobs,
    count,
  )
}

/**
 * THE OCCLUSION DENOISER of the ray-traced ambient occlusion (`occlusion`, the texture the trace wrote: its red the occlusion, its green the distance of the nearest blocker, which the result goes back into
 * the red of): the shadow denoiser's passes run on this signal, the radius of a sample the distance of the nearest blocker, the bilateral weights the occlusion's, a rejection pre-convolution
 * between the pre-convolutions and the accumulation, and the history kept as a light's. The caller has asked `occlusionDenoiseReady` for the image.
 */
export function encodeOcclusionDenoise(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  settings: DenoiseSettings,
  occlusion: GPUTextureView,
) {
  encodeDenoise(rt, encoder, cam, 'occlusion', settings, [
    { key: OCCLUSION_KEY, rank: 0, visibility: occlusion, hits: occlusion },
  ])
}

/**
 * THE DIFFUSE DENOISER of the ray-traced sky light (`light`, the texture the trace wrote: the diffuse light with the share of the rays that hit; `hits`, the distance of the hits with the rays a pixel;
 * both one texel for `settings.upscale` pixels a side), into `result` (the mean colour at the full resolution): the shadow denoiser's frame run on the diffuse signal (`diffuseDenoiseWgsl.ts`), whose
 * sample is a colour with a weight in two textures, the reconstruction reading the rays' grid, a rank of pre-convolutions, the accumulation in time bounded by the neighbourhood's colours, the optional
 * convolution of the history. The caller has asked `diffuseDenoiseReady` for the image.
 */
export function encodeDiffuseDenoise(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  settings: DenoiseSettings,
  inputs: { light: GPUTextureView; hits: GPUTextureView; result: GPUTextureView },
) {
  encodeDenoise(rt, encoder, cam, 'diffuse', settings, [
    {
      key: DIFFUSE_KEY,
      rank: 0,
      visibility: inputs.light,
      hits: inputs.hits,
      result: inputs.result,
    },
  ])
}

/** The diffuse signal's history, weight textures and bind groups let go (the image lights the sky another way, or draws the rays' light raw); the others stand. */
export function releaseDiffuseDenoise(gpu: { viewKey?: object }) {
  releaseSignal(gpu, 'diffuse')
}

/** The occlusion's history and bind groups let go (the image draws the occlusion another way, or none); the shadows' stand. */
export function releaseOcclusionDenoise(gpu: { viewKey?: object }) {
  releaseSignal(gpu, 'occlusion')
}

/** The shadows' histories and bind groups let go (the view traces no light); the occlusion's stand. */
export function releaseShadowSignal(gpu: { viewKey?: object }) {
  releaseSignal(gpu, 'shadow')
}

/** One owner a signal: it lets go of its own histories and bind groups (the occlusion's key, the diffuse signal's, or every other) and, for the occlusion, its rejection texture, for the diffuse signal, the weight textures of the work; the textures the signals share go with the last active of them, never with one while another still runs. */
function releaseSignal(gpu: { viewKey?: object }, signal: DenoiseSignalKind) {
  const state = states.get(viewKey(gpu))
  if (!state) return
  state.active.delete(signal)
  if (signal === 'occlusion' && state.rejection) {
    const { texture } = state.rejection
    state.rejection = undefined
    retire(state.device, texture)
  }
  if (signal === 'diffuse') {
    for (const work of state.work) {
      const weight = work.weight
      work.weight = undefined
      if (weight) retire(state.device, weight.texture)
    }
  }
  for (const [key, held] of state.histories) if (ownedBy(signal, key)) dropHistory(state, key, held)
  for (const [key, light] of state.lights) if (ownedBy(signal, key)) dropLight(state, key, light)
  if (!state.active.size) releaseShadowDenoise(gpu)
}

/** The passes of a signal, the ones every signal has and the injestion that only the lights' and the occlusion's have. */
interface DenoiseStages {
  injest?: ReturnType<typeof stagesOf>['injest']
  reconstruct: ReturnType<typeof stagesOf>['reconstruct']
  web: ReturnType<typeof stagesOf>['web']
  temporal: ReturnType<typeof stagesOf>['temporal']
  postFilter: ReturnType<typeof stagesOf>['postFilter']
  final: ReturnType<typeof stagesOf>['final']
}

/** How much brighter this image's pre-exposure is than the image before's (1 where either is nothing): the factor the history's colour is brought to this image's exposure by. */
const exposureChange = (now: number, before: number) => (now > 0 && before > 0 ? now / before : 1)

/** What the passes of a signal's run share this image (`denoiseContext`), and the light the running
 *  job denoises: its bind groups (`cache`), the side of its two histories it reads (`side`), the rect
 *  it works over this image and the one its history was written over (`rect`, `lastRect`). */
interface DenoiseContext {
  rt: WebgpuPagesRuntime
  device: GPUDevice
  encoder: GPUCommandEncoder
  state: State
  image: State['image']
  inputs: NonNullable<ReturnType<typeof prepare>>['inputs']
  lights: NonNullable<ReturnType<typeof prepare>>['lights']
  settings: DenoiseSettings
  signal: DenoiseSignalKind
  diffuse: boolean
  stages: DenoiseStages
  shadowStages?: ReturnType<typeof stagesOf>
  occlusionStages?: ReturnType<typeof occlusionStagesOf>
  base: Omit<Parameters<typeof writeDenoiseParams>[1], 'cut' | 'rect' | 'lastRect'>
  cut: boolean
  /** The frame keys what the denoiser keeps while used (`used`); the images counted number its
   *  histories and the surface it keeps (`run.images`): the retry of an image asked and not drawn
   *  is the same image, which reads the history the image before wrote. */
  frame: number
  counted: number
  target: readonly [number, number]
  whole: SelfShadowRect
  cache: LightCache
  side: number
  rect: SelfShadowRect
  lastRect: SelfShadowRect
}

/** The passes of `signal` over the first `count` of `jobs`, one after the other. */
function encodeDenoise(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  signal: DenoiseSignalKind,
  settings: DenoiseSettings,
  jobs: readonly ShadowDenoiseJob[],
  count = jobs.length,
) {
  const prepared = count ? prepare(rt, cam, signal) : undefined
  if (!prepared) return
  const c = denoiseContext(rt, encoder, signal, settings, prepared)
  for (let j = 0; j < count; j++) denoiseJob(c, jobs[j]!)
  // This image is the one the next reprojects from.
  const staged = stagedOf(c.state, encoder)
  staged.imaged = true
  staged.frame = c.counted
  staged.revision = rt.run.gate.temporalRevision
  staged.size[0] = c.target[0]
  staged.size[1] = c.target[1]
}

/** What the passes of `signal` share this image, its surface kept for the next (`encodeDenoiseKeep`). */
function denoiseContext(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  signal: DenoiseSignalKind,
  settings: DenoiseSettings,
  { device, state, image, inputs, lights }: NonNullable<ReturnType<typeof prepare>>,
): DenoiseContext {
  const frame = rt.run.frame,
    counted = rt.run.images
  state.active.add(signal)
  const diffuse = signal === 'diffuse'
  const target = rt.gpu.targetSize
  const shadowStages = signal === 'shadow' ? stagesOf(device) : undefined
  const occlusionStages = signal === 'occlusion' ? occlusionStagesOf(device) : undefined
  const diffuseStages = diffuse ? diffuseStagesOf(device) : undefined
  if (diffuse) for (const work of state.work) weightOf(device, work, rt.gpu.allocatedSize)
  const whole = [0, 0, target[0], target[1]] as const
  // The history reprojects with the camera of the image the denoiser itself last ran in: none, or one that is not the image before or whose view was cut since, leaves nothing to reproject from.
  // The same for every call of the image (the sun passes and each local light run one after the other), but for a cut of the temporal histories between two of them.
  const cut = image.cut || state.revision !== rt.run.gate.temporalRevision
  const [width, height] = target
  encodeDenoiseKeep(device, encoder, state.meta, inputs, state.blank.view, counted, width, height)
  const base = {
    width,
    height,
    previousWidth: image.previous.size[0],
    previousHeight: image.previous.size[1],
    ratio: settings.upscale ?? 1,
    turn: settings.turn ?? 0,
    maxSamples: settings.reconstructionSamples,
    previousCumulative: 1,
    spread: 1,
    frame: noiseFrame(rt) % 8,
    // The diffuse signal's history is in the exposure of the image before: it is brought to this image's.
    exposure: diffuse ? exposureChange(preExposureOf(rt).now, image.previous.preExposure) : 1,
  }
  const stages: DenoiseStages = (shadowStages ?? occlusionStages ?? diffuseStages)!
  return {
    ...{ rt, device, encoder, state, image, inputs, lights, settings, signal, diffuse },
    ...{ stages, shadowStages, occlusionStages, base, cut, frame, counted, target, whole },
    // The light being denoised and which of its two histories it reads this image: its bind groups are kept per pass and side.
    ...{ cache: undefined as unknown as LightCache, side: 0, rect: whole, lastRect: whole },
  }
}

/** One pass of the running job's light (`DenoiseContext`): its parameters, `fields` over the
 *  context's, its group over `entries` — and the scene's inputs where `withInputs` —, dispatched
 *  over the job's rect. */
function runPass(
  c: DenoiseContext,
  stage: { layout: GPUBindGroupLayout; pipeline: Parameters<typeof dispatchOn>[1] },
  label: string,
  fields: Partial<Parameters<typeof writeDenoiseParams>[1]> & { light?: number; slot?: number },
  entries: GPUBindGroupEntry[],
  withInputs: boolean,
) {
  const { device, cache, encoder, inputs, lights, rect } = c
  const color = c.state.blank.view
  const params = paramsFor(device, cache, encoder, {
    ...c.base,
    cut: false,
    rect,
    lastRect: c.lastRect,
    ...fields,
  })
  const group = groupFor(
    device,
    cache.groups,
    `${label}:${c.side}`,
    stage.layout,
    [
      params.buffer,
      ...(withInputs ? [...inputDeps(inputs, color), ...(lights ? [lights] : [])] : []),
      ...entries.map((entry) => entry.resource),
    ],
    () => [
      ...(withInputs ? sceneEntries(inputs, color, lights) : []),
      { binding: D.params, resource: { buffer: params.buffer, size: DENOISE_PARAMS_BYTES } },
      ...entries,
    ],
  )
  const pass = encoder.beginComputePass({ label: `Trillion3D shadow denoise ${label}` })
  dispatchOn(
    pass,
    stage.pipeline,
    group,
    Math.max(1, ceilDiv(rect[2] - rect[0], SIDE)),
    Math.max(1, ceilDiv(rect[3] - rect[1], SIDE)),
  )
  pass.end()
}

/** The passes of `job`'s light: its samples made and convolved (`denoiseSamples`), its history
 *  (`denoiseHistory`), then its output — the sun's mask, or the light's result. */
function denoiseJob(c: DenoiseContext, job: ShadowDenoiseJob) {
  const { rt, device, state, settings, frame, counted } = c
  c.rect = clampRect(job.rect ?? c.whole, c.target)
  const cache = state.lights.get(job.key) ?? {
    used: frame,
    ...createRuns('Trillion3D shadow denoise parameters', DENOISE_PARAMS_BYTES, namedGroups()),
  }
  c.cache = cache
  cache.used = frame
  state.lights.set(job.key, cache)
  const history = settings.temporalAccumulation
    ? historyFor(device, state, job.key, rt.gpu.allocatedSize, c.rect, c.diffuse)
    : undefined
  const pinned = history && readOf(history, counted)
  c.lastRect = pinned?.rect ?? c.rect
  if (history) history.used = frame
  const turn = pinned?.turn ?? 0
  c.side = turn % 2
  const fresh = c.cut || pinned?.last !== c.image.lastRun
  const light = { light: job.rank }
  const at = denoiseSamples(c, job, light)
  const result = denoiseHistory(c, light, at, history && { history, turn, fresh })
  if (history) stage(state, c.encoder, history, counted, c.rect)
  if (job.sun)
    runPass(
      c,
      c.shadowStages!.finalSun,
      'sun output',
      { slot: job.sun.slot },
      [read(D.sourceA, result.view), { binding: B.out, resource: job.sun.mask }],
      false,
    )
  else
    runPass(
      c,
      c.stages.final,
      'output',
      {},
      [
        ...texelEntries(state, D.sourceA, D.sourceB, result, c.diffuse),
        { binding: B.out, resource: job.result ?? job.visibility },
      ],
      false,
    )
}

/** `job`'s samples: the shadow's and the occlusion's signal first made samples (injestion) — the
 *  diffuse signal's reconstruction reads the trace's own textures —, reconstructed, then
 *  pre-convolved. Returns the work texture that holds them. */
function denoiseSamples(c: DenoiseContext, job: ShadowDenoiseJob, light: { light: number }) {
  const { state, stages, settings, diffuse } = c
  if (stages.injest)
    runPass(
      c,
      stages.injest,
      'injest',
      light,
      [
        read(D.sourceA, job.visibility),
        read(D.sourceB, job.hits),
        { binding: B.out, resource: state.work[0].view },
      ],
      true,
    )
  runPass(
    c,
    stages.reconstruct,
    'reconstruction',
    { ...light, spread: 1 },
    [
      ...(diffuse
        ? [read(D.sourceA, job.visibility), read(D.sourceB, job.hits)]
        : texelEntries(state, D.sourceA, D.sourceB, state.work[0], diffuse)),
      ...texelEntries(state, B.out, B.outSecond, state.work[1], diffuse),
    ],
    true,
  )
  let at = 1
  for (let p = 0; p < settings.preConvolution; p++) {
    runPass(
      c,
      stages.web,
      `pre-convolution ${p}`,
      { ...light, spread: settings.kernelSpread * (1 << p) },
      [
        ...texelEntries(state, D.sourceA, D.sourceB, state.work[at]!, diffuse),
        ...texelEntries(state, B.out, B.outSecond, state.work[1 - at]!, diffuse),
      ],
      true,
    )
    at = 1 - at
  }
  return at
}

/** The light's samples in `state.work[at]` carried through its history (`held`: the history, the
 *  turn it reads, whether it starts again) and the history's convolution. Returns what holds the
 *  result. */
function denoiseHistory(
  c: DenoiseContext,
  light: { light: number },
  at: number,
  held: { history: History; turn: number; fresh: boolean } | undefined,
) {
  const { state, settings, diffuse } = c
  let result = state.work[at]!
  const rejection = held && rejectionOf(c, light, result)
  const convolve = settings.historyConvolutionSamples > 1
  if (held) {
    const { history, turn } = held
    const read0 = history.pair[turn % 2]!
    const write = convolve ? state.work[1 - at]! : history.pair[(turn + 1) % 2]!
    const slot = previousSlot(state.meta, c.counted)
    runPass(
      c,
      c.stages.temporal,
      'temporal',
      { ...light, cut: held.fresh },
      [
        ...texelEntries(state, D.sourceA, D.sourceB, result, diffuse),
        ...(rejection ? [read(D.sourceB, rejection)] : []),
        ...texelEntries(state, D.historyA, D.historyB, read0, diffuse),
        read(D.prevDepth, state.meta.depthViews[slot]!),
        read(D.prevNormals, state.meta.normalViews[slot]!),
        ...texelEntries(state, B.out, B.outSecond, write, diffuse),
      ],
      true,
    )
    result = write
  }
  if (!convolve) return result
  const write = held ? held.history.pair[(held.turn + 1) % 2]! : state.work[1 - at]!
  runPass(
    c,
    c.stages.postFilter,
    'history convolution',
    {
      ...light,
      maxSamples: settings.historyConvolutionSamples,
      spread: settings.historyConvolutionSpread,
    },
    [
      ...texelEntries(state, D.sourceA, D.sourceB, result, diffuse),
      ...texelEntries(state, B.out, B.outSecond, write, diffuse),
    ],
    true,
  )
  return write
}

/** The temporal pass bounds the history with the moments of the neighbourhood the occlusion's
 *  rejection pre-convolution made of the pre-convolved samples (`result`): none for the other
 *  signals. */
function rejectionOf(
  c: DenoiseContext,
  light: { light: number },
  result: { view: GPUTextureView },
) {
  if (c.signal !== 'occlusion') return undefined
  const { state } = c
  const kept = (state.rejection ??= texel(
    c.device,
    'Trillion3D occlusion denoise rejection',
    c.rt.gpu.allocatedSize,
  ))
  runPass(
    c,
    c.occlusionStages!.rejection,
    'rejection pre-convolution',
    light,
    [read(D.sourceA, result.view), { binding: B.out, resource: kept.view }],
    true,
  )
  return kept.view
}

/** `rect` kept inside the drawn image, at least one texel wide and high. */
const clampRect = (rect: SelfShadowRect, target: readonly [number, number]): SelfShadowRect => {
  const x0 = clamp(Math.floor(rect[0]), 0, target[0] - 1)
  const y0 = clamp(Math.floor(rect[1]), 0, target[1] - 1)
  return [
    x0,
    y0,
    clamp(Math.ceil(rect[2]), x0 + 1, target[0]),
    clamp(Math.ceil(rect[3]), y0 + 1, target[1]),
  ]
}

/** The entries of the screen-space group's inputs and of the light buffer. */
const sceneEntries = (inputs: ScreenSpaceInputs, color: GPUTextureView, lights?: GPUBuffer) => [
  ...inputGroupEntries(inputs, color),
  ...(lights ? [{ binding: SD.lights, resource: { buffer: lights } }] : []),
]

/** The entry binding `view` at `binding`. */
const read = (binding: number, view: GPUTextureView): GPUBindGroupEntry => ({
  binding,
  resource: view,
})

/** The entries of `state` that bind the texel `held`: its colour texture at `first` and, for the
 *  diffuse signal (`weighed`), its weight texture at `second` beside it (`State.texels`). A group
 *  binds a number once and its entries are read as it is asked (`groupFor`): a list is never in two
 *  places of one group's entries, nor read past its pass. Allocation-free once made. */
function texelEntries(state: State, first: number, second: number, held: Texel, weighed: boolean) {
  const key = 2 * first + (weighed ? 1 : 0)
  let list = state.texels.get(key)
  if (!list) {
    list = [read(first, held.view)]
    if (weighed) list.push(read(second, held.weight!.view))
    state.texels.set(key, list)
  }
  list[0].resource = held.view
  if (weighed) list[1].resource = held.weight!.view
  return list
}
