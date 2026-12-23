/**
 * Host side of the shadow mask denoise (`denoiseWgsl.ts`, `shadowDenoise`): which passes it runs
 * (`denoisePasses`), the bindings and pipelines of its kernels, the uniform ring its passes read at a dynamic
 * offset each (a frame's passes are all encoded before the queue runs them, so each has a slot of its own),
 * the tile list buffers and the scratch textures it alternates with the masks — kept by the shadow set whose masks it
 * filters and freed with it (`DenoiseHolder`, `releasePagedShadowDenoise`). A tile pass (`denoiseTilesWgsl.ts`)
 * lists the 8 x 8 tiles with a penumbra within the reach of the filter, and the filter passes dispatch
 * indirectly over those alone: mask → scratch A → scratch B → ..., then a last pass copies the listed tiles back
 * into the mask. Every other pixel is never written, so it stays the mask the projection wrote, and a filter
 * pass reads such a neighbour from the mask itself (`dnOrig`). The tiles the penumbra of a sun of no ray reaches are listed the
 * same way (`encodePenumbraTiles`), from the words the projection itself wrote (`sunTilesFor`): no pass reads the mask back for
 * them, and no filter runs over them, their suns' disks being read in the map (`../projection/sunDisksProjection.ts`).
 * The suns' and the local lights' masks are filtered once the projection and the shadows laid into them are
 * written (`denoiseProjected`); each per-light layer, once its light's projection and the shadows added to it are
 * (`denoiseLayer`).
 */
import { createCachedGroup } from '../../../../gpu/bind/cachedGroup.ts'
import {
  computeStorageEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../../gpu/core/computeBindings.ts'
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import {
  DENOISE_FORMAT,
  DENOISE_GROUP,
  DENOISE_PARAM_WORDS,
  RING_SLOTS,
  TILE_ARGS_BYTES,
  TILE_COUNTER_BYTES,
  TILE_LIST_BYTES,
  retireTiles,
  ringStride,
  scratchDescriptor,
  scratchFits,
  sunsArray,
  tileCapacity,
  tilesAcross,
  type DenoiseGroups,
  type DenoiseHolder,
  type DenoiseKind,
  type DenoiseState,
  type Scratch,
  type TileBuffers,
} from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { arrayView } from '../../../../gpu/core/textureViews.ts'
import {
  PAGED_SHADOW_DENOISE_PASS,
  PAGED_SHADOW_DENOISE_TILES_PASS,
} from '../../../../diagnostic/time/stage/passLabels.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import {
  compilesOf,
  listSwapped,
  type PreparedPipeline,
} from '../../../../lighting/deferred/fullscreen.ts'
import type { LandingGate } from '../../../../lighting/deferred/compileLedger.ts'
import {
  DENOISE_BINDING,
  TILE_BINDING,
  pagedShadowDenoiseWgsl,
  PENUMBRA_SUNS,
} from './denoiseWgsl.ts'
import {
  denoiseTileReach,
  pagedShadowDenoiseMarkWgsl,
  pagedShadowDenoiseTilesWgsl,
} from './denoiseTilesWgsl.ts'
import { uniformBuffer } from '../../../../gpu/core/uniformBlock.ts'
import { preparedComputeStage, stageOver } from '../../../../gpu/core/computeStages.ts'

const STEP: GPUComputePassDescriptor = { label: PAGED_SHADOW_DENOISE_PASS }
const TILES_STEP: GPUComputePassDescriptor = { label: PAGED_SHADOW_DENOISE_TILES_PASS }

/** The camera and the target the geometry weights reconstruct pixels with. */
export interface DenoiseView {
  /** World → view, column-major (−Z forward). */
  view: ArrayLike<number>
  /** View → clip, column-major, reverse-Z. */
  projection: ArrayLike<number>
  /** The size the view is drawn at. */
  width: number
  height: number
  /** The image's depth (depth32float) and normals (xyz = world normal). */
  depth: GPUTextureView
  normals: GPUTextureView
  /** The session's frame gate: what the denoise's kernels swapped in tell as they land (`denoiseReady`). */
  gate: LandingGate
}

/** @internal The filter dispatches a frame's denoise runs for `iterations` filter passes: those, and the last copy of the listed tiles into the mask (0 for 0). */
export const denoisePasses = (iterations: number) => (iterations <= 0 ? 0 : iterations + 1)

/** @internal The words of one slot of the uniform: `DenoiseParams` (`denoiseWgsl.ts`), for the pass `pass` of `iterations` over `rect` (the pass `iterations` is the last copy), `layers` the layers of a suns' array. */
export function writeDenoiseParams(
  into: Float32Array,
  view: DenoiseView,
  rect: readonly [number, number, number, number],
  iterations: number,
  pass: number,
  layers = 1,
  lights: readonly { readonly direction: ArrayLike<number> }[] = NO_LIGHTS,
) {
  const { projection: P, view: V } = view
  const ints = new Int32Array(into.buffer, into.byteOffset, 4)
  ints.set(rect)
  into[4] = P[10]
  into[5] = P[14]
  into[6] = P[11]
  into[7] = P[15]
  into[8] = P[0]
  into[9] = P[5]
  into[10] = 2 / view.width
  into[11] = 2 / view.height
  // The rotation's rows: world → view is the upper 3x3 of the column-major view matrix.
  for (let r = 0; r < 3; r++) {
    into[12 + 4 * r] = V[r]
    into[13 + 4 * r] = V[4 + r]
    into[14 + 4 * r] = V[8 + r]
    into[15 + 4 * r] = 0
  }
  // An off-centre lens: how far its axis stands from the image's centre, right and down.
  into[15] = P[8]
  into[19] = -P[9]
  const copy = pass === iterations
  into[24] = copy ? 0 : 2 ** pass
  into[25] = copy ? 1 : 0
  // Past the first pass the source is a scratch, which holds the listed tiles alone.
  into[26] = pass > 0 && !copy ? 1 : 0
  into[27] = denoiseTileReach(iterations)
  new Int32Array(into.buffer, into.byteOffset + 112, 4).set([layers, 0, 0, 0])
  writePenumbraSuns(into, view, lights)
}

const NO_LIGHTS: readonly { readonly direction: ArrayLike<number> }[] = []

/** The screen's directions of the suns `lights` toward `into`'s penumbra (`dn.suns`), a sun each: at the pixel `p` a sun's shadows
 *  run along `xy - p z`, the direction of its light through the view's projection. */
function writePenumbraSuns(
  into: Float32Array,
  { view: V, projection: P, width, height }: DenoiseView,
  lights: readonly { readonly direction: ArrayLike<number> }[],
) {
  into.fill(0, PENUMBRA_SUNS_AT, PENUMBRA_SUNS_AT + 4 * PENUMBRA_SUNS)
  for (let k = 0; k < Math.min(lights.length, PENUMBRA_SUNS); k++) {
    const d = lights[k]!.direction
    const a = V[0]! * d[0]! + V[4]! * d[1]! + V[8]! * d[2]!
    const b = V[1]! * d[0]! + V[5]! * d[1]! + V[9]! * d[2]!
    const c = V[2]! * d[0]! + V[6]! * d[1]! + V[10]! * d[2]!
    const w = P[3]! * a + P[7]! * b + P[11]! * c
    const at = PENUMBRA_SUNS_AT + 4 * k
    into[at] = (width / 2) * (P[0]! * a + P[4]! * b + P[8]! * c + w)
    into[at + 1] = (height / 2) * (w - P[1]! * a - P[5]! * b - P[9]! * c)
    into[at + 2] = w
  }
}

/** The word of the parameters the suns' directions start at (`writePenumbraSuns`). */
const PENUMBRA_SUNS_AT = 32

interface Pipes {
  layout: GPUBindGroupLayout
  pipeline: PreparedPipeline<GPUComputePipeline>
  /** The tile pass's reduction of this kind's mask to the stats of its tiles. */
  stats: { layout: GPUBindGroupLayout; pipeline: PreparedPipeline<GPUComputePipeline> }
  /** The kernels this kind runs, held for the device (`denoiseStages`): its filter and its tile
   *  pass, and the marking and the arguments every kind shares. */
  stages: readonly PreparedPipeline<GPUComputePipeline>[]
}

/** What the kinds share of the tile pass: the marking and the arguments. */
interface MarkPipes {
  layout: GPUBindGroupLayout
  mark: PreparedPipeline<GPUComputePipeline>
  /** The marks of the suns' penumbra, by the reach its projection wrote (`pagedShadowPenumbraMark`). */
  penumbra: PreparedPipeline<GPUComputePipeline>
  args: PreparedPipeline<GPUComputePipeline>
  /** The two of them the suns' penumbra takes, held for the device. */
  penumbraStages: readonly PreparedPipeline<GPUComputePipeline>[]
}

const pipelines = oncePerDevice(() => new Map<DenoiseKind, Pipes>())
const markPipelines = oncePerDevice(() => ({}) as { made?: MarkPipes })

const sourceEntry = (binding: number, kind: DenoiseKind) =>
  computeTextureEntry(
    binding,
    kind.endsWith('uint') ? 'uint' : 'unfilterable-float',
    sunsArray(kind) ? '2d-array' : '2d',
  )

function markPipesOf(device: GPUDevice): MarkPipes {
  const held = markPipelines(device)
  if (held.made) return held.made
  const layout = device.createBindGroupLayout({
    label: `${PAGED_SHADOW_DENOISE_TILES_PASS}.mark`,
    entries: [
      computeUniformEntry(TILE_BINDING.params, { hasDynamicOffset: true }),
      computeStorageEntry(TILE_BINDING.stats, false),
      computeStorageEntry(TILE_BINDING.flags, true),
      computeStorageEntry(TILE_BINDING.list, true),
      computeStorageEntry(TILE_BINDING.args, true),
      computeStorageEntry(TILE_BINDING.counter, true),
    ],
  })
  const module = device.createShaderModule({
    label: `${PAGED_SHADOW_DENOISE_TILES_PASS}.mark`,
    code: pagedShadowDenoiseMarkWgsl(),
  })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const make = (entryPoint: string) =>
    preparedComputeStage(
      device,
      pipelineLayout,
      module,
      entryPoint,
      undefined,
      `${PAGED_SHADOW_DENOISE_TILES_PASS}.${entryPoint}`,
    )
  const penumbra = make('pagedShadowPenumbraMark'),
    args = make('pagedShadowDenoiseArgs')
  held.made = {
    layout,
    mark: make('pagedShadowDenoiseMark'),
    penumbra,
    args,
    penumbraStages: [penumbra, args],
  }
  return held.made
}

/** The layout of a `kind`'s denoise pass: its parameters, the depth and normals, the shadow it
 *  reads and the one it started from, the result it writes, and its tiles' flags and list. */
function denoiseLayout(device: GPUDevice, kind: DenoiseKind) {
  const dimension = sunsArray(kind) ? '2d-array' : '2d'
  return device.createBindGroupLayout({
    label: `${PAGED_SHADOW_DENOISE_PASS}.${kind}`,
    entries: [
      computeUniformEntry(DENOISE_BINDING.params, { hasDynamicOffset: true }),
      computeTextureEntry(DENOISE_BINDING.depth, 'depth'),
      computeTextureEntry(DENOISE_BINDING.normals, 'unfilterable-float'),
      sourceEntry(DENOISE_BINDING.source, kind),
      sourceEntry(DENOISE_BINDING.orig, kind),
      computeStorageTextureEntry(
        DENOISE_BINDING.result,
        DENOISE_FORMAT[kind],
        'write-only',
        dimension,
      ),
      computeStorageEntry(DENOISE_BINDING.flags, false),
      computeStorageEntry(DENOISE_BINDING.list, false),
    ],
  })
}

/** The tile pass's reduction of a `kind`'s mask to the stats of its tiles. */
function statsPipe(device: GPUDevice, kind: DenoiseKind) {
  const label = `${PAGED_SHADOW_DENOISE_TILES_PASS}.${kind}`
  const layout = device.createBindGroupLayout({
    label,
    entries: [
      computeUniformEntry(TILE_BINDING.params, { hasDynamicOffset: true }),
      sourceEntry(TILE_BINDING.source, kind),
      computeStorageEntry(TILE_BINDING.stats, true),
    ],
  })
  const code = pagedShadowDenoiseTilesWgsl(kind)
  return {
    layout,
    pipeline: stageOver(device, [layout], code, 'pagedShadowDenoiseTiles', label),
  }
}

function pipesOf(device: GPUDevice, kind: DenoiseKind): Pipes {
  const byKind = pipelines(device)
  let made = byKind.get(kind)
  if (made) return made
  const layout = denoiseLayout(device, kind)
  const pipeline = stageOver(
    device,
    [layout],
    pagedShadowDenoiseWgsl(kind),
    'pagedShadowDenoise',
    `${PAGED_SHADOW_DENOISE_PASS}.${kind}`,
  )
  const stats = statsPipe(device, kind)
  const { mark, args } = markPipesOf(device)
  made = {
    layout,
    pipeline,
    stats,
    stages: [pipeline, stats.pipeline, mark, args],
  }
  byKind.set(kind, made)
  return made
}

/** The filter groups a kind keeps: its passes read and write at most this many arrangements of the
 *  mask and the scratch images (the first pass, the turns between the scratch images, the copy). */
const FILTER_GROUPS = 4

/** The groups of the passes over the mask `view` — the suns' layers, or one local light's —, made at
 *  its first run and dropped with it. */
function groupsOf(state: DenoiseState, view: GPUTextureView) {
  let groups = state.groups.get(view)
  if (!groups)
    state.groups.set(
      view,
      (groups = {
        tiles: createCachedGroup(),
        mark: createCachedGroup(),
        filter: createCachedGroup(FILTER_GROUPS),
      }),
    )
  return groups
}

const words = new Float32Array(DENOISE_PARAM_WORDS)

/** The state `held` keeps, made at the first filter it runs. */
function stateOf(device: GPUDevice, held: DenoiseHolder) {
  let state = held.denoise
  if (!state) {
    const stride = ringStride(device.limits)
    state = {
      ring: uniformBuffer(device, `${PAGED_SHADOW_DENOISE_PASS}.params`, stride * RING_SLOTS),
      stride,
      slot: 0,
      scratch: new Map(),
      groups: new WeakMap(),
    }
    held.denoise = state
  }
  return state
}

/** A new frame: the ring's slots of the denoise `held` keeps are free again. */
export function beginDenoiseFrame(held: DenoiseHolder) {
  if (held.denoise) held.denoise.slot = 0
}

/** The tile buffers for at least `tiles` tiles. One set serves every filter of a frame: their dispatches run in order, each list used before the next is written. */
function tilesOf(device: GPUDevice, state: DenoiseState, tiles: number) {
  const held = state.tiles
  if (held && held.capacity >= tiles) return held
  if (held?.capacity) retireTiles(device, held)
  const make = (label: string, size: number, usage = GPUBufferUsage.STORAGE) =>
    device.createBuffer({ label: `${PAGED_SHADOW_DENOISE_TILES_PASS}.${label}`, size, usage })
  const capacity = tileCapacity(tiles, held?.capacity ?? 0)
  const made: TileBuffers = {
    capacity,
    stats: make('stats', TILE_LIST_BYTES.stats(capacity)),
    flags: make('flags', TILE_LIST_BYTES.flags(capacity)),
    list: make('list', TILE_LIST_BYTES.list(capacity)),
    args:
      held?.args ?? make('args', TILE_ARGS_BYTES, GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT),
    counter: held?.counter ?? make('counter', TILE_COUNTER_BYTES),
  }
  state.tiles = made
  return made
}

function scratchOf(
  device: GPUDevice,
  state: DenoiseState,
  kind: DenoiseKind,
  width: number,
  height: number,
  layers: number,
) {
  const held = state.scratch.get(kind)
  if (held && scratchFits(held, width, height, layers)) return held
  if (held) for (const texture of held.textures) retire(device, texture)
  const one = (name: 'a' | 'b') =>
    device.createTexture(scratchDescriptor(kind, width, height, layers, name))
  const textures: [GPUTexture, GPUTexture] = [one('a'), one('b')]
  const view = (texture: GPUTexture) =>
    sunsArray(kind) ? arrayView(texture) : texture.createView()
  const made: Scratch = {
    textures,
    views: [view(textures[0]), view(textures[1])],
    width,
    height,
    layers,
  }
  state.scratch.set(kind, made)
  return made
}

/** The mask a filter runs on: its view, the size of its texture, the layers of a suns' array. */
export interface DenoiseTarget {
  kind: DenoiseKind
  view: GPUTextureView
  width: number
  height: number
  layers: number
}

/** The compiles of the kernels of `kinds` (`Pipes.stages`), started ahead of the frames that run
 *  them (`prepare`): each kernel once, the marking and the arguments every kind shares among them;
 *  none for a kernel compiled already, none where every one is (`compilesOf`). */
export const prepareDenoise = (device: GPUDevice, kinds: readonly DenoiseKind[]) =>
  compilesOf([...new Set(kinds.flatMap((kind) => pipesOf(device, kind).stages))])

/** The kernels that list the tiles the suns' penumbra reaches (`encodePenumbraTiles`), asked with the suns' disks' pass. */
export const penumbraStages = (device: GPUDevice) => markPipesOf(device).penumbraStages

/** The kernels a filter of `kind` runs, those `denoiseReady` waits for (`Pipes.stages`). */
export const denoiseStages = (device: GPUDevice, kind: DenoiseKind) => pipesOf(device, kind).stages

/** Whether the kernels of `kind` are compiled, swapped in while they are not (`listSwapped`, over the list the device holds): the
 *  masks stay as written meanwhile, no frame held, and their landing tells `gate`. */
const denoiseReady = (device: GPUDevice, gate: LandingGate, kind: DenoiseKind) =>
  listSwapped(device, pipesOf(device, kind).stages, gate)

/** Opens the compute pass a part of the denoise is encoded in (the part's descriptor), and ends it if the opener ends them. */
type OpenPass = (descriptor: GPUComputePassDescriptor) => GPUComputePassEncoder

/** A buffer's whole range at `binding`. */
const bufferOf = (binding: number, buffer: GPUBuffer) => ({ binding, resource: { buffer } })

/** The words of the tiles of a view of `width` × `height` the suns' projection writes for their penumbra (`SUN_TILE_WGSL`,
 *  `../projection/projectionEntryWgsl.ts`), of what `held` keeps: the stats its tile list is marked from, in the place of a pass
 *  that read the whole mask back. Asked before the projection, whose penumbra's tiles are the next `held` lists. */
export const sunTilesFor = (
  device: GPUDevice,
  held: DenoiseHolder,
  width: number,
  height: number,
) => tilesOf(device, stateOf(device, held), tilesAcross(width) * tilesAcross(height)).stats

/** The tile pass of `target`'s denoise on `pass`, its parameters' slot at `offset`: each tile's
 *  statistics over the mask, the tiles marked and listed, the filter's indirect arguments (`encodeMarks`). */
function encodeTilePass(
  device: GPUDevice,
  pass: GPUComputePassEncoder,
  groups: DenoiseGroups,
  target: DenoiseTarget,
  tiles: TileBuffers,
  params: GPUBindGroupEntry,
  offset: number,
  across: readonly [number, number],
) {
  const { stats } = pipesOf(device, target.kind)
  pass.setPipeline(stats.pipeline.get()!)
  const statsEntries = [
    params,
    { binding: TILE_BINDING.source, resource: target.view },
    bufferOf(TILE_BINDING.stats, tiles.stats),
  ]
  const label = `${PAGED_SHADOW_DENOISE_TILES_PASS}.${target.kind}`
  pass.setBindGroup(0, groups.tiles.over(device, stats.layout, statsEntries, label), [offset])
  pass.dispatchWorkgroups(across[0], across[1])
  encodeMarks(device, pass, groups, markPipesOf(device).mark, tiles, params, offset, across)
}

/** The tiles marked by `marking` from their stats and listed, and the indirect arguments over the list, on `pass`. */
function encodeMarks(
  device: GPUDevice,
  pass: GPUComputePassEncoder,
  groups: DenoiseGroups,
  marking: PreparedPipeline<GPUComputePipeline>,
  tiles: TileBuffers,
  params: GPUBindGroupEntry,
  offset: number,
  [tilesX, tilesY]: readonly [number, number],
) {
  const marks = markPipesOf(device)
  const markEntries = [
    params,
    bufferOf(TILE_BINDING.stats, tiles.stats),
    bufferOf(TILE_BINDING.flags, tiles.flags),
    bufferOf(TILE_BINDING.list, tiles.list),
    bufferOf(TILE_BINDING.args, tiles.args),
    bufferOf(TILE_BINDING.counter, tiles.counter),
  ]
  const mark = groups.mark.over(
    device,
    marks.layout,
    markEntries,
    `${PAGED_SHADOW_DENOISE_TILES_PASS}.mark`,
  )
  pass.setPipeline(marking.get()!)
  pass.setBindGroup(0, mark, [offset])
  pass.dispatchWorkgroups(ceilDiv(tilesX, DENOISE_GROUP), ceilDiv(tilesY, DENOISE_GROUP))
  pass.setPipeline(marks.args.get()!)
  pass.dispatchWorkgroups(1)
}

/** The parameters' entry of the passes of `state`: a slot of its ring, at each pass's own offset. */
const paramsOf = (state: DenoiseState) => ({
  binding: 0,
  resource: { buffer: state.ring, size: DENOISE_PARAM_WORDS * 4 },
})

/**
 * The tiles the penumbra of the suns reaches, listed from the words their projection onto `mask` wrote (`sunTilesFor`), over the
 * whole of `view`, along the suns' directions (`lights`, the frame's), with what `held` keeps: the list, each tile's flag (the size of its penumbra, a byte a sun) and the indirect arguments over it, which
 * the suns' disks' pass reads next. None, and nothing encoded, where the
 * ring is full; its kernels (`penumbraStages`) compiled, as the caller asked them.
 */
export function encodePenumbraTiles(
  device: GPUDevice,
  held: DenoiseHolder,
  steps: ComputeRun,
  view: DenoiseView,
  mask: GPUTextureView,
  lights: readonly { readonly direction: ArrayLike<number> }[],
) {
  const state = stateOf(device, held)
  if (state.slot >= RING_SLOTS) return undefined
  const across = [tilesAcross(view.width), tilesAcross(view.height)] as const
  const tiles = tilesOf(device, state, across[0] * across[1])
  // One group a tile for every sun: the dispatch is one layer deep.
  const slot = writeSlots(device, state, view, [0, 0, view.width, view.height], 1, 1, 1, lights)
  encodeMarks(
    device,
    steps.pass(TILES_STEP),
    groupsOf(state, mask),
    markPipesOf(device).penumbra,
    tiles,
    paramsOf(state),
    slot * state.stride,
    across,
  )
  return tiles
}

/** The parameters of `count` passes written into the ring's next slots, the slots taken: returns the first. */
function writeSlots(
  device: GPUDevice,
  state: DenoiseState,
  view: DenoiseView,
  rect: readonly [number, number, number, number],
  iterations: number,
  count: number,
  layers: number,
  lights?: readonly { readonly direction: ArrayLike<number> }[],
) {
  const first = state.slot
  for (let k = 0; k < count; k++) {
    writeDenoiseParams(words, view, rect, iterations, k, layers, lights)
    device.queue.writeBuffer(state.ring, (first + k) * state.stride, words)
  }
  state.slot += count
  return first
}

/**
 * Encodes the denoise of `iterations` passes over `rect` of `target`, reading `view`'s depth and normals, with what `held`
 * keeps: the tile pass (the tiles with a penumbra within the filter's reach, listed) in a pass of its own, then the filter
 * passes, dispatched indirectly over the listed tiles, and the copy of those tiles into the mask. Nothing is encoded where the ring holds too few slots or the
 * kernels are compiling; whether it was.
 */
function dispatchPasses(
  device: GPUDevice,
  held: DenoiseHolder,
  open: OpenPass,
  target: DenoiseTarget,
  view: DenoiseView,
  rect: readonly [number, number, number, number],
  iterations: number,
) {
  const count = denoisePasses(iterations)
  const state = stateOf(device, held)
  if (!count || state.slot + count > RING_SLOTS) return false
  if (!denoiseReady(device, view.gate, target.kind)) return false
  const { layout, pipeline } = pipesOf(device, target.kind)
  const tilesX = tilesAcross(rect[2] - rect[0]),
    tilesY = tilesAcross(rect[3] - rect[1])
  const tiles = tilesOf(device, state, tilesX * tilesY)
  const scratch = scratchOf(device, state, target.kind, target.width, target.height, target.layers)
  const layers = sunsArray(target.kind) ? target.layers : 1
  const label = `${PAGED_SHADOW_DENOISE_PASS}.${target.kind}`
  const params = paramsOf(state)
  const groups = groupsOf(state, target.view)
  const group = (from: GPUTextureView, orig: GPUTextureView, into: GPUTextureView) =>
    groups.filter.over(
      device,
      layout,
      [
        params,
        { binding: DENOISE_BINDING.depth, resource: view.depth },
        { binding: DENOISE_BINDING.normals, resource: view.normals },
        { binding: DENOISE_BINDING.source, resource: from },
        { binding: DENOISE_BINDING.orig, resource: orig },
        { binding: DENOISE_BINDING.result, resource: into },
        bufferOf(DENOISE_BINDING.flags, tiles.flags),
        bufferOf(DENOISE_BINDING.list, tiles.list),
      ],
      label,
    )
  // The slots: pass k of the filter reads its own, the tile pass the first one's (it reads the rect, the layers and the reach).
  const first = writeSlots(device, state, view, rect, iterations, count, layers)
  const offset = (k: number) => (first + k) * state.stride

  encodeTilePass(device, open(TILES_STEP), groups, target, tiles, params, offset(0), [
    tilesX,
    tilesY,
  ])

  const filterPass = open(STEP)
  filterPass.setPipeline(pipeline.get()!)
  encodeFilters(filterPass, count, iterations, target, scratch, tiles.args, group, offset)
  return true
}

/** The `count` filter passes in `filterPass`, each dispatched over the listed tiles (`args`) with
 *  its group (`group`) at its own slot (`offset`), alternating between the two views of `scratch`
 *  and the mask (`target.view`). */
function encodeFilters(
  filterPass: GPUComputePassEncoder,
  count: number,
  iterations: number,
  target: DenoiseTarget,
  scratch: Scratch,
  args: GPUBuffer,
  group: (from: GPUTextureView, orig: GPUTextureView, into: GPUTextureView) => GPUBindGroup,
  offset: (k: number) => number,
) {
  for (let k = 0; k < count; k++) {
    const last = k === iterations
    // The first pass reads the mask; the others the scratch the pass before wrote (the copy: the last one, whose
    // neighbours it reads from itself, the mask being the pass's target).
    const from = k === 0 ? target.view : scratch.views[(k - 1) & 1]
    const orig = last ? from : target.view
    const into = last ? target.view : scratch.views[k & 1]
    filterPass.setBindGroup(0, group(from, orig, into), [offset(k)])
    filterPass.dispatchWorkgroupsIndirect(args, 0)
  }
}

/** The suns' mask (the first `sunCount` layers of `sunsView`: `iterations.suns` passes) and, where there are any, the local
 *  lights' packed mask of `localFormat` (`iterations.locals` passes), filtered in the frame's compute run with what `held` keeps; a
 *  kind with 0 passes is left as written. */
export function denoiseProjected(
  device: GPUDevice,
  held: DenoiseHolder,
  steps: ComputeRun,
  view: DenoiseView,
  iterations: { suns: number; locals: number },
  masks: {
    suns: GPUTexture
    sunsView: GPUTextureView
    sunCount: number
    locals?: GPUTexture
    localsView?: GPUTextureView
    localFormat: 'r32uint' | 'rg32uint' | 'rgba32uint'
  },
) {
  // No pass for a kind: nothing is opened, nothing is encoded, its masks are as the projection wrote them.
  const rect = [0, 0, view.width, view.height] as const
  const pass: OpenPass = (descriptor) => steps.pass(descriptor)
  if (masks.sunCount > 0 && denoisePasses(iterations.suns))
    dispatchPasses(
      device,
      held,
      pass,
      {
        kind: 'sun',
        view: masks.sunsView,
        width: masks.suns.width,
        height: masks.suns.height,
        layers: masks.sunCount,
      },
      view,
      rect,
      iterations.suns,
    )
  if (masks.locals && masks.localsView && denoisePasses(iterations.locals))
    dispatchPasses(
      device,
      held,
      pass,
      {
        kind: masks.localFormat,
        view: masks.localsView,
        width: masks.locals.width,
        height: masks.locals.height,
        layers: 1,
      },
      view,
      rect,
      iterations.locals,
    )
}

/** The per-light layer `layer` of a texture of `width` × `height`, filtered over `rect` (the pixels its light reached) with
 *  what `held` keeps. */
export function denoiseLayer(
  device: GPUDevice,
  held: DenoiseHolder,
  encoder: GPUCommandEncoder,
  view: DenoiseView,
  iterations: number,
  layer: GPUTextureView,
  size: readonly [number, number],
  rect: readonly [number, number, number, number],
) {
  if (rect[2] <= rect[0] || rect[3] <= rect[1]) return
  if (!denoiseReady(device, view.gate, 'light')) return
  const opened: GPUComputePassEncoder[] = []
  const open: OpenPass = (descriptor) => {
    // One pass is open on an encoder at a time: the tile pass ends before the filter's begins.
    for (const earlier of opened.splice(0)) earlier.end()
    const pass = encoder.beginComputePass(descriptor)
    opened.push(pass)
    return pass
  }
  dispatchPasses(
    device,
    held,
    open,
    { kind: 'light', view: layer, width: size[0], height: size[1], layers: 1 },
    view,
    rect,
    iterations,
  )
  for (const pass of opened) pass.end()
}
