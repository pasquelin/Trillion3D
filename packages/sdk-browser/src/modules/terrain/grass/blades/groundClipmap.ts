import { frameRecord } from '../../../../frame/frameRecord.ts'
import { clamp, wrap } from '../../../../../../math/src/scalar/reals.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { viewState } from '../../../../frame/backend/state/viewState.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { componentRank } from '../../grid.ts'
import type { TerrainSamples } from '../../samples.ts'
import {
  GROUND_BLOCK_MAX,
  GROUND_CLIPMAP_BLOCK,
  GROUND_CLIPMAP_BLOCK_BYTES,
  GROUND_CLIPMAP_LEVELS,
  GROUND_CLIPMAP_SIDE,
  GROUND_HEIGHT_WEIGHT,
  GROUND_HOLE,
  GROUND_RANGE_SIDE,
  GROUND_WEIGHT,
} from './groundClipmapWgsl.ts'

/** The components a terrain holds, as its frames chose them (`TerrainState.held`, by rank): one is
 *  drawn where it is held at a level, as the CPU's grass reads it (`../grassReach.ts`). Its
 *  `revision`, where it carries one (`HeldComponents`), moves whenever which are drawn may have
 *  changed: while it stands they are not read again; a list of none is read at each ask. */
export type GroundHeld = ArrayLike<{ readonly level: number } | undefined> & {
  readonly revision?: number
}

/**
 * A TERRAIN'S GROUND AS THE GPU'S GRASS READS IT, for one view: the clipmap `groundClipmapWgsl.ts`
 * reads, centred on the eye, written from the terrain's own samples — its heights and their range
 * by block, the layer's weights and the height layer's, its holes and the components it does not
 * draw, no copy of them kept —, each level's texels sent once as they enter its
 * window: a step of the eye sends the rows and columns it brings in alone, a write of the terrain
 * the texels it changed alone (`followWrites`), a jump past a level's window the level whole
 * (about 2.8 MB for the five, sent at once, never waited for). An eye that stands still sends
 * nothing and makes nothing.
 */
export type GroundClipmap = {
  readonly device: GPUDevice
  readonly data: TerrainSamples
  /** The terrain's layer whose weight the clipmap holds: its key in its view with the terrain and
   *  `heightLayer`. */
  readonly layer: number
  /** The layer whose weight multiplies the blades' height (`GROUND_HEIGHT_WEIGHT`), `null` for
   *  none: the clipmap's key in its view with the terrain and `layer`. */
  readonly heightLayer: number | null
  /** The components the terrain holds (`GroundHeld`), as last asked; none, every one drawn. */
  held: GroundHeld | undefined
  /** Whether each component was drawn (1) as the texels hold it, and how many were not. */
  readonly drawn: Uint8Array
  undrawn: number
  /** One more each time a component began or stopped being drawn (`drawn`). */
  redrawn: number
  /** The list `drawn` was last read from, and its revision then (`GroundHeld.revision`). */
  heldRead: GroundHeld | undefined
  heldRevision: number | undefined
  /** The heights (r32float) and the ground words (rgba8unorm), `GROUND_CLIPMAP_LEVELS` layers; the
   *  blocks' ranges (rg32float, `GROUND_RANGE_SIDE`² a layer). */
  readonly heights: GPUTexture
  readonly words: GPUTexture
  readonly ranges: GPUTexture
  readonly heightsView: GPUTextureView
  readonly wordsView: GPUTextureView
  readonly rangesView: GPUTextureView
  /** The block the shader reads each level's origin and the quad from (`GroundClipmapBlock`). */
  readonly block: GPUBuffer
  /** Each level's origin, its window's least texel along x then z. */
  readonly origins: Int32Array
  /** Whether each level's texels stand for its window: none before the first eye, none after the
   *  layer changed. */
  readonly filled: Uint8Array
  /** The terrain's writes the texels hold (`TerrainSamples.revision`), and each component's. */
  revision: number
  readonly seen: Uint32Array
  /** The components a write changed since the last, listed by `followWrites` (its room, made once). */
  readonly changed: Uint32Array
  /** The block's words, written whole when an origin moved, and its origins' words in them. */
  readonly blockWords: ArrayBuffer
  readonly blockOrigins: Int32Array
}

const SIDE = GROUND_CLIPMAP_SIDE,
  HALF = SIDE / 2,
  BLOCK = GROUND_CLIPMAP_BLOCK,
  LAYER_TEXELS = SIDE * SIDE,
  /** Blocks a side a region of at most `SIDE` texels meets, one past each end. */
  BLOCKS = SIDE / BLOCK + 2,
  /** Weights a side the blocks of such a region span, with the row and column past the last. */
  SPAN = (BLOCKS - 1) * BLOCK + 1,
  /** Cells a side of a level's window cut at its blocks' edges (`followWrites`). */
  CELLS = SIDE / BLOCK + 1

/** The texels a write sends, made once for every clipmap: the queue copies them at the call; the
 *  weights their blocks span, each read once (`readBlocks`), the blocks' most weight and their
 *  least and most height — over a block's row first —, and the ranges sent, two floats a block. */
const heightsStaging = new Float32Array(LAYER_TEXELS),
  wordsStaging = new Uint8Array(4 * LAYER_TEXELS),
  weightsStaging = new Uint8Array(SPAN * SPAN),
  blockMaxima = new Uint8Array(BLOCKS * BLOCKS),
  blockLows = new Float32Array(BLOCKS * BLOCKS),
  blockHighs = new Float32Array(BLOCKS * BLOCKS),
  rowMaxima = new Uint8Array(BLOCKS),
  rowLows = new Float32Array(BLOCKS),
  rowHighs = new Float32Array(BLOCKS),
  rangesStaging = new Float32Array(2 * BLOCKS * BLOCKS)

/** The elements a prefix view is rounded up to (`prefix`). */
const PREFIX_STEP = 1024

/** The first `n` of `array` at least — its first `n` rounded up to a whole `PREFIX_STEP`, the whole
 *  array at most —, a view made at the first ask of that length and kept (`cache`): the queue copies
 *  every byte it is handed, and a view made at each send is one more an image while the eye moves.
 *  As many as rounded lengths sent, `array.length / PREFIX_STEP` at most, however the window's
 *  columns and rows come; the send reads its own `n` of them by its layout. */
function prefix<T extends Float32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>>(
  cache: Map<number, T>,
  array: T,
  n: number,
) {
  const length = Math.min(array.length, ceilDiv(n, PREFIX_STEP) * PREFIX_STEP)
  let view = cache.get(length)
  if (!view) cache.set(length, (view = array.subarray(0, length) as T))
  return view
}

/** @internal The lengths of the prefix views the sends keep (`prefix`), and of the staging lists
 *  they are views of: what a test reads. */
export const groundPrefixViews = () => ({
  lengths: [...heightsViews.keys(), ...wordsViews.keys(), ...rangesViews.keys()],
  wholes: [heightsStaging.length, wordsStaging.length, rangesStaging.length],
})
const heightsViews = new Map<number, Float32Array<ArrayBuffer>>(),
  wordsViews = new Map<number, Uint8Array<ArrayBuffer>>(),
  rangesViews = new Map<number, Float32Array<ArrayBuffer>>()

/** What a send names, written in place at each (`sendTexels`, `sendRanges`): no descriptor made
 *  while the eye moves. */
const target = frameRecord({
    texture: undefined as unknown as GPUTexture,
    origin: { x: 0, y: 0, z: 0 },
  }),
  layout = { offset: 0, bytesPerRow: 0, rowsPerImage: 0 },
  extent = { width: 0, height: 0, depthOrArrayLayers: 1 }

/** `data` written into `texture` at `(x, y)` of layer `z`, `width` × `height` texels, as `layout`
 *  reads it (written by the caller); the target let go after. */
function writeAt(
  queue: GPUQueue,
  texture: GPUTexture,
  x: number,
  y: number,
  z: number,
  data: Float32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>,
  width: number,
  height: number,
) {
  target.texture = texture
  target.origin.x = x
  target.origin.y = y
  target.origin.z = z
  extent.width = width
  extent.height = height
  queue.writeTexture(target, data, layout, extent)
  target.texture = undefined as unknown as GPUTexture
}

/** The cells of a level's window a write changed (`followWrites`), and the rectangles of them still
 *  open and opened at a row, three numbers each (first cell, past the last, first row). */
const marks = new Uint8Array(CELLS * CELLS),
  openRuns = new Int32Array(3 * CELLS),
  nextRuns = new Int32Array(3 * CELLS)

/** Bytes a clipmap holds on the device: its three textures, its block. */
const GROUND_CLIPMAP_BYTES =
  GROUND_CLIPMAP_LEVELS * (LAYER_TEXELS * (4 + 4) + GROUND_RANGE_SIDE ** 2 * 8) +
  GROUND_CLIPMAP_BLOCK_BYTES

/** A view's clipmaps, by terrain, one a layer and height layer asked (`ensureGroundClipmap`): let go
 *  with the view (`releaseGroundClipmapView`). */
const clipmaps = viewState<Map<TerrainSamples, GroundClipmap[]>>(
  (held) => {
    for (const list of held.values()) for (const clip of list) retireClipmap(clip)
    held.clear()
  },
  (held) => countOf(held) * GROUND_CLIPMAP_BYTES,
)

/** The clipmaps `held` lists. */
function countOf(held: Map<TerrainSamples, GroundClipmap[]>) {
  let count = 0
  for (const list of held.values()) count += list.length
  return count
}

/** `clip`'s resources retired with the image that may still name them; destroyed at once where its
 *  device was replaced (`replaced`), which will run nothing more (`retire`). */
function retireClipmap(clip: GroundClipmap, replaced = false) {
  retire(clip.device, clip.heights, replaced)
  retire(clip.device, clip.words, replaced)
  retire(clip.device, clip.ranges, replaced)
  retire(clip.device, clip.block, replaced)
}

/** Whether component `k` is drawn by `held`'s word — held at a level —, every one where none. */
const drawnOf = (held: GroundHeld | undefined, k: number) =>
  !held || (held[k] !== undefined && held[k].level >= 0) ? 1 : 0

/** A clipmap of `data`'s layer `layer` and height layer `heightLayer` on `device`, nothing sent:
 *  the first eye sends it whole. */
function createClipmap(
  device: GPUDevice,
  data: TerrainSamples,
  layer: number,
  heightLayer: number | null,
  held: GroundHeld | undefined,
): GroundClipmap {
  const texture = (name: string, format: GPUTextureFormat, side = SIDE) =>
    device.createTexture({
      label: `Trillion3D grass ground ${name}`,
      size: { width: side, height: side, depthOrArrayLayers: GROUND_CLIPMAP_LEVELS },
      format,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
  const heights = texture('heights', 'r32float'),
    words = texture('words', 'rgba8unorm'),
    ranges = texture('ranges', 'rg32float', GROUND_RANGE_SIDE),
    drawn = Uint8Array.from(data.revisions, (_, k) => drawnOf(held, k))
  const block = device.createBuffer({
    label: 'Trillion3D grass ground block',
    size: GROUND_CLIPMAP_BLOCK_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const blockWords = new ArrayBuffer(GROUND_CLIPMAP_BLOCK_BYTES)
  const { quad, samplesX, samplesZ } = data.grid
  new Float32Array(blockWords, 16 * GROUND_CLIPMAP_LEVELS, 4).set([
    quad,
    (samplesX - 1) * quad,
    (samplesZ - 1) * quad,
  ])
  return {
    device,
    data,
    layer,
    heightLayer,
    held,
    drawn,
    undrawn: drawn.length - drawn.reduce((sum, d) => sum + d, 0),
    redrawn: 0,
    heldRead: held,
    heldRevision: held?.revision,
    heights,
    words,
    ranges,
    heightsView: heights.createView({ dimension: '2d-array' }),
    wordsView: words.createView({ dimension: '2d-array' }),
    rangesView: ranges.createView({ dimension: '2d-array' }),
    block,
    origins: new Int32Array(2 * GROUND_CLIPMAP_LEVELS),
    filled: new Uint8Array(GROUND_CLIPMAP_LEVELS),
    revision: data.revision,
    seen: Uint32Array.from(data.revisions),
    changed: new Uint32Array(data.revisions.length),
    blockWords,
    blockOrigins: new Int32Array(blockWords, 0, 4 * GROUND_CLIPMAP_LEVELS),
  }
}

/** The clipmap of `list` a variety of layer `layer` and height layer `heightLayer` reads: the one of
 *  both, else, asked for no height layer, the first of its layer — its readers read no height layer
 *  (`GROUND_HEIGHT_WEIGHT`) —, so that varieties with and without one share it. */
function clipmapOf(list: readonly GroundClipmap[], layer: number, heightLayer: number | null) {
  let any: GroundClipmap | undefined
  for (let k = 0; k < list.length; k++) {
    const clip = list[k]
    if (clip.layer !== layer) continue
    if (clip.heightLayer === heightLayer) return clip
    any ??= clip
  }
  return heightLayer === null ? any : undefined
}

/**
 * The clipmap of `data`'s layer `layer` and height layer `heightLayer` for the view of `gpu` on
 * `device`, its components drawn as `held` says (`GroundHeld`; every one where none): made at its
 * first ask (2.8 MB, nothing sent), found again after — at no allocation. A view holds one a layer
 * and height layer its terrain's varieties ask (`clipmapOf`): two grasses of two layers on one
 * terrain each keep their own, sent once. Those made on another device are destroyed and made
 * again.
 */
export function ensureGroundClipmap(
  device: GPUDevice,
  data: TerrainSamples,
  layer: number,
  gpu: { viewKey?: object },
  heightLayer: number | null = null,
  held?: GroundHeld,
) {
  let terrains = clipmaps.get(gpu)
  if (!terrains) clipmaps.set(gpu, (terrains = new Map()))
  let list = terrains.get(data)
  if (!list) terrains.set(data, (list = []))
  if (list.length && list[0].device !== device) {
    // The device was replaced: the old one runs nothing more, its resources go at once.
    for (const old of list) retireClipmap(old, true)
    list.length = 0
  }
  let clip = clipmapOf(list, layer, heightLayer)
  if (!clip) list.push((clip = createClipmap(device, data, layer, heightLayer, held)))
  clip.held = held
  return clip
}

/** The clipmaps of `data` for the view of `gpu` let go, their resources retired with the image
 *  that may still name them (a terrain's grass released): whether it held any. */
export function releaseGroundClipmap(data: TerrainSamples, gpu: { viewKey?: object }) {
  const terrains = clipmaps.get(gpu),
    list = terrains?.get(data)
  if (!list) return false
  terrains!.delete(data)
  for (const clip of list) retireClipmap(clip)
  return list.length > 0
}

/** What a variety reads a clipmap by: its terrain's layer and its height layer. */
export type GroundClipmapAsk = { readonly layer: number; readonly heightLayer: number | null }

/** The clipmaps of `data` for the view of `gpu` that none of `asks` reads (`clipmapOf`) let go,
 *  retired with the image that may still name them — a layer or a height layer no variety of the
 *  terrain asks any more —: whether any went. */
export function releaseGroundClipmapsUnasked(
  data: TerrainSamples,
  gpu: { viewKey?: object },
  asks: readonly GroundClipmapAsk[],
) {
  const list = clipmaps.get(gpu)?.get(data)
  if (!list) return false
  const kept = new Set<GroundClipmap>()
  for (const ask of asks) {
    const clip = clipmapOf(list, ask.layer, ask.heightLayer)
    if (clip) kept.add(clip)
  }
  if (kept.size === list.length) return false
  // Taken out in place, the kept keeping their order: no clipmap is written back into the view's
  // list.
  for (let k = list.length - 1; k >= 0; k--)
    if (!kept.has(list[k]!)) {
      retireClipmap(list[k]!)
      list.splice(k, 1)
    }
  return true
}

/** Every clipmap of the view of `gpu` let go (`PassSlotCode.releaseView`): whether it held any. */
export const releaseGroundClipmapView = (gpu: { viewKey?: object }) => clipmaps.release(gpu)

/** @internal The bytes the view of `gpu`'s clipmaps hold. */
export function groundClipmapBytes(gpu: { viewKey?: object }) {
  const terrains = clipmaps.get(gpu)
  return terrains ? countOf(terrains) * GROUND_CLIPMAP_BYTES : 0
}

/**
 * A TERRAIN'S HOLES BY LEVEL: for each level `l` from 1, whether every level-0 quad under each of
 * its quads — `2^l` a side, from a multiple of `2^l` — is a hole, as the mesh leaves a level's quad
 * out; made from `TerrainSamples.holes` at the terrain's first clipmap, each component's made again
 * as its writes come (`TerrainSamples.revisions`), so that a texel's hole costs one read at any
 * level. One for every clipmap of the terrain, let go with it.
 */
type HoleLevels = {
  /** Level `l`'s flags from `start[l]`, `quadsX >> l` a row; 1 a hole. */
  readonly flags: Uint8Array
  readonly start: Int32Array
  revision: number
  readonly seen: Uint32Array
}

const holeLevels = new WeakMap<TerrainSamples, HoleLevels>()

/** Component `(x, z)`'s quads of every level from 1 in `held` made again from `data`'s holes:
 *  each the conjunction of the four under it — the first of them that is not a hole ends it —;
 *  nothing read and all solid where the terrain has no hole. */
function makeHoleLevels(data: TerrainSamples, held: HoleLevels, x: number, z: number) {
  const { grain, samplesX } = data.grid,
    quadsX = samplesX - 1,
    { flags, start } = held
  for (let l = 1; l < GROUND_CLIPMAP_LEVELS; l++) {
    const n = grain >> l,
      width = quadsX >> l,
      to = start[l] + z * n * width + x * n
    if (!data.holeCount) {
      for (let b = 0; b < n; b++) flags.fill(0, to + b * width, to + b * width + n)
      continue
    }
    const under = l === 1 ? data.holes : flags,
      from = l === 1 ? 0 : start[l - 1],
      below = quadsX >> (l - 1)
    for (let b = 0; b < n; b++) {
      const row = from + 2 * (z * n + b) * below + 2 * x * n
      for (let a = 0; a < n; a++) {
        const q = row + 2 * a
        flags[to + b * width + a] =
          under[q] !== 0 &&
          under[q + 1] !== 0 &&
          under[q + below] !== 0 &&
          under[q + below + 1] !== 0
            ? 1
            : 0
      }
    }
  }
}

/** `data`'s holes by level (`HoleLevels`), made at the first ask, the components written since
 *  the last made again: O(1) and no allocation when nothing was written. */
function holesOf(data: TerrainSamples) {
  const { componentsX, componentsZ } = data.grid
  let held = holeLevels.get(data)
  if (!held) {
    const quadsX = data.grid.samplesX - 1,
      quadsZ = data.grid.samplesZ - 1,
      start = new Int32Array(GROUND_CLIPMAP_LEVELS)
    let size = 0
    for (let l = 1; l < GROUND_CLIPMAP_LEVELS; l++) {
      start[l] = size
      size += (quadsX >> l) * (quadsZ >> l)
    }
    held = {
      flags: new Uint8Array(size),
      start,
      revision: data.revision,
      seen: Uint32Array.from(data.revisions),
    }
    holeLevels.set(data, held)
    for (let z = 0; z < componentsZ; z++)
      for (let x = 0; x < componentsX; x++) makeHoleLevels(data, held, x, z)
    return held
  }
  if (held.revision === data.revision) return held
  held.revision = data.revision
  const { revisions } = data,
    { seen } = held
  for (let k = 0; k < revisions.length; k++) {
    if (revisions[k] === seen[k]) continue
    seen[k] = revisions[k]
    const x = k % componentsX
    makeHoleLevels(data, held, x, (k - x) / componentsX)
  }
  return held
}

/** Whether level `l`'s quad from sample `(i, j)` — `j` held within the terrain, `i` held here, both
 *  multiples of `2^l` as the terrain's edge is — is a hole in `clip`: its component absent
 *  (`setComponent`) or not drawn (`GroundClipmap.drawn`), nothing drawn there, or every level-0 quad
 *  under it a hole (`HoleLevels`). A level's quad lies in one component: a component is 16 quads a
 *  side at least, a level's quad 16 at most. One read. */
function quadHole(clip: GroundClipmap, holes: HoleLevels, i: number, j: number, l: number) {
  const { data } = clip,
    { grid } = data,
    quadsX = grid.samplesX - 1,
    qi = Math.min(i, quadsX - 2 ** l),
    rank = componentRank(grid, Math.floor(qi / grid.grain), Math.floor(j / grid.grain))
  if (data.present[rank] === 0 || clip.drawn[rank] === 0) return true
  if (!data.holeCount) return false
  if (l === 0) return data.holes[j * quadsX + qi] !== 0
  return holes.flags[holes.start[l] + (j >> l) * (quadsX >> l) + (qi >> l)] !== 0
}

/** Block `a`'s most weight and least and most height over the row, `w` and `h` its texel's. */
function widenRow(a: number, w: number, h: number) {
  if (w > rowMaxima[a]) rowMaxima[a] = w
  if (h < rowLows[a]) rowLows[a] = h
  if (h > rowHighs[a]) rowHighs[a] = h
}

/** Block `k`'s most weight and least and most height over the blocks, row block `a`'s taken. */
function widenBlock(k: number, a: number) {
  if (rowMaxima[a] > blockMaxima[k]) blockMaxima[k] = rowMaxima[a]
  if (rowLows[a] < blockLows[k]) blockLows[k] = rowLows[a]
  if (rowHighs[a] > blockHighs[k]) blockHighs[k] = rowHighs[a]
}

/** The layer's weights of level `l` over blocks `[bu, bu + across) × [bv, bv + down)` of `BLOCK`²
 *  texels, with the row and column past the last, each read once — 0 off the terrain — into
 *  `weightsStaging`, a row a `SPAN`, from the first block's first texel; and over
 *  each block's texels and the row and column past it — the four the last texels' reads blend —,
 *  the most weight into `blockMaxima`, the least and most height — the texels', the nearest
 *  sample's off the terrain — into `blockLows` and `blockHighs`, `BLOCKS` a row. */
function readBlocks(
  clip: GroundClipmap,
  l: number,
  bu: number,
  bv: number,
  across: number,
  down: number,
) {
  const { data, layer } = clip,
    { samplesX, samplesZ } = data.grid,
    { weights, heights } = data,
    layers = data.layers.length,
    size = 2 ** l,
    x0 = bu * BLOCK,
    y0 = bv * BLOCK,
    columns = across * BLOCK + 1
  blockMaxima.fill(0, 0, down * BLOCKS)
  blockLows.fill(Infinity, 0, down * BLOCKS)
  blockHighs.fill(-Infinity, 0, down * BLOCKS)
  for (let r = 0; r <= down * BLOCK; r++) {
    const j = (y0 + r) * size,
      row = r * SPAN,
      within = j >= 0 && j < samplesZ,
      base = clamp(j, 0, samplesZ - 1) * samplesX
    // Off the terrain: no weight, and none above the blocks' most; the heights its edge's.
    if (!within) weightsStaging.fill(0, row, row + columns)
    rowMaxima.fill(0, 0, across)
    rowLows.fill(Infinity, 0, across)
    rowHighs.fill(-Infinity, 0, across)
    for (let c = 0; c < columns; c++) {
      const i = (x0 + c) * size,
        h = heights[base + clamp(i, 0, samplesX - 1)]
      let w = 0
      if (within) {
        w = i >= 0 && i < samplesX ? weights[(base + i) * layers + layer] : 0
        weightsStaging[row + c] = w
      }
      // A block's own columns, and the first of the next as its last: a column on a block's edge
      // weighs in both.
      const a = Math.floor(c / BLOCK)
      if (a < across) widenRow(a, w, h)
      if (a > 0 && c % BLOCK === 0) widenRow(a - 1, w, h)
    }
    const b = Math.floor(r / BLOCK)
    for (let a = 0; a < across; a++) {
      if (b < down) widenBlock(b * BLOCKS + a, a)
      if (b > 0 && r % BLOCK === 0) widenBlock((b - 1) * BLOCKS + a, a)
    }
  }
}

/** The ranges of blocks `[bu, bu + across) × [bv, bv + down)` of level `l` (`blockLows`,
 *  `blockHighs`) sent, each at its index modulo `GROUND_RANGE_SIDE`: cut where the level's layer
 *  wraps, four writes at most. */
function sendRanges(
  clip: GroundClipmap,
  l: number,
  bu: number,
  bv: number,
  across: number,
  down: number,
) {
  const R = GROUND_RANGE_SIDE
  for (let b = 0; b < down; b++)
    for (let a = 0; a < across; a++) {
      const k = b * BLOCKS + a,
        o = 2 * (b * across + a)
      rangesStaging[o] = blockLows[k]
      rangesStaging[o + 1] = blockHighs[k]
    }
  const queue = clip.device.queue
  for (let b = 0; b < down;) {
    const y = wrap(bv + b, R),
      rows = Math.min(down - b, R - y)
    for (let a = 0; a < across;) {
      const x = wrap(bu + a, R),
        columns = Math.min(across - a, R - x)
      layout.offset = 8 * (b * across + a)
      layout.bytesPerRow = 8 * across
      layout.rowsPerImage = down
      const staged = prefix(rangesViews, rangesStaging, 2 * across * down)
      writeAt(queue, clip.ranges, x, y, l, staged, columns, rows)
      a += columns
    }
    b += rows
  }
}

/**
 * Texels `[u, u + width) × [v, v + depth)` of level `l`, all within one run of the level's layer
 * (none wrapping), written into the staging lists then sent: each the terrain's sample `(u, v) ·
 * 2^l` — its height (the nearest sample's off the terrain), the layer's weight and the height
 * layer's (0 off it; 1 where none is asked) —, its quad's hole flag — at a coarser level, a hole
 * where every level-0 quad under it is one, as the mesh leaves a level's quad out (`HoleLevels`), a
 * quad of an absent or undrawn component one —, its block's most weight; then the range of every
 * block they meet, a block's read from the terrain whole, whatever of it the window holds.
 */
function sendTexels(
  clip: GroundClipmap,
  l: number,
  u: number,
  v: number,
  width: number,
  depth: number,
) {
  const { data, heightLayer } = clip,
    { samplesX, samplesZ } = data.grid,
    { weights } = data,
    layers = data.layers.length,
    size = 2 ** l,
    holes = holesOf(data),
    bu = Math.floor(u / BLOCK),
    bv = Math.floor(v / BLOCK),
    across = Math.floor((u + width - 1) / BLOCK) - bu + 1,
    down = Math.floor((v + depth - 1) / BLOCK) - bv + 1
  readBlocks(clip, l, bu, bv, across, down)
  // The region's first texel in `weightsStaging`, whose first is its first block's.
  const first = (v - bv * BLOCK) * SPAN + u - bu * BLOCK
  for (let y = 0, t = 0; y < depth; y++) {
    const j = (v + y) * size,
      within = j >= 0 && j < samplesZ,
      row = clamp(j, 0, samplesZ - 1) * samplesX,
      qj = clamp(j, 0, samplesZ - 1 - size),
      blocks = (Math.floor((v + y) / BLOCK) - bv) * BLOCKS,
      weightsRow = first + y * SPAN
    for (let x = 0; x < width; x++, t++) {
      const i = (u + x) * size,
        inside = within && i >= 0 && i < samplesX
      heightsStaging[t] = data.heights[row + clamp(i, 0, samplesX - 1)]
      const o = 4 * t
      wordsStaging[o + GROUND_WEIGHT] = weightsStaging[weightsRow + x]
      wordsStaging[o + GROUND_HOLE] = inside && quadHole(clip, holes, i, qj, l) ? 255 : 0
      wordsStaging[o + GROUND_BLOCK_MAX] = blockMaxima[blocks + Math.floor((u + x) / BLOCK) - bu]
      wordsStaging[o + GROUND_HEIGHT_WEIGHT] =
        heightLayer === null ? 255 : inside ? weights[(row + i) * layers + heightLayer] : 0
    }
  }
  // The texels written alone, not the whole staging list: the queue copies every byte it is handed.
  const queue = clip.device.queue,
    texels = width * depth,
    x = u & (SIDE - 1),
    y = v & (SIDE - 1)
  layout.offset = 0
  layout.bytesPerRow = 4 * width
  layout.rowsPerImage = depth
  const heights = prefix(heightsViews, heightsStaging, texels),
    words = prefix(wordsViews, wordsStaging, 4 * texels)
  writeAt(queue, clip.heights, x, y, l, heights, width, depth)
  writeAt(queue, clip.words, x, y, l, words, width, depth)
  sendRanges(clip, l, bu, bv, across, down)
}

/** Texels `[u0, u1) × [v0, v1)` of level `l` sent (`sendTexels`), cut where the level's layer
 *  wraps: four writes at most. */
function sendRegion(
  clip: GroundClipmap,
  l: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
) {
  for (let v = v0; v < v1;) {
    const depth = Math.min(v1 - v, SIDE - (v & (SIDE - 1)))
    for (let u = u0; u < u1;) {
      const width = Math.min(u1 - u, SIDE - (u & (SIDE - 1)))
      sendTexels(clip, l, u, v, width, depth)
      u += width
    }
    v += depth
  }
}

/**
 * `clip` centred on the eye `eye`, the terrain's local metres (x at 0, z at 2) — read in place: a
 * number handed to a call is boxed by it, at each image —: each level's window moved by
 * whole texels of its own so that the eye's texel lies at its middle, the texels it brings in sent
 * — the columns entered over the window's rows, then the rows entered over the columns it kept —,
 * a level moved a window or more, or not filled, sent whole; the block written once when an origin
 * moved. An eye within the texels it stood in sends nothing and allocates nothing. Whether any
 * level moved.
 */
export function followEyeAt(clip: GroundClipmap, eye: ArrayLike<number>) {
  const x = eye[0]!,
    z = eye[2]!
  const { origins, filled } = clip,
    quad = clip.data.grid.quad
  let moved = false
  for (let l = 0; l < GROUND_CLIPMAP_LEVELS; l++) {
    const s = quad * 2 ** l,
      nx = Math.floor(x / s) - HALF,
      nz = Math.floor(z / s) - HALF,
      ox = origins[2 * l],
      oz = origins[2 * l + 1]
    if (filled[l] && nx === ox && nz === oz) continue
    moved = true
    if (!filled[l] || Math.abs(nx - ox) >= SIDE || Math.abs(nz - oz) >= SIDE)
      sendRegion(clip, l, nx, nz, nx + SIDE, nz + SIDE)
    else {
      if (nx > ox) sendRegion(clip, l, ox + SIDE, nz, nx + SIDE, nz + SIDE)
      else if (nx < ox) sendRegion(clip, l, nx, nz, ox, nz + SIDE)
      const keptFrom = Math.max(nx, ox),
        keptTo = Math.min(nx, ox) + SIDE
      if (nz > oz) sendRegion(clip, l, keptFrom, oz + SIDE, keptTo, nz + SIDE)
      else if (nz < oz) sendRegion(clip, l, keptFrom, nz, keptTo, oz)
    }
    origins[2 * l] = nx
    origins[2 * l + 1] = nz
    filled[l] = 1
  }
  if (moved) {
    const words = clip.blockOrigins
    for (let l = 0; l < GROUND_CLIPMAP_LEVELS; l++) {
      words[4 * l] = origins[2 * l]
      words[4 * l + 1] = origins[2 * l + 1]
    }
    clip.device.queue.writeBuffer(clip.block, 0, clip.blockWords)
  }
  return moved
}

const eyePoint = new Float64Array(3)

/** @internal `followEyeAt` of the eye at local `(x, z)`. */
export function followEye(clip: GroundClipmap, x: number, z: number) {
  eyePoint[0] = x
  eyePoint[2] = z
  return followEyeAt(clip, eyePoint)
}

/** The first texel of level `l` along an axis a write of components from `from` on changed, within
 *  the window from `origin`: the level's first over the component's first sample, back to its
 *  block's first and the block before — a weight weighs in the most of both blocks it borders —;
 *  the window's first from the terrain's first component, whose edge the texels before it repeat. */
function writtenFrom(from: number, grain: number, l: number, origin: number) {
  if (from === 0) return origin
  const first = Math.floor((from * grain) / 2 ** l)
  return Math.max(BLOCK * ceilDiv(first - BLOCK, BLOCK), origin)
}

/** The texel past the last of level `l` along an axis a write of components up to `to` (of `count`)
 *  changed, within the window from `origin` (`writtenFrom`): past the block of the level's texel
 *  over the component's last sample; past the window from the terrain's last component. */
function writtenTo(to: number, count: number, grain: number, l: number, origin: number) {
  if (to === count - 1) return origin + SIDE
  const last = Math.floor(((to + 1) * grain) / 2 ** l)
  return Math.min(BLOCK * Math.floor(last / BLOCK) + BLOCK, origin + SIDE)
}

/** The first texel of cell `c` (counted from the window's first) of a window from `origin`, and
 *  the first past cell `c - 1`: the cell's block's, within the window. */
const cellFrom = (c: number, origin: number) =>
  Math.max(origin, (Math.floor(origin / BLOCK) + c) * BLOCK)
const cellTo = (c: number, origin: number) =>
  Math.min(origin + SIDE, (Math.floor(origin / BLOCK) + c) * BLOCK)

/** Run `k` of `runs`, open from its row to row `row`, sent (`sendMarked`). */
function closeRun(
  clip: GroundClipmap,
  l: number,
  ox: number,
  oz: number,
  runs: Int32Array,
  k: number,
  row: number,
) {
  const o = 3 * k
  sendRegion(
    clip,
    l,
    cellFrom(runs[o], ox),
    cellFrom(runs[o + 2], oz),
    cellTo(runs[o + 1], ox),
    cellTo(row, oz),
  )
}

/** The cells of level `l`'s window from `(ox, oz)` marked in `marks` sent (`sendRegion`), as
 *  rectangles that cover them each once: each row's runs of marked cells, a run the row before
 *  held alike carried on, every other closed and sent — a cell's texels the window's within its
 *  block (`CELLS`). */
function sendMarked(clip: GroundClipmap, l: number, ox: number, oz: number) {
  const across = Math.floor((ox + SIDE - 1) / BLOCK) - Math.floor(ox / BLOCK) + 1,
    down = Math.floor((oz + SIDE - 1) / BLOCK) - Math.floor(oz / BLOCK) + 1
  let open = openRuns,
    next = nextRuns,
    opened = 0
  // One row past the last, with no cell marked, closes every rectangle still open.
  for (let b = 0; b <= down; b++) {
    let runs = 0,
      k = 0
    for (let a = 0; a < across && b < down;) {
      if (!marks[b * CELLS + a]) {
        a++
        continue
      }
      const from = a
      while (a < across && marks[b * CELLS + a]) a++
      // The open rectangles before this run close; one of the same cells carries on.
      while (k < opened && open[3 * k] < from) {
        closeRun(clip, l, ox, oz, open, k, b)
        k++
      }
      let row = b
      if (k < opened && open[3 * k] === from && open[3 * k + 1] === a) row = open[3 * k++ + 2]
      next[3 * runs] = from
      next[3 * runs + 1] = a
      next[3 * runs + 2] = row
      runs++
    }
    for (; k < opened; k++) closeRun(clip, l, ox, oz, open, k, b)
    const kept = open
    open = next
    next = kept
    opened = runs
  }
}

/**
 * The texels of `clip` the terrain's writes since the last changed sent again, and those of the
 * components it began or stopped drawing (`GroundClipmap.held`): those of each filled level within
 * each component written or so changed — its samples, the hole flags of its quads, its presence —,
 * widened to the blocks their weights and heights weigh in, and to the window's edge past the
 * terrain's edge (the heights there repeat it), within the level's window; components apart sent
 * apart, a texel two of them share once (`sendMarked`). O(components) once the terrain was
 * written or which components are drawn may have changed — another list, its revision moved, a
 * list of no revision, or none left to draw every one —, O(1) else; no allocation. Whether any was
 * sent.
 */
export function followWrites(clip: GroundClipmap) {
  const { data, seen, changed, origins, filled, drawn, held } = clip
  const written = data.revision !== clip.revision
  const redrawn = held
    ? held !== clip.heldRead || held.revision === undefined || held.revision !== clip.heldRevision
    : clip.undrawn > 0
  if (!written && !redrawn) return false
  clip.revision = data.revision
  clip.heldRead = held
  clip.heldRevision = held?.revision
  const { componentsX, componentsZ, grain } = data.grid,
    revisions = data.revisions
  let count = 0
  for (let k = 0; k < revisions.length; k++) {
    let hit = false
    if (written && revisions[k] !== seen[k]) {
      seen[k] = revisions[k]
      hit = true
    }
    const d = drawnOf(held, k)
    if (d !== drawn[k]) {
      drawn[k] = d
      clip.undrawn += d ? -1 : 1
      clip.redrawn++
      hit = true
    }
    if (hit) changed[count++] = k
  }
  if (!count) return false
  let sent = false
  for (let l = 0; l < GROUND_CLIPMAP_LEVELS; l++) {
    if (!filled[l]) continue
    const ox = origins[2 * l],
      oz = origins[2 * l + 1],
      cx = Math.floor(ox / BLOCK),
      cz = Math.floor(oz / BLOCK)
    let any = false
    marks.fill(0)
    for (let n = 0; n < count; n++) {
      const k = changed[n],
        x = k % componentsX,
        z = (k - x) / componentsX,
        u0 = writtenFrom(x, grain, l, ox),
        u1 = writtenTo(x, componentsX, grain, l, ox),
        v0 = writtenFrom(z, grain, l, oz),
        v1 = writtenTo(z, componentsZ, grain, l, oz)
      if (u0 >= u1 || v0 >= v1) continue
      // The cells the texels lie in: their bounds are blocks' edges, or the window's.
      const a0 = Math.floor(u0 / BLOCK) - cx,
        a1 = ceilDiv(u1, BLOCK) - cx
      for (let b = Math.floor(v0 / BLOCK) - cz, b1 = ceilDiv(v1, BLOCK) - cz; b < b1; b++)
        marks.fill(1, b * CELLS + a0, b * CELLS + a1)
      any = true
    }
    if (!any) continue
    sendMarked(clip, l, ox, oz)
    sent = true
  }
  return sent
}
