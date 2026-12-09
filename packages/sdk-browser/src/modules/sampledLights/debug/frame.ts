/**
 * THE SAMPLED LIGHTING'S DEBUG VIEWS over the display image, drawn after the image is composed: the numbered views of the denoiser (`modes.ts`, `visualizeWgsl.ts`) in one screen pass
 * a tile with their label, the tiles of the classification (`tileOverlay.ts`), the count of rays each trace method got and the light complexity view (`complexity/view.ts`). Text goes through the lines the hair strands' views draw
 * (`../../../diagnostic/see/debugLines.ts`). Nothing, and every pass given back, while none is asked.
 */
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { retireOrDestroy } from '../../../gpu/core/frameRetire.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import {
  createWebgpuBindIdentity,
  type WebgpuBindIdentity,
} from '../../../gpu/bind/bindIdentity.ts'
import {
  computeTextureEntry,
  computeUniformEntry,
  pipelineGroup,
} from '../../../gpu/core/computeBindings.ts'
import { createGpuPeriodicReadback } from '../../../gpu/core/periodicReadback.ts'
import {
  drawScreenPass,
  screenPassPipeline,
  screenPassReady,
} from '../../../diagnostic/see/screenPass.ts'
import { createTextOverlay, TEXT_LINE } from '../../../diagnostic/see/textOverlay.ts'
import { DEBUG_COLORS } from '../../../diagnostic/see/debugLines.ts'
import { followSampledLights } from '../sampledRead.ts'
import { SAMPLED_TILE_MODES } from '../../../lighting/lightSampling/parameters.ts'
import {
  complexityTargetOf,
  overviewLayout,
  tileRect,
  visualizeLabel,
  visualizeViewOf,
  isOverview,
} from './modes.ts'
import { encodeCasters, releaseCasters } from './casters/casters.ts'
import { castersTraced } from './casters/castersGate.ts'
import { complexitySubmitted, disposeComplexity, drawComplexity } from './complexity/view.ts'
import { debugPixelsOf, forgetSampledOf, releaseDebugPixels, sampledOfFrame } from './state.ts'
import {
  createTileOverlay,
  tileClassificationDownsampled,
  tileClassificationInput,
  writeTileTable,
} from './tileOverlay.ts'
import { CASTER_HITS_FORMAT } from './casters/castersWgsl.ts'
import { VISUALIZE_BLOCK_WORDS, VISUALIZE_ENTRY, VISUALIZE_WGSL } from './visualizeWgsl.ts'

/** The pixels from the display's edge the tables start. */
const LINE = TEXT_LINE
const LEFT = 50

/** The bytes between the blocks of two tiles in the block buffer (a uniform binding's offset alignment) and the most tiles a view has. */
const BLOCK_STRIDE = 256
const MAX_TILES = 16

/** The bytes the readback holds: the trace counts, then the tiles' counts for the view and for the downsampled view. */
const COUNT_BYTES = 16
const TILE_COUNT_BYTES = SAMPLED_TILE_MODES * 4

/** What the numbered views keep from one image to the next. */
interface Visualize {
  pipeline: ReturnType<typeof screenPassPipeline>
  block: GPUBuffer
  /** Bound for the rays' hits where the image casts none (the views then paint the surface alone). */
  idleHits: GPUTexture
  idleHitsView: GPUTextureView
  /** The words of a tile's block, written in place for each tile. */
  words: Float32Array<ArrayBuffer>
  flags: Uint32Array<ArrayBuffer>
  /** The rectangle of a tile, written in place for each tile, the size of the casters' rays and each tile's group by slot. */
  rect: [number, number, number, number]
  castersSize: [number, number]
  tiles: TileGroup[]
}

interface DebugState {
  readonly text: ReturnType<typeof createTextOverlay>
  visualize?: Visualize
  tiles?: ReturnType<typeof createTileOverlay>
  reader?: ReturnType<typeof createGpuPeriodicReadback>
  /** The last counts read back: the rays of the screen, the distance field and the shadow maps, then the tiles of the view and of the downsampled view by mode. */
  counts: Uint32Array
}
const states = new WeakMap<object, DebugState>()

const stateOf = (rt: WebgpuPagesRuntime, device: GPUDevice): DebugState => {
  let state = states.get(rt)
  if (!state) {
    const counts = new Uint32Array(4 + 2 * SAMPLED_TILE_MODES)
    state = { text: createTextOverlay(device, rt.run.gate), counts }
    state.reader = createGpuPeriodicReadback(
      device,
      {
        label: 'Trillion3D sampled debug counts',
        bytes: COUNT_BYTES + 2 * TILE_COUNT_BYTES,
        eager: true,
      },
      (mapped) => counts.set(new Uint32Array(mapped, 0, counts.length)),
    )
    states.set(rt, state)
  }
  return state
}

/** A tile's group, kept by its slot of the view: what it binds, its block's binding and the view's
 *  uniform's, written over at each image, and the group made again only where one moved. */
interface TileGroup {
  readonly identity: WebgpuBindIdentity
  readonly resources: GPUBindingResource[]
  readonly block: GPUBufferBinding
  uniform: GPUBufferBinding
  /** The group, as the screen pass binds its groups. */
  readonly groups: GPUBindGroup[]
}

/** The group of the tile in slot `index`, over its block of `block`. */
const tileGroup = (block: GPUBuffer, index: number): TileGroup => ({
  identity: createWebgpuBindIdentity(),
  resources: [],
  block: { buffer: block, offset: index * BLOCK_STRIDE, size: VISUALIZE_BLOCK_WORDS * 4 },
  uniform: { buffer: undefined as never },
  groups: [],
})

/** A tile's block as floats and as the words it shares them with. */
function blockOf() {
  const words = new Float32Array(VISUALIZE_BLOCK_WORDS)
  return { words, flags: new Uint32Array(words.buffer) }
}

/** The layout of a view's bindings, in the order the program declares them: the opaque depth is level 0 of the depth pyramid (a float texture the layout derived from the program would call filterable). */
const visualizeLayout = oncePerDevice((device: GPUDevice) => {
  const fragment = GPUShaderStage.FRAGMENT
  const float = (binding: number, dimension: GPUTextureViewDimension = '2d') =>
    computeTextureEntry(binding, 'unfilterable-float', dimension, fragment)
  return device.createBindGroupLayout({
    label: 'Trillion3D sampled visualize',
    entries: [
      computeUniformEntry(0, {}, fragment),
      float(1),
      float(2),
      float(3),
      computeTextureEntry(4, 'uint', '2d', fragment),
      float(5),
      computeTextureEntry(6, 'uint', '2d', fragment),
      computeUniformEntry(7, {}, fragment),
      float(8, '2d-array'),
      float(9, '2d-array'),
      computeTextureEntry(10, 'uint', '2d-array', fragment),
      computeTextureEntry(11, 'uint', '2d', fragment),
    ],
  })
})

/** The stand-in texture bound for the rays' hits, and its view. */
function idleHitsOf(device: GPUDevice) {
  const idleHits = device.createTexture({
    label: 'Trillion3D sampled visualize idle hits',
    size: [1, 1],
    format: CASTER_HITS_FORMAT,
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  return { idleHits, idleHitsView: idleHits.createView() }
}

/** The numbered views' pipeline, tiles' blocks, stand-in and words, made when the views first show. */
const createVisualize = (device: GPUDevice): Visualize => ({
  pipeline: screenPassPipeline(
    device,
    'Trillion3D sampled visualize',
    VISUALIZE_WGSL,
    VISUALIZE_ENTRY,
    device.createPipelineLayout({ bindGroupLayouts: [visualizeLayout(device)] }),
  ),
  block: device.createBuffer({
    label: 'Trillion3D sampled visualize block',
    size: BLOCK_STRIDE * MAX_TILES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  }),
  ...idleHitsOf(device),
  ...blockOf(),
  rect: [0, 0, 0, 0],
  castersSize: [0, 0],
  tiles: [],
})

/** What a runtime's debug views made on the GPU, let go, each buffer and texture retired on `device`
 *  with the image that may still name it (destroyed at once where there is none): their text, the
 *  views' block and stand-in, the tiles' overlay and the counts' readback. */
function releaseState(state: DebugState, device: GPUDevice | undefined) {
  state.text.dispose(device)
  retireOrDestroy(device, state.visualize?.block)
  retireOrDestroy(device, state.visualize?.idleHits)
  state.tiles?.release(device)
  state.reader?.dispose()
}

/** Gives the passes of a runtime's sampled lighting debug views back — the view turned off, the
 *  module's stop, a session's close —, retired with the image that may still name them, and
 *  forgets the samples they would read (`forgetSampledOf`). Whether they held any. */
export function disposeSampledDebug(rt: WebgpuPagesRuntime) {
  const state = states.get(rt)
  states.delete(rt)
  forgetSampledOf(rt)
  if (state) releaseState(state, rt.gpu.device)
  const pixels = releaseDebugPixels(rt)
  const casters = releaseCasters(rt)
  return disposeComplexity(rt) || !!state || pixels || casters
}

/** Requests mapping of the counts, once the frame that copied them is submitted. */
export function sampledDebugSubmitted(rt: object) {
  states.get(rt)?.reader?.submitted()
  complexitySubmitted(rt)
}

/** The numbered views, one screen pass a tile, with their labels written at the foot of each. */
function drawVisualize(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  state: DebugState,
  view: number,
) {
  const { gpu } = rt
  const samples = sampledOfFrame(rt, rt.run.frame)
  const target = gpu.displayView
  if (!samples || !target) return
  const values = followSampledLights(rt)
  const visualize = (state.visualize ??= createVisualize(device))
  const debugPixels = debugPixelsOf(rt)
  const pipeline = screenPassReady(device, visualize.pipeline, rt.run.gate)
  if (!pipeline || !debugPixels) return
  const layout = overviewLayout(view)
  const single = !isOverview(view)
  const size = gpu.displaySize
  const deferred = gpu.deferred
  const { surfaces } = gpu
  // The depth of the opaque surfaces alone: level 0 of the depth pyramid, its first layer.
  const opaqueDepth = rt.vis.gpuHiz?.depth()?.resources[0]
  if (!deferred || !surfaces || !opaqueDepth) return
  const stores = surfaces.stores()
  // One set of rays serves every tile: the tiles of an overview are of one size.
  const first = tileRect(size, 0, layout.perRow, single, visualize.rect)
  visualize.castersSize[0] = first[2]
  visualize.castersSize[1] = first[3]
  const traced = castersTraced(rt)
    ? encodeCasters(rt, device, encoder, visualize.castersSize)
    : undefined
  const hits = traced?.hits
  for (let index = 0; index < layout.tiles.length; index++) {
    const tile = layout.tiles[index]!
    if (tile < 0) continue
    const rect = tileRect(size, index, layout.perRow, single, visualize.rect)
    const label = visualizeLabel(
      tile,
      hits !== undefined && values.sampledLightsEvaluateMaterialMode > 0,
      traced?.hair !== undefined,
    )
    const { words, flags } = visualize
    words.set(rect, 0)
    words[4] = samples.geometry.view[0]
    words[5] = samples.geometry.view[1]
    words[6] = values.sampledLightsTemporalMaxFrames
    words[7] = values.sampledLightsSpatialHistoryDeviation
    words[12] = values.sampledLightsVisualizeShadowCasterMissingDistance
    words[13] = values.sampledLightsVisualizeShadowCasterPoorDistance
    flags[8] = tile
    flags[9] = single ? 0 : 1
    flags[10] = hits ? 1 : 0
    flags[11] = traced?.hair ? 1 : 0
    // One block a tile: the writes land before the commands run, so a shared block would give every tile the last one's.
    const offset = index * BLOCK_STRIDE
    device.queue.writeBuffer(visualize.block, offset, words)
    // The tile's group by its slot, made again only where what it binds moved: nothing made an image.
    const held = (visualize.tiles[index] ??= tileGroup(visualize.block, index))
    if (held.uniform.buffer !== deferred.uniform) held.uniform = { buffer: deferred.uniform }
    const bound = held.resources
    bound[0] = held.block
    bound[1] = samples.resolvedDiffuse
    bound[2] = samples.filtered.diffuse
    bound[3] = samples.filtered.specular
    bound[4] = samples.filtered.frames
    bound[5] = debugPixels
    bound[6] = hits ?? visualize.idleHitsView
    bound[7] = held.uniform
    bound[8] = opaqueDepth
    bound[9] = stores[0]
    bound[10] = stores[1]
    bound[11] = traced?.hair ?? visualize.idleHitsView
    const { next } = held.identity
    next[0] = pipeline
    for (let k = 0; k < bound.length; k++) next[k + 1] = bound[k]
    next.length = bound.length + 1
    if (held.identity.moved()) held.groups[0] = pipelineGroup(device, pipeline, bound)
    drawScreenPass(encoder, 'Trillion3D sampled visualize', pipeline, target, held.groups, rect)
    if (label)
      state.text.lines.text(label, rect[0] + 8, rect[1] + rect[3] - 20, DEBUG_COLORS.yellow)
  }
}

/** The tiles of the classification the setting asks for, and the table of their counts. */
function drawTiles(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  state: DebugState,
  setting: number,
) {
  const { gpu } = rt
  const samples = sampledOfFrame(rt, rt.run.frame)
  const target = gpu.displayView
  if (!samples || !target) return
  // Only the surfaces' tiles are kept for the view: the hair strands' and the nearest layer's classification are their own images'.
  if (tileClassificationInput(setting) !== 0) return
  const downsampled = tileClassificationDownsampled(setting)
  const { geometry, debug } = samples
  const overlay = (state.tiles ??= createTileOverlay(device))
  tileScale[0] = gpu.displaySize[0] / geometry.view[0]
  tileScale[1] = gpu.displaySize[1] / geometry.view[1]
  overlay.encode(
    encoder,
    target,
    gpu.displaySize,
    tileScale,
    downsampled ? geometry.downsample[0] : 1,
    geometry.tileListStride,
    downsampled ? debug.downAllocator : debug.allocator,
    downsampled ? debug.downData : debug.data,
  )
  const at = 4 + (downsampled ? SAMPLED_TILE_MODES : 0)
  writeTileTable(state.text.lines, state.counts, at, LEFT, 40, LINE)
}

/** The view's pixels turned to the display's, rewritten for each draw of the tiles. */
const tileScale: [number, number] = [1, 1]

/** The trace stats' row heads, and where each row's count is read in the counts (none: 0). */
const TRACE_ROWS = [
  'PAGED_SHADOW',
  'Screen',
  'World',
  'World Mtrl Retrace',
  'Volume',
  'TLV Cascade 0',
  'TLV Cascade 1',
].map((name) => `${name.padEnd(18)}: `)
const TRACE_COUNT_AT = [2, 0, 1, -1, -1, -1, -1] as const

/** The count of rays each trace method got, written from the right fifth of the image. */
function writeTraceStats(state: DebugState, size: readonly [number, number]) {
  const x = Math.round(size[0] * 0.8)
  let y = Math.round(size[1] * 0.3)
  state.text.lines.text('Trace Stats', x, y, DEBUG_COLORS.emerald)
  for (let row = 0; row < TRACE_ROWS.length; row++) {
    const at = TRACE_COUNT_AT[row]!
    const count = at < 0 ? 0 : state.counts[at]!
    state.text.lines.text(`${TRACE_ROWS[row]!}${count}`, x, (y += LINE), DEBUG_COLORS.white)
  }
}

/** Copies the counts the views write out, on a sampled image. */
function sampleCounts(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder, state: DebugState) {
  const samples = sampledOfFrame(rt, rt.run.frame)
  const reader = state.reader
  if (!samples || !reader?.due(rt.run.frame)) return
  const { debug } = samples
  if (!reader.copy(encoder, debug.compactCount, 0, COUNT_BYTES)) return
  reader.sampled(rt.run.frame)
  reader.copy(encoder, debug.allocator, 0, TILE_COUNT_BYTES)
  reader.copy(encoder, debug.downAllocator, 0, TILE_COUNT_BYTES)
}

/** Whether the image draws any view of the sampled lighting's debug (`encodeSampledDebug`). */
function sampledDebugAsked(rt: WebgpuPagesRuntime) {
  const values = followSampledLights(rt)
  return (
    values.sampledLights &&
    (visualizeViewOf(values, rt.run.diagnostic) > 0 ||
      complexityTargetOf(values, rt.run.diagnostic) > 0 ||
      values.sampledLightsVisualizeTileClassification > 0 ||
      (values.sampledLightsDebug > 0 && values.sampledLightsDebugTraceStats))
  )
}

/** Draws the sampled lighting's debug views over the display image of `rt`. */
export function encodeSampledDebug(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu } = rt
  if (!sampledDebugAsked(rt) || !gpu.displayView) {
    disposeSampledDebug(rt)
    return
  }
  const values = followSampledLights(rt)
  const state = stateOf(rt, device)
  state.text.begin(cam)
  sampleCounts(rt, encoder, state)
  const view = visualizeViewOf(values, rt.run.diagnostic)
  if (view > 0) drawVisualize(rt, device, encoder, state, view)
  if (values.sampledLightsVisualizeTileClassification > 0)
    drawTiles(rt, device, encoder, state, values.sampledLightsVisualizeTileClassification)
  if (values.sampledLightsDebug > 0 && values.sampledLightsDebugTraceStats)
    writeTraceStats(state, gpu.displaySize)
  const complexity = complexityTargetOf(values, rt.run.diagnostic)
  if (complexity > 0) drawComplexity(rt, device, encoder, state.text.lines, cam, values, complexity)
  else disposeComplexity(rt)
  state.text.encode(encoder, gpu.displayView, gpu.displaySize, cam)
}
