/**
 * Host side of the shadow mask denoise (`denoiseWgsl.ts`, `shadowDenoise`): which passes it runs
 * (`denoisePasses`), the bindings and pipelines of its kernels, the uniform ring its passes read at a dynamic
 * offset each (a frame's passes are all encoded before the queue runs them, so each has a slot of its own),
 * the tile list buffers and the scratch textures it alternates with the masks — kept by the shadow set whose masks it
 * filters and freed with it (`DenoiseHolder`, `releaseVsmDenoise`). A tile pass (`denoiseTilesWgsl.ts`)
 * lists the 8 x 8 tiles with a penumbra within the reach of the filter, and the filter passes dispatch
 * indirectly over those alone: mask → scratch A → scratch B → ..., then a last pass copies the listed tiles back
 * into the mask. Every other pixel is never written, so it stays the mask the projection wrote, and a filter
 * pass reads such a neighbour from the mask itself (`dnOrig`).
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
import { madeBytesOf, textureBytesOf } from '../../../../gpu/core/textureBytes.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { arrayView } from '../../../../gpu/core/textureViews.ts'
import {
  VSM_DENOISE_PASS,
  VSM_DENOISE_TILES_PASS,
} from '../../../../diagnostic/time/stage/passLabels.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { chainReady, preparedComputePipeline } from '../../../deferred/fullscreen.ts'
import type { PreparedPipeline } from '../../../deferred/fullscreen.ts'
import {
  DENOISE_BINDING,
  DENOISE_FORMAT,
  DENOISE_GROUP,
  DENOISE_PARAM_WORDS,
  PENUMBRA_SUNS,
  sunsArray,
  TILE_BINDING,
  vsmDenoiseWgsl,
  type DenoiseKind,
} from './denoiseWgsl.ts'
import {
  denoiseTileReach,
  TILE_STAT_WORDS,
  vsmDenoiseMarkWgsl,
  vsmDenoiseTilesWgsl,
} from './denoiseTilesWgsl.ts'
import { PN_REACH, vsmPenumbraWgsl } from './penumbraWgsl.ts'

const STEP: GPUComputePassDescriptor = { label: VSM_DENOISE_PASS }
const TILES_STEP: GPUComputePassDescriptor = { label: VSM_DENOISE_TILES_PASS }
/** The passes a frame may encode: a slot of the uniform ring each; past them a mask is left as it is. */
const RING_SLOTS = 1024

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
}

/** @internal The filter dispatches a frame's denoise runs for `iterations` filter passes: those, and the last copy of the listed tiles into the mask (0 for 0). */
export const denoisePasses = (iterations: number) => (iterations <= 0 ? 0 : iterations + 1)

/** The suns' penumbra of a frame (`penumbraWgsl.ts`): for each of the first `PENUMBRA_SUNS` suns, four words — the direction
 *  toward it (world) and the tangent of its angular radius, 0 for a sun of no disk —, and the first layer of their occluders'
 *  distances in the suns' array (the frame's count of suns, `VsmMaskNeeds.occluders`). */
export interface DenoisePenumbra {
  suns: Float32Array
  occluders: number
}

/** The words of the penumbra's suns (`DenoisePenumbra.suns`). */
export const PENUMBRA_SUN_WORDS = 4 * PENUMBRA_SUNS

/** @internal The words of one slot of the uniform: `DenoiseParams` (`denoiseWgsl.ts`), for the pass `pass` of `iterations` over `rect` (the pass `iterations` is the last copy), `layers` the layers of a suns' array; with `penumbra`, the suns' penumbra's (`penumbraWgsl.ts`): its reach in pixels and its marks' in tiles, its suns and their occluders' layer. */
export function writeDenoiseParams(
  into: Float32Array,
  view: DenoiseView,
  rect: readonly [number, number, number, number],
  iterations: number,
  pass: number,
  layers = 1,
  penumbra?: DenoisePenumbra,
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
  const copy = pass === iterations
  into[24] = copy ? 0 : penumbra ? PN_REACH : 2 ** pass
  into[25] = copy ? 1 : 0
  // Past the first pass the source is a scratch, which holds the listed tiles alone.
  into[26] = pass > 0 && !copy ? 1 : 0
  into[27] = penumbra ? ceilDiv(PN_REACH, DENOISE_GROUP) : denoiseTileReach(iterations)
  new Int32Array(into.buffer, into.byteOffset + 112, 4).set([
    layers,
    penumbra?.occluders ?? 0,
    0,
    0,
  ])
  if (penumbra) into.set(penumbra.suns.subarray(0, PENUMBRA_SUN_WORDS), 32)
  else into.fill(0, 32, 32 + PENUMBRA_SUN_WORDS)
}

interface Pipes {
  layout: GPUBindGroupLayout
  pipeline: PreparedPipeline<GPUComputePipeline>
  /** The tile pass's reduction of this kind's mask to the stats of its tiles. */
  statsLayout: GPUBindGroupLayout
  stats: PreparedPipeline<GPUComputePipeline>
}

/** What the kinds share of the tile pass: the marking and the arguments. */
interface MarkPipes {
  layout: GPUBindGroupLayout
  mark: PreparedPipeline<GPUComputePipeline>
  args: PreparedPipeline<GPUComputePipeline>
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
    label: `${VSM_DENOISE_TILES_PASS}.mark`,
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
    label: `${VSM_DENOISE_TILES_PASS}.mark`,
    code: vsmDenoiseMarkWgsl(),
  })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const make = (entryPoint: string) =>
    preparedComputePipeline(device, {
      label: `${VSM_DENOISE_TILES_PASS}.${entryPoint}`,
      layout: pipelineLayout,
      compute: { module, entryPoint },
    })
  held.made = { layout, mark: make('vsmDenoiseMark'), args: make('vsmDenoiseArgs') }
  return held.made
}

/** The layout of a `kind`'s denoise pass: its parameters, the depth and normals, the shadow it
 *  reads and the one it started from, the result it writes, and its tiles' flags and list. */
function denoiseLayout(device: GPUDevice, kind: DenoiseKind) {
  const dimension = sunsArray(kind) ? '2d-array' : '2d'
  return device.createBindGroupLayout({
    label: `${VSM_DENOISE_PASS}.${kind}`,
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

function pipesOf(device: GPUDevice, kind: DenoiseKind): Pipes {
  const byKind = pipelines(device)
  let made = byKind.get(kind)
  if (made) return made
  const layout = denoiseLayout(device, kind)
  const statsLayout = device.createBindGroupLayout({
    label: `${VSM_DENOISE_TILES_PASS}.${kind}`,
    entries: [
      computeUniformEntry(TILE_BINDING.params, { hasDynamicOffset: true }),
      sourceEntry(TILE_BINDING.source, kind),
      computeStorageEntry(TILE_BINDING.stats, true),
    ],
  })
  made = {
    layout,
    statsLayout,
    pipeline: preparedComputePipeline(device, {
      label: `${VSM_DENOISE_PASS}.${kind}`,
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      compute: {
        module: device.createShaderModule({
          label: `${VSM_DENOISE_PASS}.${kind}`,
          code: kind === 'penumbra' ? vsmPenumbraWgsl() : vsmDenoiseWgsl(kind),
        }),
        entryPoint: 'vsmDenoise',
      },
    }),
    stats: preparedComputePipeline(device, {
      label: `${VSM_DENOISE_TILES_PASS}.${kind}`,
      layout: device.createPipelineLayout({ bindGroupLayouts: [statsLayout] }),
      compute: {
        module: device.createShaderModule({
          label: `${VSM_DENOISE_TILES_PASS}.${kind}`,
          // The penumbra's tiles are those of the suns' shares.
          code: vsmDenoiseTilesWgsl(kind === 'penumbra' ? 'sun' : kind),
        }),
        entryPoint: 'vsmDenoiseTiles',
      },
    }),
  }
  byKind.set(kind, made)
  return made
}

/** The two textures a kind's passes alternate between, with the mask. */
interface Scratch {
  textures: [GPUTexture, GPUTexture]
  views: [GPUTextureView, GPUTextureView]
  width: number
  height: number
  layers: number
}

/** The tile list's buffers, for `capacity` tiles: the stats (two words a tile), the flags, the list (its count, then the tiles), the indirect arguments and the counter (always 0 between uses). */
interface TileBuffers {
  capacity: number
  stats: GPUBuffer
  flags: GPUBuffer
  list: GPUBuffer
  args: GPUBuffer
  counter: GPUBuffer
}

/** What the denoise keeps for the shadow set it filters the masks of (`DenoiseHolder`): the uniform ring and the next slot, the
 *  scratch of each kind, the tile buffers. */
export interface DenoiseState {
  ring: GPUBuffer
  stride: number
  slot: number
  scratch: Map<DenoiseKind, Scratch>
  tiles?: TileBuffers
  groups: WeakMap<GPUTextureView, DenoiseGroups>
}

/** The groups of one mask's passes, each made again only where what it names moved
 *  (`createCachedGroup`): the tile statistics', the marks', and the filter passes', which take turns
 *  between the mask and the two scratch images — never one a frame. */
type DenoiseGroups = Record<'tiles' | 'mark' | 'filter', ReturnType<typeof createCachedGroup>>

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

/** What holds the denoise's state: the shadow set (`EngineVsm.denoise`), which gives it back with
 *  itself (`releaseVsmDenoise` in `destroyEngineVsm`), as every pass's state of the set goes. */
export interface DenoiseHolder {
  denoise?: DenoiseState
}

const words = new Float32Array(DENOISE_PARAM_WORDS)

/** The uniform ring's stride on a device of `limits`: a pass's words, at the alignment of a dynamic offset. */
const ringStride = (limits: GPUSupportedLimits) => {
  const align = limits.minUniformBufferOffsetAlignment
  return ceilDiv(DENOISE_PARAM_WORDS * 4, align) * align
}

/** The state `held` keeps, made at the first filter it runs. */
function stateOf(device: GPUDevice, held: DenoiseHolder) {
  let state = held.denoise
  if (!state) {
    const stride = ringStride(device.limits)
    state = {
      ring: device.createBuffer({
        label: `${VSM_DENOISE_PASS}.params`,
        size: stride * RING_SLOTS,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      }),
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

/** The tile buffers a larger list makes again: the arguments and the counter are kept, the counter
 *  0 between uses. */
const listsOf = (held: TileBuffers) => [held.stats, held.flags, held.list]

const retireTiles = (device: GPUDevice, held: TileBuffers) => {
  for (const buffer of listsOf(held)) retire(device, buffer)
}

/** The bytes of each list a capacity of `capacity` tiles takes (`tilesOf`): two words of stats a
 *  tile, a flag a tile, the list's count then its tiles. */
const TILE_LIST_BYTES = {
  stats: (capacity: number) => capacity * TILE_STAT_WORDS * 4,
  flags: (capacity: number) => capacity * 4,
  list: (capacity: number) => (capacity + 1) * 4,
}
/** The bytes of the three lists for `capacity` tiles. */
const tileListBytes = (capacity: number) =>
  TILE_LIST_BYTES.stats(capacity) + TILE_LIST_BYTES.flags(capacity) + TILE_LIST_BYTES.list(capacity)
/** The capacity lists for `tiles` tiles are made at, past one of `held` tiles: never under 1024. */
const tileCapacity = (tiles: number, held: number) => Math.max(tiles, held, 1024)
/** The bytes of the indirect arguments and of the counter (`tilesOf`), kept while the lists are made again. */
const TILE_ARGS_BYTES = 16,
  TILE_COUNTER_BYTES = 4
/** The 8 × 8 tiles of a span of `pixels`. */
const tilesAcross = (pixels: number) => ceilDiv(pixels, DENOISE_GROUP)

/** The descriptor of one of the two images (`name`) a `kind`'s passes alternate between over a mask
 *  of `width` × `height`, `layers` of a suns' array. */
const scratchDescriptor = (
  kind: DenoiseKind,
  width: number,
  height: number,
  layers: number,
  name: 'a' | 'b',
) => ({
  label: `${VSM_DENOISE_PASS}.scratch.${kind}.${name}`,
  size: [width, height, sunsArray(kind) ? layers : 1],
  format: DENOISE_FORMAT[kind],
  usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
})
/** The bytes of a kind's two images over a mask of `width` × `height`, `layers` of a suns' array. */
const scratchBytes = (kind: DenoiseKind, width: number, height: number, layers: number) =>
  2 * textureBytesOf(scratchDescriptor(kind, width, height, layers, 'a'))!

/** Every kind a denoise keeps images of: what its walks take, no map's iterator made. */
const KINDS = Object.keys(DENOISE_FORMAT) as DenoiseKind[]

/** The members of a denoise state, listed in place at each walk (`membersOf`). */
const members = frameRecord<(GPUBuffer | GPUTexture)[]>([])

/** What the denoise `state` holds, listed in `members`: its ring, its tile buffers — the lists while
 *  it holds any (`releaseDenoise` lets them go) — and every kind's two images. The one list its
 *  bytes are counted from (`denoiseHeldBytes`) and its set's retirement destroys
 *  (`releaseVsmDenoise`). */
function membersOf(state: DenoiseState) {
  members.length = 0
  members.push(state.ring)
  const { tiles } = state
  if (tiles) {
    // The lists (`listsOf`), named one by one: no list made a walk.
    if (tiles.capacity) members.push(tiles.stats, tiles.flags, tiles.list)
    members.push(tiles.args, tiles.counter)
  }
  for (const kind of KINDS) {
    const scratch = state.scratch.get(kind)
    if (scratch) members.push(scratch.textures[0], scratch.textures[1])
  }
  return members
}

/** Bytes the denoise `held` keeps holds, each as the device ledger counted it (`membersOf`). */
export const denoiseHeldBytes = (held: DenoiseHolder) =>
  held.denoise ? madeBytesOf(membersOf(held.denoise)) : 0

/** The masks a frame's denoise filters, as the budget funds them before the frame (`vsmAskedBytes`): the suns' (`sun`, or
 *  `penumbra` where their disk spreads one) over `sunLayers` layers, and the local lights' (their packed format, or `light`
 *  on the per-light path); none for a kind the frame leaves as written. */
export interface DenoiseKinds {
  suns: 'sun' | 'penumbra' | undefined
  sunLayers: number
  locals: Exclude<DenoiseKind, 'sun' | 'penumbra'> | undefined
}

/** Bytes the tile buffers `held` ask beyond what they hold for lists of `tiles` tiles (`tilesOf`): the arguments and the
 *  counter where none are held, the lists made — none held, or let go (`releaseDenoise`) — or grown. */
function tileGrowth(held: TileBuffers | undefined, tiles: number) {
  const capacity = held?.capacity ?? 0
  const kept = held ? 0 : TILE_ARGS_BYTES + TILE_COUNTER_BYTES
  if (capacity >= tiles) return kept
  return (
    kept + tileListBytes(tileCapacity(tiles, capacity)) - (capacity ? tileListBytes(capacity) : 0)
  )
}

/** Whether the images `held` serve a mask of `width` × `height`, `layers` of a suns' array: else they are made again
 *  (`scratchOf`). */
const scratchFits = (held: Scratch, width: number, height: number, layers: number) =>
  held.width === width && held.height === height && held.layers === layers

/** Bytes the two images of `kind` ask beyond those `state` holds to filter a mask of `width` × `height`, `layers` of a
 *  suns' array (`scratchOf`): all of them where it holds none, the difference where it holds them at another size or
 *  over other layers (the suns going from one to three). */
function scratchGrowth(
  state: DenoiseState | undefined,
  kind: DenoiseKind,
  width: number,
  height: number,
  layers: number,
) {
  const held = state?.scratch.get(kind)
  if (!held) return scratchBytes(kind, width, height, layers)
  if (scratchFits(held, width, height, layers)) return 0
  return (
    scratchBytes(kind, width, height, layers) -
    scratchBytes(kind, held.width, held.height, held.layers)
  )
}

/**
 * Bytes the denoise `held` keeps asks beyond what it holds to filter the masks `kinds` names, of `width` × `height` — the
 * size every view's masks share (`sharedMaskSize`), so every view's rect lies within it —, each as its filters make it: its
 * uniform ring where it holds none yet (`stateOf`), its tile buffers (`tileGrowth`) for the tiles of that span, the most a
 * view's rect lists (`dispatchPasses`), and each kind's two images (`scratchGrowth`) — its first filter's included, made at
 * the first lit image, after a set is made again, or when the denoise is switched on. None where no kind is filtered.
 */
export function denoiseGrowth(
  held: DenoiseHolder | undefined,
  limits: GPUSupportedLimits,
  kinds: DenoiseKinds,
  width: number,
  height: number,
) {
  if (!kinds.suns && !kinds.locals) return 0
  const state = held?.denoise
  const tiles = tilesAcross(width) * tilesAcross(height)
  let bytes = (state ? 0 : RING_SLOTS * ringStride(limits)) + tileGrowth(state?.tiles, tiles)
  if (kinds.suns) bytes += scratchGrowth(state, kinds.suns, width, height, kinds.sunLayers)
  if (kinds.locals) bytes += scratchGrowth(state, kinds.locals, width, height, 1)
  return bytes
}

/** Lets the scratch textures and the tile buffers of the denoise `held` keeps go, where the denoise is off: it holds nothing then
 *  but its ring, the tiles' arguments and counter. */
export function releaseDenoise(device: GPUDevice, held: DenoiseHolder) {
  const state = held.denoise
  if (!state) return
  if (state.tiles?.capacity) {
    retireTiles(device, state.tiles)
    // The counter is 0 and stays: a new set of buffers keeps it.
    state.tiles = { ...state.tiles, capacity: 0 }
  }
  if (!state.scratch.size) return
  for (const scratch of state.scratch.values())
    for (const texture of scratch.textures) retire(device, texture)
  state.scratch.clear()
}

/** Destroys every member the denoise `held` keeps (`membersOf`) — its ring, its tile buffers with their arguments and counter,
 *  its scratch images; those a release let go are retired already —, as the shadow set's retirement destroys its members once no
 *  frame can name them (`destroyEngineVsm`), which alone calls it. The set's next filter makes them anew. */
export function releaseVsmDenoise(held: DenoiseHolder) {
  const state = held.denoise
  if (!state) return
  held.denoise = undefined
  for (const member of membersOf(state)) member.destroy()
}

/** The tile buffers for at least `tiles` tiles. One set serves every filter of a frame: their dispatches run in order, each list used before the next is written. */
function tilesOf(device: GPUDevice, state: DenoiseState, tiles: number) {
  const held = state.tiles
  if (held && held.capacity >= tiles) return held
  if (held?.capacity) retireTiles(device, held)
  const make = (label: string, size: number, usage = GPUBufferUsage.STORAGE) =>
    device.createBuffer({ label: `${VSM_DENOISE_TILES_PASS}.${label}`, size, usage })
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

/** The compiles of the kernels of `kinds`, started ahead of the frames that run them (`prepare`). */
export const prepareDenoise = (device: GPUDevice, kinds: readonly DenoiseKind[]) => {
  const { mark, args } = markPipesOf(device)
  return [
    mark.prepare().then(() => undefined),
    args.prepare().then(() => undefined),
    ...kinds.flatMap((kind) => {
      const { pipeline, stats } = pipesOf(device, kind)
      return [pipeline.prepare().then(() => undefined), stats.prepare().then(() => undefined)]
    }),
  ]
}

/** Whether the kernels of `kind` (the filter and the tile pass) are compiled (the denoise waits for them; the masks stay as written meanwhile). */
const denoiseReady = (device: GPUDevice, kind: DenoiseKind) => {
  const { pipeline, stats } = pipesOf(device, kind)
  const { mark, args } = markPipesOf(device)
  return chainReady(pipeline, stats, mark, args)
}

/** Opens the compute pass a part of the denoise is encoded in (the part's descriptor), and ends it if the opener ends them. */
type OpenPass = (descriptor: GPUComputePassDescriptor) => GPUComputePassEncoder

/** A buffer's whole range at `binding`. */
const bufferOf = (binding: number, buffer: GPUBuffer) => ({ binding, resource: { buffer } })

/** The tile pass of `target`'s denoise on `pass`, its parameters' slot at `offset`: each tile's
 *  statistics over the mask, the tiles marked and listed, the filter's indirect arguments. */
function encodeTilePass(
  device: GPUDevice,
  pass: GPUComputePassEncoder,
  groups: DenoiseGroups,
  target: DenoiseTarget,
  tiles: TileBuffers,
  params: GPUBindGroupEntry,
  offset: number,
  [tilesX, tilesY]: readonly [number, number],
) {
  const { statsLayout, stats } = pipesOf(device, target.kind)
  const marks = markPipesOf(device)
  pass.setPipeline(stats.get()!)
  const statsEntries = [
    params,
    { binding: TILE_BINDING.source, resource: target.view },
    bufferOf(TILE_BINDING.stats, tiles.stats),
  ]
  const label = `${VSM_DENOISE_TILES_PASS}.${target.kind}`
  pass.setBindGroup(0, groups.tiles.over(device, statsLayout, statsEntries, label), [offset])
  pass.dispatchWorkgroups(tilesX, tilesY)
  const markEntries = [
    params,
    bufferOf(TILE_BINDING.stats, tiles.stats),
    bufferOf(TILE_BINDING.flags, tiles.flags),
    bufferOf(TILE_BINDING.list, tiles.list),
    bufferOf(TILE_BINDING.args, tiles.args),
    bufferOf(TILE_BINDING.counter, tiles.counter),
  ]
  const mark = groups.mark.over(device, marks.layout, markEntries, `${VSM_DENOISE_TILES_PASS}.mark`)
  pass.setPipeline(marks.mark.get()!)
  pass.setBindGroup(0, mark, [offset])
  pass.dispatchWorkgroups(ceilDiv(tilesX, DENOISE_GROUP), ceilDiv(tilesY, DENOISE_GROUP))
  pass.setPipeline(marks.args.get()!)
  pass.dispatchWorkgroups(1)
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
  penumbra: DenoisePenumbra | undefined,
) {
  const first = state.slot
  for (let k = 0; k < count; k++) {
    writeDenoiseParams(words, view, rect, iterations, k, layers, penumbra)
    device.queue.writeBuffer(state.ring, (first + k) * state.stride, words)
  }
  state.slot += count
  return first
}

/**
 * Encodes the denoise of `iterations` passes over `rect` of `target`, reading `view`'s depth and normals, with what `held`
 * keeps: the tile pass (the tiles with a penumbra within the filter's reach, listed) in a pass of its own, then the filter
 * passes, dispatched indirectly over the listed tiles, and the copy of those tiles into the mask; the suns' penumbra
 * (`penumbra`, `target.kind` `'penumbra'`) as one filter pass. Nothing is encoded where the ring holds too few slots or the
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
  penumbra?: DenoisePenumbra,
) {
  const count = denoisePasses(iterations)
  const state = stateOf(device, held)
  if (!count || state.slot + count > RING_SLOTS) return false
  if (!denoiseReady(device, target.kind)) return false
  const { layout, pipeline } = pipesOf(device, target.kind)
  const tilesX = tilesAcross(rect[2] - rect[0]),
    tilesY = tilesAcross(rect[3] - rect[1])
  const tiles = tilesOf(device, state, tilesX * tilesY)
  const scratch = scratchOf(device, state, target.kind, target.width, target.height, target.layers)
  const layers = sunsArray(target.kind) ? target.layers : 1
  const label = `${VSM_DENOISE_PASS}.${target.kind}`
  const params = { binding: 0, resource: { buffer: state.ring, size: DENOISE_PARAM_WORDS * 4 } }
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
  const first = writeSlots(device, state, view, rect, iterations, count, layers, penumbra)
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

/** The suns' mask (the first `sunCount` layers of `sunsView`: `iterations.suns` passes, or, with `penumbra`, the penumbra their
 *  disk spreads, `penumbraWgsl.ts`) and, where there are any, the local lights' packed mask of `localFormat`
 *  (`iterations.locals` passes), filtered in the frame's compute run with what `held` keeps; a kind with 0 passes is left as
 *  written. */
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
  penumbra?: DenoisePenumbra,
) {
  // No pass for a kind: nothing is opened, nothing is encoded, its masks are as the projection wrote them.
  const rect = [0, 0, view.width, view.height] as const
  const pass: OpenPass = (descriptor) => steps.pass(descriptor)
  // The suns' layers alone: their occluders' distances past them are no share.
  if (masks.sunCount > 0 && (penumbra || denoisePasses(iterations.suns)))
    dispatchPasses(
      device,
      held,
      pass,
      {
        kind: penumbra ? 'penumbra' : 'sun',
        view: masks.sunsView,
        width: masks.suns.width,
        height: masks.suns.height,
        layers: masks.sunCount,
      },
      view,
      rect,
      penumbra ? 1 : iterations.suns,
      penumbra,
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
  if (!denoiseReady(device, 'light')) return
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
