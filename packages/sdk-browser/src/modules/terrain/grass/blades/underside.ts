import { boxTransform, BOX_VALUES } from '../../../../../../math/src/geometry/box.ts'
import { invertMatrix4 } from '../../../../../../math/src/matrix/matrix4Inverse.ts'
import { multiplyMatrix4 } from '../../../../../../math/src/matrix/matrix4.ts'
import { viewState } from '../../../../frame/backend/state/viewState.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { rasterUnderside, undersideArea, type UndersideShape } from './undersideRaster.ts'
import {
  UNDERSIDE_BLOCK,
  UNDERSIDE_BLOCK_BYTES,
  UNDERSIDE_BLOCK_SIDE,
  UNDERSIDE_EDGE,
  UNDERSIDE_LEVELS,
  UNDERSIDE_NONE,
  UNDERSIDE_SIDE,
  UNDERSIDE_TEXEL,
} from './undersideWgsl.ts'

/**
 * THE OBJECTS' UNDERSIDES AS THE BLADES OF A TERRAIN READ THEM, for one view: the map
 * `undersideWgsl.ts` reads, centred on the eye, drawn from below on the processor
 * (`undersideRaster.ts`) from the objects that clear the grass (`UndersideSet`), no copy of them
 * kept. Each level's texels are drawn and sent once as they enter its window — a step of the eye
 * the rows and columns it brings in alone, a jump past a level's window the level whole —, and
 * again where an object came, went, moved or changed its setting (a new set's shapes against the
 * last's): about its box then and now, widened by the texels its edge and its blocks read. An eye
 * that stands still over a set that did not change draws nothing, sends nothing, makes nothing.
 */
export type UndersideMap = {
  readonly device: GPUDevice
  /** Whether the set it reads is the one of the objects that clear in auto as well
   *  (`clearUnderObjects`), or the `clear` ones alone: its key in its view with its terrain. */
  readonly auto: boolean
  /** The lowest heights (r32float), the edges (r8snorm), `UNDERSIDE_LEVELS` layers; the blocks
   *  (r32float, `UNDERSIDE_BLOCK_SIDE`² a layer). */
  readonly heights: GPUTexture
  readonly edges: GPUTexture
  readonly blocks: GPUTexture
  readonly heightsView: GPUTextureView
  readonly edgesView: GPUTextureView
  readonly blocksView: GPUTextureView
  /** The block the shader reads each level's origin and the texel from (`UndersideBlock`). */
  readonly block: GPUBuffer
  /** Each level's origin, its window's least texel along x then z. */
  readonly origins: Int32Array
  /** The texels as sent, laid as the textures (toric): what a block's value is found from. */
  readonly mirrorHeights: Float32Array
  readonly mirrorEdges: Int8Array
  /** Whether each level's texels stand for its window. */
  readonly filled: Uint8Array
  /** The set last drawn (`UndersideSet.revision`) and each of its shapes' box in the terrain's
   *  local metres along x and z, `[x0, z0, x1, z1]`. */
  revision: number
  held: Map<UndersideShape, Float64Array>
  /** The terrain's world as last read (`_worldVersion`), and the world to its local metres. */
  terrainVersion: number
  readonly toLocal: Float64Array
  /** The block's words, written whole when an origin moved, and its origins' words in them. */
  readonly blockWords: ArrayBuffer
  readonly blockOrigins: Int32Array
}

/** The objects that clear the grass, as a world's frame gives them (`undersideObjects.ts`): a
 *  shape is never changed once given — one that moved or changed is a new one —, and `revision`
 *  moves whenever the list does. */
export interface UndersideSet {
  readonly revision: number
  readonly shapes: readonly UndersideShape[]
}

const SIDE = UNDERSIDE_SIDE,
  HALF = SIDE / 2,
  BLOCK = UNDERSIDE_BLOCK,
  R = UNDERSIDE_BLOCK_SIDE,
  /** Texels about a changed box drawn again: those whose distance reaches it, and their ring. */
  SPREAD = UNDERSIDE_EDGE + 1,
  /** Changed boxes past which a level draws their union once. */
  MOST_BOXES = 8

/** Bytes a map holds on the device: its three textures, its block. */
const UNDERSIDE_BYTES = UNDERSIDE_LEVELS * (SIDE * SIDE * 5 + R * R * 4) + UNDERSIDE_BLOCK_BYTES

/** A view's maps, by terrain, one for each `auto` asked: let go with the view
 *  (`releaseUndersideView`). */
const maps = viewState<Map<object, UndersideMap[]>>(
  (held) => {
    for (const list of held.values()) for (const map of list) retireMap(map)
    held.clear()
  },
  (held) => countOf(held) * UNDERSIDE_BYTES,
)

function countOf(held: Map<object, UndersideMap[]>) {
  let count = 0
  for (const list of held.values()) count += list.length
  return count
}

/** `map`'s resources retired with the image that may still name them; destroyed at once where its
 *  device was replaced (`replaced`), which will run nothing more. */
function retireMap(map: UndersideMap, replaced = false) {
  retire(map.device, map.heights, replaced)
  retire(map.device, map.edges, replaced)
  retire(map.device, map.blocks, replaced)
  retire(map.device, map.block, replaced)
}

/** A map on `device`, nothing drawn: the first eye draws it whole. */
function createMap(device: GPUDevice, auto: boolean): UndersideMap {
  const texture = (name: string, format: GPUTextureFormat, side = SIDE) =>
    device.createTexture({
      label: `Trillion3D grass undersides ${name}`,
      size: { width: side, height: side, depthOrArrayLayers: UNDERSIDE_LEVELS },
      format,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
  const heights = texture('heights', 'r32float'),
    edges = texture('edges', 'r8snorm'),
    blocks = texture('blocks', 'r32float', R)
  const block = device.createBuffer({
    label: 'Trillion3D grass undersides block',
    size: UNDERSIDE_BLOCK_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const blockWords = new ArrayBuffer(UNDERSIDE_BLOCK_BYTES)
  new Float32Array(blockWords, 16 * UNDERSIDE_LEVELS, 4)[0] = UNDERSIDE_TEXEL
  return {
    device,
    auto,
    heights,
    edges,
    blocks,
    heightsView: heights.createView({ dimension: '2d-array' }),
    edgesView: edges.createView({ dimension: '2d-array' }),
    blocksView: blocks.createView({ dimension: '2d-array' }),
    block,
    origins: new Int32Array(2 * UNDERSIDE_LEVELS),
    mirrorHeights: new Float32Array(UNDERSIDE_LEVELS * SIDE * SIDE),
    mirrorEdges: new Int8Array(UNDERSIDE_LEVELS * SIDE * SIDE).fill(127),
    filled: new Uint8Array(UNDERSIDE_LEVELS),
    revision: -1,
    held: new Map(),
    terrainVersion: -1,
    toLocal: new Float64Array(16),
    blockWords,
    blockOrigins: new Int32Array(blockWords, 0, 4 * UNDERSIDE_LEVELS),
  }
}

/**
 * The map of terrain `terrain` (any object that names it: its samples) for the view of `gpu` on
 * `device`, of the objects that clear in auto too (`auto`) or of the `clear` ones alone: made at
 * its first ask (2.7 MB on the device, 2.6 MB of mirror on the processor, nothing drawn), found again after — at no allocation —; those made on
 * another device are destroyed at once and made again.
 */
export function ensureUndersideMap(
  device: GPUDevice,
  terrain: object,
  gpu: { viewKey?: object },
  auto: boolean,
) {
  let terrains = maps.get(gpu)
  if (!terrains) maps.set(gpu, (terrains = new Map()))
  let list = terrains.get(terrain)
  if (!list) terrains.set(terrain, (list = []))
  if (list.length && list[0].device !== device) {
    // The device was replaced: the old one runs nothing more, its resources go at once.
    for (const old of list) retireMap(old, true)
    list.length = 0
  }
  for (let k = 0; k < list.length; k++) if (list[k].auto === auto) return list[k]
  const map = createMap(device, auto)
  list.push(map)
  return map
}

/** The maps of `terrain` for the view of `gpu` let go, retired with the image that may still name
 *  them (a terrain's grass released): whether it held any. */
export function releaseUndersideMap(terrain: object, gpu: { viewKey?: object }) {
  const terrains = maps.get(gpu),
    list = terrains?.get(terrain)
  if (!list) return false
  terrains!.delete(terrain)
  for (const map of list) retireMap(map)
  return list.length > 0
}

/** Every map of the view of `gpu` let go (`PassSlotCode.releaseView`): whether it held any. */
export const releaseUndersideView = (gpu: { viewKey?: object }) => maps.release(gpu)

/** The bytes the view of `gpu`'s maps hold. */
export function undersideBytes(gpu: { viewKey?: object }) {
  const terrains = maps.get(gpu)
  return terrains ? countOf(terrains) * UNDERSIDE_BYTES : 0
}

/** A map of nothing on `device`, one texel a level, whose windows hold no point: what the
 *  seeding binds where no variety clears, never drawn. */
export const noUnderside = oncePerDevice((device: GPUDevice) => {
  const texture = (name: string, format: GPUTextureFormat) =>
    device.createTexture({
      label: `Trillion3D grass undersides none ${name}`,
      size: { width: 1, height: 1, depthOrArrayLayers: UNDERSIDE_LEVELS },
      format,
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
  const block = device.createBuffer({
    label: 'Trillion3D grass undersides none block',
    size: UNDERSIDE_BLOCK_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const words = new ArrayBuffer(UNDERSIDE_BLOCK_BYTES)
  // Origins far past any point the seeding reads: no level holds one.
  new Int32Array(words, 0, 4 * UNDERSIDE_LEVELS).fill(1 << 30)
  new Float32Array(words, 16 * UNDERSIDE_LEVELS, 4)[0] = UNDERSIDE_TEXEL
  device.queue.writeBuffer(block, 0, words)
  const heights = texture('heights', 'r32float'),
    edges = texture('edges', 'r8snorm'),
    blocks = texture('blocks', 'r32float')
  return {
    block,
    heightsView: heights.createView({ dimension: '2d-array' }),
    edgesView: edges.createView({ dimension: '2d-array' }),
    blocksView: blocks.createView({ dimension: '2d-array' }),
  }
})

/** What the seeding binds of a map (`UndersideMap`, `noUnderside`). */
export type UndersideBound = Pick<
  UndersideMap,
  'block' | 'heightsView' | 'edgesView' | 'blocksView'
>

/** The blocks' values a region sends (`sendRegion`), `R`² at most. */
const blockStaging = new Float32Array(R * R)

/** Texel `(u, v)` of level `l`'s rank in a map's mirror, toric as its textures. */
const mirrorRank = (l: number, u: number, v: number) =>
  (l * SIDE + (v & (SIDE - 1))) * SIDE + (u & (SIDE - 1))

/** The value of block `(bu, bv)` of level `l` from `map`'s mirror (`undersideWgsl.ts`): its
 *  texels' highest underside where every centre of it and of the ring about it is covered — a
 *  centre the window does not hold taken as uncovered —, `UNDERSIDE_NONE` otherwise. */
function blockValue(map: UndersideMap, l: number, bu: number, bv: number) {
  const ox = map.origins[2 * l],
    oz = map.origins[2 * l + 1]
  let high = -Infinity
  for (let v = bv * BLOCK - 1; v <= (bv + 1) * BLOCK; v++)
    for (let u = bu * BLOCK - 1; u <= (bu + 1) * BLOCK; u++) {
      if (u < ox || v < oz || u >= ox + SIDE || v >= oz + SIDE) return UNDERSIDE_NONE
      const at = mirrorRank(l, u, v)
      if (map.mirrorEdges[at] > 0) return UNDERSIDE_NONE
      const inner =
        u >= bu * BLOCK && v >= bv * BLOCK && u < (bu + 1) * BLOCK && v < (bv + 1) * BLOCK
      if (inner && map.mirrorHeights[at] > high) high = map.mirrorHeights[at]
    }
  return high
}

/** The texels of level `l` over `[u0, u1) × [v0, v1)`, within its window, drawn from `shapes`
 *  (`rasterUnderside`) into the map's mirror and sent, each list cut where the level's layer wraps,
 *  four writes at most; then the blocks whose value they weigh in — a block's ring is its
 *  neighbours' — found again from the mirror and sent. */
function sendRegion(
  map: UndersideMap,
  shapes: readonly UndersideShape[],
  l: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
) {
  const ox = map.origins[2 * l],
    oz = map.origins[2 * l + 1]
  u0 = Math.max(u0, ox)
  v0 = Math.max(v0, oz)
  u1 = Math.min(u1, ox + SIDE)
  v1 = Math.min(v1, oz + SIDE)
  // None, or not a number (a shape of no finite box): nothing drawn.
  if (!(u0 < u1 && v0 < v1)) return
  rasterUnderside(shapes, map.toLocal, UNDERSIDE_TEXEL * 2 ** l, u0, v0, u1, v1)
  const area = undersideArea,
    queue = map.device.queue
  for (let y = 0; y < area.depth; y++)
    for (let x = 0; x < area.width; x++) {
      const at = mirrorRank(l, u0 + x, v0 + y),
        from = y * area.width + x
      map.mirrorHeights[at] = area.heights[from]
      map.mirrorEdges[at] = area.edges[from]
    }
  for (let v = v0; v < v1;) {
    const rows = Math.min(v1 - v, SIDE - (v & (SIDE - 1)))
    for (let u = u0; u < u1;) {
      const columns = Math.min(u1 - u, SIDE - (u & (SIDE - 1))),
        first = (v - area.v) * area.width + (u - area.u),
        origin = { x: u & (SIDE - 1), y: v & (SIDE - 1), z: l },
        extent = { width: columns, height: rows, depthOrArrayLayers: 1 }
      // The texels written alone: the queue copies every byte it is handed.
      const last = first + (rows - 1) * area.width + columns
      queue.writeTexture(
        { texture: map.heights, origin },
        area.heights.subarray(first, last),
        { offset: 0, bytesPerRow: 4 * area.width, rowsPerImage: rows },
        extent,
      )
      queue.writeTexture(
        { texture: map.edges, origin },
        area.edges.subarray(first, last),
        { offset: 0, bytesPerRow: area.width, rowsPerImage: rows },
        extent,
      )
      u += columns
    }
    v += rows
  }
  // The blocks whose texels or ring the region holds, within the window's.
  const bu0 = Math.max(Math.floor((u0 - 1) / BLOCK), Math.floor(ox / BLOCK)),
    bv0 = Math.max(Math.floor((v0 - 1) / BLOCK), Math.floor(oz / BLOCK)),
    bu1 = Math.min(Math.floor(u1 / BLOCK), Math.floor((ox + SIDE - 1) / BLOCK)),
    bv1 = Math.min(Math.floor(v1 / BLOCK), Math.floor((oz + SIDE - 1) / BLOCK)),
    across = bu1 - bu0 + 1,
    down = bv1 - bv0 + 1
  for (let b = 0; b < down; b++)
    for (let a = 0; a < across; a++)
      blockStaging[b * across + a] = blockValue(map, l, bu0 + a, bv0 + b)
  for (let b = 0; b < down;) {
    const y = (((bv0 + b) % R) + R) % R,
      rows = Math.min(down - b, R - y)
    for (let a = 0; a < across;) {
      const x = (((bu0 + a) % R) + R) % R,
        columns = Math.min(across - a, R - x),
        first = b * across + a
      queue.writeTexture(
        { texture: map.blocks, origin: { x, y, z: l } },
        blockStaging.subarray(first, first + (rows - 1) * across + columns),
        { offset: 0, bytesPerRow: 4 * across, rowsPerImage: rows },
        { width: columns, height: rows, depthOrArrayLayers: 1 },
      )
      a += columns
    }
    b += rows
  }
}

/** The box of `shape` in the terrain's local metres along x and z, `[x0, z0, x1, z1]`, over its
 *  placements. */
const placed = new Float64Array(16),
  box = new Float64Array(BOX_VALUES)
function localBoxOf(map: UndersideMap, shape: UndersideShape) {
  const out = new Float64Array([Infinity, Infinity, -Infinity, -Infinity])
  for (let p = 0; p < shape.count; p++) {
    multiplyMatrix4(placed, map.toLocal, shape.placements.subarray(16 * p, 16 * p + 16))
    boxTransform(box, 0, shape.box, 0, placed)
    out[0] = Math.min(out[0], box[0])
    out[1] = Math.min(out[1], box[2])
    out[2] = Math.max(out[2], box[3])
    out[3] = Math.max(out[3], box[5])
  }
  return out
}

/** The boxes of the shapes that came, went or changed since the map's last set, in the terrain's
 *  local metres (`changedBoxes`, made once), and how many. */
const changed: Float64Array[] = []
let changedCount = 0

/** `set`'s shapes against those `map` holds: each that came or went names its box (`changed`); the
 *  held shapes become `set`'s. */
function takeSet(map: UndersideMap, set: UndersideSet) {
  changedCount = 0
  const next = new Map<UndersideShape, Float64Array>()
  for (const shape of set.shapes) {
    let held = map.held.get(shape)
    if (!held) changed[changedCount++] = held = localBoxOf(map, shape)
    next.set(shape, held)
  }
  for (const [shape, held] of map.held) if (!next.has(shape)) changed[changedCount++] = held
  map.held = next
  map.revision = set.revision
}

/** The texels of each filled level about the boxes `changed` names drawn and sent again: each box
 *  widened by `SPREAD` texels, past `MOST_BOXES` of them their union once. */
function sendChanged(map: UndersideMap, shapes: readonly UndersideShape[]) {
  if (!changedCount) return false
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity
  for (let k = 0; k < changedCount; k++) {
    const b = changed[k]
    x0 = Math.min(x0, b[0])
    z0 = Math.min(z0, b[1])
    x1 = Math.max(x1, b[2])
    z1 = Math.max(z1, b[3])
  }
  const whole = changedCount > MOST_BOXES
  let sent = false
  for (let l = 0; l < UNDERSIDE_LEVELS; l++) {
    if (!map.filled[l]) continue
    const s = UNDERSIDE_TEXEL * 2 ** l
    let n = 0
    const add = (a: number, b: number, c: number, d: number) => {
      rects[4 * n] = Math.floor(a / s) - SPREAD
      rects[4 * n + 1] = Math.floor(b / s) - SPREAD
      rects[4 * n + 2] = Math.floor(c / s) + 1 + SPREAD
      rects[4 * n + 3] = Math.floor(d / s) + 1 + SPREAD
      n++
    }
    if (whole) add(x0, z0, x1, z1)
    else for (let k = 0; k < changedCount; k++) add(...(changed[k] as unknown as Box4))
    n = mergeRects(n)
    for (let k = 0; k < n; k++)
      sendRegion(map, shapes, l, rects[4 * k], rects[4 * k + 1], rects[4 * k + 2], rects[4 * k + 3])
    sent = true
  }
  return sent
}

/** A box along x and z, `[x0, z0, x1, z1]`. */
type Box4 = [number, number, number, number]

/** The texel rectangles a level sends again, four numbers each (`sendChanged`). */
const rects = new Float64Array(4 * MOST_BOXES)

/** The first `n` rectangles of `rects` joined while two meet — an object dragged a little sends
 *  the texels about where it stood and where it stands once —: how many are left. */
function mergeRects(n: number) {
  for (let joined = true; joined;) {
    joined = false
    for (let a = 0; a < n && !joined; a++)
      for (let b = a + 1; b < n; b++) {
        const A = 4 * a,
          B = 4 * b
        if (
          rects[A] > rects[B + 2] ||
          rects[B] > rects[A + 2] ||
          rects[A + 1] > rects[B + 3] ||
          rects[B + 1] > rects[A + 3]
        )
          continue
        rects[A] = Math.min(rects[A], rects[B])
        rects[A + 1] = Math.min(rects[A + 1], rects[B + 1])
        rects[A + 2] = Math.max(rects[A + 2], rects[B + 2])
        rects[A + 3] = Math.max(rects[A + 3], rects[B + 3])
        rects.copyWithin(B, 4 * (n - 1), 4 * n)
        n--
        joined = true
        break
      }
  }
  return n
}

/**
 * `map` brought level with the eye at `(x, z)` (the terrain's local metres), the objects of `set`
 * and the terrain's world `terrainWorld` (column-major), whose `_worldVersion` is `terrainVersion`:
 * a terrain moved draws every level anew; then the shapes that came, went or changed drawn again
 * about their boxes (`sendChanged`); then each level's window moved by whole texels so that the
 * eye's texel lies at its middle, the texels it brings in drawn and sent — a level moved a window
 * or more, or not filled, whole —, the block written once when an origin moved. Whether anything
 * was sent. An unchanged set and an eye within the texels it stood in send nothing.
 */
export function followUnderside(
  map: UndersideMap,
  x: number,
  z: number,
  set: UndersideSet,
  terrainWorld: ArrayLike<number>,
  terrainVersion: number,
) {
  const { origins, filled } = map,
    shapes = set.shapes
  if (terrainVersion !== map.terrainVersion) {
    map.terrainVersion = terrainVersion
    invertMatrix4(map.toLocal, terrainWorld)
    filled.fill(0)
    map.held = new Map()
    map.revision = -1
  }
  let sent = false
  if (set.revision !== map.revision) {
    takeSet(map, set)
    sent = sendChanged(map, shapes)
  }
  let moved = false
  for (let l = 0; l < UNDERSIDE_LEVELS; l++) {
    const s = UNDERSIDE_TEXEL * 2 ** l,
      nx = Math.floor(x / s) - HALF,
      nz = Math.floor(z / s) - HALF,
      ox = origins[2 * l],
      oz = origins[2 * l + 1]
    if (filled[l] && nx === ox && nz === oz) continue
    moved = true
    origins[2 * l] = nx
    origins[2 * l + 1] = nz
    if (!filled[l] || Math.abs(nx - ox) >= SIDE || Math.abs(nz - oz) >= SIDE)
      sendRegion(map, shapes, l, nx, nz, nx + SIDE, nz + SIDE)
    else {
      if (nx > ox) sendRegion(map, shapes, l, ox + SIDE, nz, nx + SIDE, nz + SIDE)
      else if (nx < ox) sendRegion(map, shapes, l, nx, nz, ox, nz + SIDE)
      const keptFrom = Math.max(nx, ox),
        keptTo = Math.min(nx, ox) + SIDE
      if (nz > oz) sendRegion(map, shapes, l, keptFrom, oz + SIDE, keptTo, nz + SIDE)
      else if (nz < oz) sendRegion(map, shapes, l, keptFrom, nz, keptTo, oz)
    }
    filled[l] = 1
  }
  if (moved) {
    const words = map.blockOrigins
    for (let l = 0; l < UNDERSIDE_LEVELS; l++) {
      words[4 * l] = origins[2 * l]
      words[4 * l + 1] = origins[2 * l + 1]
    }
    map.device.queue.writeBuffer(map.block, 0, map.blockWords)
  }
  return sent || moved
}
