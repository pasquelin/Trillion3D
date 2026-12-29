// The translucent light volume made by the bounce's code: its kernels asked at the frame's entry, whether
// an image keeps the scene trace for its cones, and the volume of an image fitted, traced, filtered
// and integrated — only where the bounce lights the image (`wanted`). What the blends, the fog and
// the frame read of it whatever the bounce does is the lighting's (`lighting/translucentBounce/frame.ts`).
import type { TranslucentBounceValues } from '../../../../../sdk-core/src/contracts/translucentBounceOptions.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import { TRANSLUCENT_BOUNCE_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { retireDisposable } from '../../../gpu/core/frameRetire.ts'
import { blueNoiseNow } from '../../../gpu/noise/blueNoiseTextures.ts'
import { surfaceHitReads } from '../../../lighting/surfaceAtlas/frame.ts'
import { historyImages } from '../../../lighting/translucency/history.ts'
import {
  encodeGiPasses,
  LAW_HISTORY_WORDS,
  LAW_WORDS,
  newGiState,
  writeGiFrame,
  type GiCacheRead,
  type GiImage,
  type TranslucentBounceState,
} from './gpu.ts'
import { imageOf, lawOf, reflectionGroupOf, sameLaw } from './image.ts'
import { takeTranslucentBounceRefusal, translucentBounceKernels } from './kernels.ts'
import { log } from '../../../diagnostic/events/log.ts'
import {
  translucentBounceConeFormat,
  translucentBounceGrid,
  type TranslucentBounceGrid,
  type TranslucentBounceGridInto,
} from '../../../lighting/translucentBounce/layout.ts'
import { trianglesStageOf } from './trianglesStage.ts'
import { createGiResources, resourcesFit } from '../../../lighting/translucentBounce/resources.ts'
import { idleExpired } from '../probes/hold.ts'
import {
  translucentBounceEndDistanceOf,
  translucencyCacheLight,
  translucencyCacheProbes,
  translucentBounceFormatSetting,
  translucentBounceSettings,
  wanted,
  wantedAhead,
} from '../../../lighting/translucentBounce/settings.ts'
import { cacheReadOf, type CacheRead } from './cache.ts'
import { cellsHeld, cellsRead, volumeRests } from './rest.ts'
import { viewProbeStoreHeld } from '../../../lighting/bounce/screen/storeOf.ts'

/** Asks the volume's kernels of the device off the frame once the scene's surfaces could read it: the frames are drawn without it while they compile. */
export function askTranslucentBounce(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const v = translucentBounceSettings(rt)
  if (!wantedAhead(rt, v)) return
  const format = translucentBounceConeFormat(device.features, translucentBounceFormatSetting(rt, v))
  const light = translucencyCacheLight(rt, device, v)
  translucentBounceKernels(device, format, light)
  // A refusal leaves the see-through surfaces without the volume: said once, on the console too,
  // as a refused pipeline is (`framePipelines.ts`).
  const reason = takeTranslucentBounceRefusal(device, format, light)
  if (!reason) return
  log.warn(`WebGPU translucent light volume refused: ${reason}`)
  rt.diag.engineDiagnostic(
    'translucent-bounce-refused',
    'The device refused the translucent light volume',
    {
      reason,
    },
  )
}

/** Whether this image wants the scene trace made for the volume's cones (`LightingInputs.probes`): the volume is made, its cones are cast through the
 *  scene's triangles where it can (`translucentBounceHardwareRayTracing`, with the march of the cells on) and the frame holds what the volume needs — a
 *  perspective camera, a grid that fits the device, its four kernels compiled. The lighting then keeps the scene trace for the image (`sceneRaysOf`),
 *  as it does for the view probes and the probe cache. */
export function translucentBounceTraced(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
) {
  const v = translucentBounceSettings(rt)
  if (
    !v.translucentBounceHardwareRayTracing ||
    !v.translucentBounceTraceFromVolume ||
    !wanted(rt, v) ||
    volumeRests(rt, v) ||
    cam.perspective !== 1
  )
    return false
  const format = translucentBounceConeFormat(device.features, translucentBounceFormatSetting(rt, v))
  const light = translucencyCacheLight(rt, device, v)
  return (
    !!translucentBounceKernels(device, format, light) &&
    !!fittedGrid(rt, device, v, cam, v.translucentBounceTracingResolution)
  )
}

/** The textures given back, their groups forgotten: the next image makes them again. */
function release(device: GPUDevice, held: TranslucentBounceState) {
  if (!held.resources) return
  retireDisposable(device, held.resources)
  held.resources = held.groups = held.traceGroup = undefined
  held.known = false
}

/** Nothing published: the surfaces read the sky light's irradiance alone, and the history is none; the textures are given back once the
 *  volume has not been made for `KEEP_IMAGES` images: the eighth image without it frees them. */
function unpublish(device: GPUDevice, held: TranslucentBounceState) {
  held.published.volume = held.published.fogView = undefined
  held.known = false
  held.marks = 'none'
  if (idleExpired(held)) release(device, held)
}

/** The resources at the size of `grid`: the held ones, else made, the old given back. */
function resourcesFor(
  device: GPUDevice,
  held: TranslucentBounceState,
  grid: TranslucentBounceGrid,
  tracing: number,
  coneFormat: GPUTextureFormat,
) {
  if (held.resources && resourcesFit(held.resources, grid, tracing, coneFormat))
    return held.resources
  retireDisposable(device, held.resources)
  held.resources = createGiResources(device, grid, tracing, coneFormat)
  held.groups = held.traceGroup = undefined
  held.known = false
  return held.resources
}

/** What the trace reads of the frame, written into the state's inputs: the view probes' parameters, the cascades, the lights, the noise,
 *  the probe cache (the volume's own, or the world's where shared) and the field; false while the frame lacks any of it. */
function traceInputs(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  held: TranslucentBounceState,
  v: TranslucentBounceValues,
  params: GPUBuffer,
  lights: GPUBuffer,
  blue: GPUTextureView,
) {
  const probes = translucencyCacheProbes(rt, v)
  const placeholders = rt.gpu.deferred?.placeholders
  if (!placeholders) return false
  const light = translucencyCacheLight(rt, device, v)
  const cache = probes?.cache.views ?? viewProbeStoreHeld(rt)?.noCache(device, light)
  if (!cache) return false
  const inputs = held.inputs
  inputs.params = params
  inputs.bounceGrid = probes?.uniform ?? placeholders.bounceGrid
  inputs.probes = probes?.table ?? placeholders.probes
  inputs.lights = lights
  inputs.blue = blue
  inputs.cacheFinal = cache.final
  inputs.cacheRaw = cache.raw
  inputs.cacheSky = cache.sky
  inputs.reads = surfaceHitReads(rt, device, inputs.reads, light)
  return true
}

/** The cells of `grid` as the surfaces read them and the mark covers them. */
function publishCells({ published }: TranslucentBounceState, grid: TranslucentBounceGrid) {
  const cells = published.grid
  cells[0] = grid.x
  cells[1] = grid.y
  cells[2] = grid.z
  cells[3] = 1
  published.shift = grid.shift
}

/** The state after an image the volume rests in (`volumeRests`): nothing published and no history, but its textures, its cells and the
 *  pool they mark ready, so that the image it starts again in marks its probes and traces it whole. */
function rest(
  held: TranslucentBounceState,
  grid: TranslucentBounceGrid,
  marks: TranslucentBounceState['marks'],
) {
  held.published.volume = held.published.fogView = undefined
  held.known = false
  held.marks = marks
  publishCells(held, grid)
}

/** The state after an image: the volume written is the history of the next, the surfaces read it, the history's view-projection is kept; the
 *  cells' probes are marked in the pool `marks` names, where the probe cache is read. */
function publish(
  held: TranslucentBounceState,
  grid: TranslucentBounceGrid,
  v: TranslucentBounceValues,
  image: GiImage,
  kept: boolean,
  marks: TranslucentBounceState['marks'],
) {
  const { published } = held
  published.volume = held.resources!.volumes[held.turn]
  published.fogView = held.resources!.fogVolume
  publishCells(held, grid)
  const law = published.z
  law[0] = grid.logZScale
  law[1] = grid.logZOffset
  law[2] = grid.zScale
  law[3] = 0
  held.turn = (1 - held.turn) as 0 | 1
  held.known = true
  held.previous.set(image.viewProjection)
  held.previousEye.set(image.eye)
  // Cells that came in begin their own history.
  held.frames = kept && cellsHeld(held) ? held.frames + 1 : 1
  held.past.set(held.window)
  held.horizon = v.translucentBounceTemporalReprojection
    ? historyImages(v.translucentBounceTemporalHistoryWeight)
    : 1
  held.marks = marks
}

/** Whether the frame holds what the trace reads, written into the state's inputs (`traceInputs`): the view probes' parameters, the lights
 *  and the blue noise among it. */
function traceReady(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  held: TranslucentBounceState,
  v: TranslucentBounceValues,
) {
  const probes = rt.gpu.viewProbes
  const params = probes?.indirect && probes.resources.params
  const noise = blueNoiseNow(device)
  const lights = rt.lights.buffer
  return !!(
    lights &&
    params &&
    noise &&
    traceInputs(rt, device, held, v, params, lights, noise.view)
  )
}

/** The pool the cells' probes are marked in: none without a cache read, the world's where shared, else the volume's own. */
const marksOf = (cached: boolean, shared: boolean): TranslucentBounceState['marks'] =>
  !cached ? 'none' : shared ? 'shared' : 'own'

/** The numbers an image is made at, and its grid: scratch, rewritten by each image. */
const LAW = new Float64Array(LAW_WORDS)
const GRID = {} as TranslucentBounceGridInto
const PASS = { label: TRANSLUCENT_BOUNCE_PASS }
/** How this image reads the probe cache: rewritten by each image. */
const CACHE_READ: CacheRead = { radiusScale: 0, resolution: 0, mipmaps: 0, sky: false }
const READ: GiCacheRead = { cached: false, bias: 0, cache: CACHE_READ }

/** The grid fitted to the view, none where a side of the traced cones' texture would pass the device's 3D textures. */
function fittedGrid(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  v: TranslucentBounceValues,
  cam: EngineCamera,
  tracing: number,
) {
  const { targetSize } = rt.gpu
  const grid = translucentBounceGrid(
    v,
    targetSize[0],
    targetSize[1],
    cam.near,
    translucentBounceEndDistanceOf(rt, v),
    GRID,
  )
  const limit = device.limits?.maxTextureDimension3D ?? 2048
  return Math.max(grid.x * tracing, grid.y * tracing, grid.z * 2) > limit ? undefined : grid
}

/** How this image reads the probe cache (`READ`, `CACHE_READ`), and the history it keeps: whether the volume of the last image is the
 *  history of this one, the law of its slices, the way the cones are traced (`traced`: through the scene's triangles or the field) and the world's temporal revision unmoved. */
function settleHistory(
  rt: WebgpuPagesRuntime,
  held: TranslucentBounceState,
  grid: TranslucentBounceGrid,
  v: TranslucentBounceValues,
  cam: EngineCamera,
  cached: boolean,
  shared: boolean,
  traced: boolean,
) {
  READ.cached = cached
  // Only the world's cache is read and marked coarser than the cascade that covers a cell: the volume's own has no bias.
  READ.bias = cached && shared ? v.translucentBounceProbeCacheClipmapBias : 0
  cacheReadOf(CACHE_READ, rt, v)
  lawOf(LAW, grid, v.translucentBounceTracingResolution, cam.near, v, traced, READ.bias)
  const sameHistory = sameLaw(held.law, LAW, LAW_HISTORY_WORDS)
  if (!sameLaw(held.law, LAW, LAW_WORDS)) held.law.set(LAW)
  const cut = rt.run.gate.temporalRevision !== held.revision
  held.revision = rt.run.gate.temporalRevision
  return held.known && !cut && v.translucentBounceTemporalReprojection && sameHistory
}

/**
 * The translucency global illumination volume of this image, built after the view probes and the probe cache (`traceViewProbes`,
 * `flushProbeCache`) and before the blends read it: the grid fitted to the view, its cells' cones traced, filtered and integrated into
 * the harmonics (`encodeGiPasses`). An image that casts no view probe, a scene with no blended surface, a camera that is not a perspective
 * or a setting off makes nothing and publishes none: the surfaces read the sky light. A volume at rest (`volumeRests`) encodes nothing.
 */
export function encodeTranslucentBounce(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu } = rt
  const v = translucentBounceSettings(rt)
  if (!wanted(rt, v))
    return void (gpu.translucentBounce && unpublish(device, gpu.translucentBounce))
  const held = (gpu.translucentBounce ??= newGiState(rt))
  // The four kernels are made whole, asked at the frame's entry (`askTranslucentBounce`): none, no pass.
  const coneFormat = translucentBounceConeFormat(
    device.features,
    translucentBounceFormatSetting(rt, v),
  )
  const light = translucencyCacheLight(rt, device, v)
  const kernels = translucentBounceKernels(device, coneFormat, light)
  const probes = gpu.viewProbes
  const group = reflectionGroupOf(rt)
  const ready = traceReady(rt, device, held, v)
  if (!kernels || !ready || !group || cam.perspective !== 1) return unpublish(device, held)
  const tracing = v.translucentBounceTracingResolution
  const grid = fittedGrid(rt, device, v, cam, tracing)
  if (!grid) return unpublish(device, held)
  resourcesFor(device, held, grid, tracing, coneFormat)
  held.idle = 0
  const cached = probes !== undefined && !!translucencyCacheProbes(rt, v)?.cache.views
  const shared = v.translucentBounceShareProbeCacheWithOpaque
  if (volumeRests(rt, v)) return rest(held, grid, marksOf(cached, shared))
  const triangles = trianglesStageOf(rt, device, held, v, coneFormat, light)
  const history = settleHistory(rt, held, grid, v, cam, cached, shared, !!triangles)
  const image = imageOf(rt, cam, history, triangles?.rays)
  cellsRead(held.window, rt, grid)
  writeGiFrame(device, held, grid, v, image, READ)
  const pass = encoder.beginComputePass(PASS)
  encodeGiPasses(device, pass, held, kernels, grid, v, held.inputs, group, triangles)
  pass.end()
  publish(held, grid, v, image, history, marksOf(cached, shared))
}
