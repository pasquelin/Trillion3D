import { clamp } from '../../../../../../math/src/scalar/reals.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { viewState } from '../../../../frame/backend/state/viewState.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { componentRank } from '../../grid.ts'
import { blockHolds, type TerrainSamples } from '../../samples.ts'
import {
  GROUND_BLOCK_MAX,
  GROUND_CLIPMAP_BLOCK,
  GROUND_CLIPMAP_BLOCK_BYTES,
  GROUND_CLIPMAP_LEVELS,
  GROUND_CLIPMAP_SIDE,
  GROUND_HOLE,
  GROUND_WEIGHT,
} from './groundClipmapWgsl.ts'

/**
 * A TERRAIN'S GROUND AS THE GPU'S GRASS READS IT, for one view: the clipmap `groundClipmapWgsl.ts`
 * reads, centred on the eye, written from the terrain's own samples — its heights, the layer's
 * weights, its holes, no copy of them kept —, each level's texels sent once as they enter its
 * window: a step of the eye sends the rows and columns it brings in alone, a write of the terrain
 * the texels it changed alone (`followWrites`), a jump past a level's window the level whole
 * (about 2.6 MB for the five, sent at once, never waited for). An eye that stands still sends
 * nothing and makes nothing.
 */
export type GroundClipmap = {
  readonly device: GPUDevice
  readonly data: TerrainSamples
  /** The terrain's layer whose weight the clipmap holds. */
  layer: number
  /** The heights (r32float) and the ground words (rgba8unorm), `GROUND_CLIPMAP_LEVELS` layers. */
  readonly heights: GPUTexture
  readonly words: GPUTexture
  readonly heightsView: GPUTextureView
  readonly wordsView: GPUTextureView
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
  /** The block's words, written whole when an origin moved, and its origins' words in them. */
  readonly blockWords: ArrayBuffer
  readonly blockOrigins: Int32Array
}

const SIDE = GROUND_CLIPMAP_SIDE,
  HALF = SIDE / 2,
  BLOCK = GROUND_CLIPMAP_BLOCK,
  LAYER_TEXELS = SIDE * SIDE,
  /** Blocks a side a region of at most `SIDE` texels meets, one past each end. */
  BLOCKS = SIDE / BLOCK + 2

/** The texels a write sends, made once for every clipmap: the queue copies them at the call. */
const heightsStaging = new Float32Array(LAYER_TEXELS),
  wordsStaging = new Uint8Array(4 * LAYER_TEXELS),
  blockMaxima = new Uint8Array(BLOCKS * BLOCKS)

/** Bytes a clipmap holds on the device: its two textures, its block. */
const GROUND_CLIPMAP_BYTES =
  GROUND_CLIPMAP_LEVELS * LAYER_TEXELS * (4 + 4) + GROUND_CLIPMAP_BLOCK_BYTES

/** A view's clipmaps, by terrain: let go with the view (`releaseGroundClipmapView`). */
const clipmaps = viewState<Map<TerrainSamples, GroundClipmap>>(
  (held) => {
    for (const clip of held.values()) retireClipmap(clip)
    held.clear()
  },
  (held) => held.size * GROUND_CLIPMAP_BYTES,
)

/** `clip`'s resources retired with the image that may still name them. */
function retireClipmap(clip: GroundClipmap) {
  retire(clip.device, clip.heights)
  retire(clip.device, clip.words)
  retire(clip.device, clip.block)
}

/** A clipmap of `data`'s layer `layer` on `device`, nothing sent: the first eye sends it whole. */
function createClipmap(device: GPUDevice, data: TerrainSamples, layer: number): GroundClipmap {
  const texture = (name: string, format: GPUTextureFormat) =>
    device.createTexture({
      label: `Trillion3D grass ground ${name}`,
      size: { width: SIDE, height: SIDE, depthOrArrayLayers: GROUND_CLIPMAP_LEVELS },
      format,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
  const heights = texture('heights', 'r32float'),
    words = texture('words', 'rgba8unorm')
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
    heights,
    words,
    heightsView: heights.createView({ dimension: '2d-array' }),
    wordsView: words.createView({ dimension: '2d-array' }),
    block,
    origins: new Int32Array(2 * GROUND_CLIPMAP_LEVELS),
    filled: new Uint8Array(GROUND_CLIPMAP_LEVELS),
    revision: data.revision,
    seen: Uint32Array.from(data.revisions),
    blockWords,
    blockOrigins: new Int32Array(blockWords, 0, 4 * GROUND_CLIPMAP_LEVELS),
  }
}

/**
 * The clipmap of `data`'s layer `layer` for the view of `gpu` on `device`: made at its first ask
 * (2.6 MB, nothing sent), found again after — at no allocation —, every level sent anew by the next
 * eye when its layer changed. One made on another device is let go and made again.
 */
export function ensureGroundClipmap(
  device: GPUDevice,
  data: TerrainSamples,
  layer: number,
  gpu: { viewKey?: object },
) {
  let held = clipmaps.get(gpu)
  if (!held) clipmaps.set(gpu, (held = new Map()))
  let clip = held.get(data)
  if (clip && clip.device !== device) {
    retireClipmap(clip)
    clip = undefined
  }
  if (!clip) held.set(data, (clip = createClipmap(device, data, layer)))
  else if (clip.layer !== layer) {
    clip.layer = layer
    clip.filled.fill(0)
  }
  return clip
}

/** The clipmap of `data` for the view of `gpu` let go, its resources retired with the image that
 *  may still name them (a terrain's grass released): whether it held one. */
export function releaseGroundClipmap(data: TerrainSamples, gpu: { viewKey?: object }) {
  const held = clipmaps.get(gpu),
    clip = held?.get(data)
  if (!clip) return false
  held!.delete(data)
  retireClipmap(clip)
  return true
}

/** Every clipmap of the view of `gpu` let go (`PassSlotCode.releaseView`): whether it held any. */
export const releaseGroundClipmapView = (gpu: { viewKey?: object }) => clipmaps.release(gpu)

/** The bytes the view of `gpu`'s clipmaps hold. */
export const groundClipmapBytes = (gpu: { viewKey?: object }) =>
  (clipmaps.get(gpu)?.size ?? 0) * GROUND_CLIPMAP_BYTES

/** The layer's weight byte at texel `(u, v)` of level `l`: the sample's, 0 off the terrain. */
function weightAt(clip: GroundClipmap, l: number, u: number, v: number) {
  const { data } = clip,
    { samplesX, samplesZ } = data.grid,
    i = u * 2 ** l,
    j = v * 2 ** l
  if (i < 0 || j < 0 || i >= samplesX || j >= samplesZ) return 0
  return data.weights[(j * samplesX + i) * data.layers.length + clip.layer]
}

/** Whether the quad of `size` level-0 quads a side from sample `(i, j)` — `j` held within the
 *  terrain, `i` held here — is a hole: its component absent (`setComponent`), nothing drawn there,
 *  or every level-0 quad under it a hole, as the mesh leaves a level's quad out (`blockHolds`). A
 *  level's quad lies in one component: a component is 16 quads a side at least, a level's quad 16
 *  at most. */
function quadHole(data: TerrainSamples, i: number, j: number, size: number) {
  const { grid } = data,
    qi = Math.min(i, grid.samplesX - 1 - size)
  if (
    data.present[componentRank(grid, Math.floor(qi / grid.grain), Math.floor(j / grid.grain))] === 0
  )
    return true
  return !blockHolds(data, qi, j, size, 0)
}

/** The most weight over each block of `BLOCK`² texels of level `l` that texels `[u, u + width) ×
 *  [v, v + depth)` lie in — over the block's texels and the row and column past it, the four the
 *  last texels' weight reads — into `blockMaxima`, `BLOCKS` a row, from the block of `(u, v)`. */
function fillBlockMaxima(
  clip: GroundClipmap,
  l: number,
  u: number,
  v: number,
  width: number,
  depth: number,
) {
  const bu = Math.floor(u / BLOCK),
    bv = Math.floor(v / BLOCK),
    across = Math.floor((u + width - 1) / BLOCK) - bu + 1,
    down = Math.floor((v + depth - 1) / BLOCK) - bv + 1
  for (let b = 0; b < down; b++)
    for (let a = 0; a < across; a++) {
      const u0 = (bu + a) * BLOCK,
        v0 = (bv + b) * BLOCK
      let most = 0
      for (let y = v0; y <= v0 + BLOCK; y++)
        for (let x = u0; x <= u0 + BLOCK; x++) most = Math.max(most, weightAt(clip, l, x, y))
      blockMaxima[b * BLOCKS + a] = most
    }
}

/**
 * Texels `[u, u + width) × [v, v + depth)` of level `l`, all within one run of the level's layer
 * (none wrapping), written into the staging lists then sent: each the terrain's sample `(u, v) ·
 * 2^l` — its height (the nearest sample's off the terrain), the layer's weight (0 off it) —, its
 * quad's hole flag — at a coarser level, a hole where every level-0 quad under it is one, as the
 * mesh leaves a level's quad out (`blockHolds`), a quad of an absent component one —, its block's
 * most weight.
 */
function sendTexels(
  clip: GroundClipmap,
  l: number,
  u: number,
  v: number,
  width: number,
  depth: number,
) {
  const { data } = clip,
    { samplesX, samplesZ } = data.grid,
    size = 2 ** l
  fillBlockMaxima(clip, l, u, v, width, depth)
  const bu = Math.floor(u / BLOCK),
    bv = Math.floor(v / BLOCK)
  for (let y = 0, t = 0; y < depth; y++) {
    const j = (v + y) * size,
      within = j >= 0 && j < samplesZ,
      row = clamp(j, 0, samplesZ - 1) * samplesX,
      qj = clamp(j, 0, samplesZ - 1 - size),
      blocks = (Math.floor((v + y) / BLOCK) - bv) * BLOCKS
    for (let x = 0; x < width; x++, t++) {
      const i = (u + x) * size,
        inside = within && i >= 0 && i < samplesX
      heightsStaging[t] = data.heights[row + clamp(i, 0, samplesX - 1)]
      const o = 4 * t
      wordsStaging[o + GROUND_WEIGHT] = weightAt(clip, l, u + x, v + y)
      wordsStaging[o + GROUND_HOLE] = inside && quadHole(data, i, qj, size) ? 255 : 0
      wordsStaging[o + GROUND_BLOCK_MAX] = blockMaxima[blocks + Math.floor((u + x) / BLOCK) - bu]
      wordsStaging[o + 3] = 0
    }
  }
  // The texels written alone, not the whole staging list: the queue copies every byte it is handed.
  const queue = clip.device.queue,
    texels = width * depth,
    origin = { x: u & (SIDE - 1), y: v & (SIDE - 1), z: l },
    layout = { offset: 0, bytesPerRow: 4 * width, rowsPerImage: depth },
    extent = { width, height: depth, depthOrArrayLayers: 1 }
  queue.writeTexture(
    { texture: clip.heights, origin },
    heightsStaging.subarray(0, texels),
    layout,
    extent,
  )
  queue.writeTexture(
    { texture: clip.words, origin },
    wordsStaging.subarray(0, 4 * texels),
    layout,
    extent,
  )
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
 * `clip` centred on the eye at `(x, z)`, the terrain's local metres: each level's window moved by
 * whole texels of its own so that the eye's texel lies at its middle, the texels it brings in sent
 * — the columns entered over the window's rows, then the rows entered over the columns it kept —,
 * a level moved a window or more, or not filled, sent whole; the block written once when an origin
 * moved. An eye within the texels it stood in sends nothing and allocates nothing. Whether any
 * level moved.
 */
export function followEye(clip: GroundClipmap, x: number, z: number) {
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

/**
 * The texels of `clip` the terrain's writes since the last changed sent again: those of each
 * filled level within the components written — each component's samples, the hole flags of its
 * quads, its presence —, widened to the blocks their weights weigh in, and to the window's edge past the
 * terrain's edge (the heights there repeat it), within the level's window. O(components)
 * once the terrain was written, O(1) and no allocation else. Whether any was sent.
 */
export function followWrites(clip: GroundClipmap) {
  const { data, seen, origins, filled } = clip
  if (data.revision === clip.revision) return false
  clip.revision = data.revision
  const { componentsX, grain } = data.grid,
    revisions = data.revisions
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity
  for (let k = 0; k < revisions.length; k++) {
    if (revisions[k] === seen[k]) continue
    seen[k] = revisions[k]
    const x = k % componentsX,
      z = (k - x) / componentsX
    x0 = Math.min(x0, x)
    z0 = Math.min(z0, z)
    x1 = Math.max(x1, x)
    z1 = Math.max(z1, z)
  }
  if (x0 > x1) return false
  const { componentsZ } = data.grid
  let sent = false
  for (let l = 0; l < GROUND_CLIPMAP_LEVELS; l++) {
    if (!filled[l]) continue
    const ox = origins[2 * l],
      oz = origins[2 * l + 1],
      u0 = writtenFrom(x0, grain, l, ox),
      u1 = writtenTo(x1, componentsX, grain, l, ox),
      v0 = writtenFrom(z0, grain, l, oz),
      v1 = writtenTo(z1, componentsZ, grain, l, oz)
    if (u0 >= u1 || v0 >= v1) continue
    sendRegion(clip, l, u0, v0, u1, v1)
    sent = true
  }
  return sent
}
