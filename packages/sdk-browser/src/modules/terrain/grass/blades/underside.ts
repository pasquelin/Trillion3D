import { frameRecord } from '../../../../frame/frameRecord.ts'
import { boxTransform, BOX_VALUES } from '../../../../../../math/src/geometry/box.ts'
import { sameElements } from '../../../../../../math/src/matrix/matrixElements.ts'
import { wrap } from '../../../../../../math/src/scalar/reals.ts'
import { multiplyMatrix4 } from '../../../../../../math/src/matrix/matrix4.ts'
import { viewState } from '../../../../frame/backend/state/viewState.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { oncePerSharedDevice } from '../../../../gpu/core/deviceTenure.ts'
import {
  beginUnderside,
  createUndersideRaster,
  drawUnderside,
  endUnderside,
  undersideArea,
  type UndersideRaster,
  type UndersideShape,
} from './undersideRaster.ts'
import {
  UNDERSIDE_BLOCK,
  UNDERSIDE_BLOCK_BYTES,
  UNDERSIDE_BLOCK_SIDE,
  UNDERSIDE_EDGE,
  UNDERSIDE_LEVELS,
  UNDERSIDE_NONE,
  UNDERSIDE_SIDE,
  UNDERSIDE_TEXEL,
  undersideRank,
} from './undersideWgsl.ts'

/**
 * THE OBJECTS' UNDERSIDES AS THE BLADES OF A TERRAIN READ THEM, for one view: the map
 * `undersideWgsl.ts` reads, centred on the eye, drawn from below on the processor
 * (`undersideRaster.ts`) from the objects that clear the grass (`UndersideSet`), no copy of them
 * kept. Each level's texels are drawn and sent once as they enter its window — a step of the eye
 * the rows and columns it brings in alone, a jump past a level's window the level whole —, and
 * again where an object came, went, moved or changed its setting (a new set's shapes against the
 * last's): about its box then and now, widened by the texels its edge and its blocks read. The
 * drawing is spread over the images, the nearest the eye first, a millisecond an image
 * (`followUnderside`): what is not drawn yet reads as unknown, never as an object. An eye that
 * stands still over a set that did not change, nothing left to draw, draws nothing, sends nothing,
 * makes nothing.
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
  /** Whether each level's window was placed: its texels known, or forgotten and left to draw. */
  readonly filled: Uint8Array
  /** The texels left to draw (`drawPending`): a rectangle `[u0, v0, u1, v1)` a slot, empty where
   *  `u0 ≥ u1`, `SLOTS`² slots a level, a chunk `(cu, cv)` of `CHUNK`² texels in slot
   *  `(cu, cv)` modulo `SLOTS` — the chunk a slot holds in `chunks`. */
  readonly pending: Int32Array
  readonly chunks: Int32Array
  /** The chunk being drawn over several images: its level (-1 none), its texels, the shapes near
   *  it and their boxes as it began, and its raster, made at the first chunk. */
  drawing: number
  readonly drawRect: Int32Array
  /** The rectangles of the chunk's level whose objects went while it was drawn, `forgets` of them,
   *  four numbers each: forgotten again once it is drawn, which wrote what it read before. */
  readonly afterChunk: Int32Array
  forgets: number
  /** The chunks taken (`takeNearest`), and each pending slot's rank among them when last taken:
   *  one taken among the last `REDRAW_WAIT` waits while another does, so a chunk an object changes
   *  at each image starves none. */
  takes: number
  readonly takenAt: Int32Array
  /** The texels' sends to the device — blocks of a chunk drawn, of a region or a level forgotten,
   *  of a window moved or left —, one more each; `sends` as the image began (`followUnderside`);
   *  and the boxes in the terrain's local metres they cover since then, `[x0, z0, x1, z1]` each,
   *  the first `sentCount` of `sentBoxes` (`UNDERSIDE_SENT_BOXES` at most: past them, each joined
   *  to the one it grows least, `noteSent`), a level forgotten whole its window: what a reader of
   *  the map's blades, the shadows', holds its own against, and the boxes it draws again — apart,
   *  never one box over a slid window's four strips, nor over the windows a jump left and came to
   *  and the ground between them. */
  sends: number
  sentFrom: number
  readonly sentBoxes: Float64Array
  sentCount: number
  /** The image of its view `sentFrom` and `sentBoxes` are of (`followUnderside`'s `image`): a
   *  reader at another image reads none of them as its own. */
  sentImage: number
  readonly drawShapes: UndersideShape[]
  readonly drawBoxes: Float64Array[]
  raster: UndersideRaster | null
  /** The set last taken (`UndersideSet.revision`) and each of its shapes' box in the terrain's
   *  local metres along x and z, `[x0, z0, x1, z1]`, then each of its placements'. */
  revision: number
  held: Map<UndersideShape, Float64Array>
  /** The map `takeSet` fills next, the held one before: none made at a set. */
  spare: Map<UndersideShape, Float64Array>
  /** The terrain's world as last read (`_worldVersion`), and the world to its local metres. */
  terrainVersion: number
  /** The image of its view it was last followed at (`followUnderside`). */
  image: number
  readonly toLocal: Float64Array
  /** The block's words, written whole when an origin moved, its origins' words and its rise's
   *  (`UndersideBlock`) in them. */
  readonly blockWords: ArrayBuffer
  readonly blockOrigins: Int32Array
  readonly blockRise: Float32Array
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
  MOST_BOXES = 8,
  /** Texels a side of a chunk drawn at once (`drawPending`), and the slots a side of a level that
   *  hold them: a window meets `SIDE / CHUNK + 1` chunks a side. */
  CHUNK = 32,
  /** Chunks taken before a slot drawn is taken again while another waits (`takeNearest`): the
   *  four an object's rectangle may span at a level. */
  REDRAW_WAIT = 4,
  SLOTS = SIDE / CHUNK + 1

/** Milliseconds an image draws the undersides for at most, a chunk past them (`followUnderside`). */
export const UNDERSIDE_BUDGET_MS = 1

/** The boxes an image's sends are told by at most (`UndersideMap.sentBoxes`): a slid level sends its
 *  four strips and the regions it brings in, eight a level at most, the eight levels' 64, a chunk
 *  or two drawn besides. */
const UNDERSIDE_SENT_BOXES = 96
/** Texels the eye's may lie from a level's middle along an axis before its window follows. */
const UNDERSIDE_LAG = 1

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

/** A map's texture of `name` on `device`, `side` texels square, a layer a level. */
const mapTexture = (device: GPUDevice, name: string, format: GPUTextureFormat, side = SIDE) =>
  device.createTexture({
    label: `Trillion3D grass undersides ${name}`,
    size: { width: side, height: side, depthOrArrayLayers: UNDERSIDE_LEVELS },
    format,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  })

/** A map's textures and block on `device`, the block's words with its texel and rise, the blocks
 *  written at nothing, so no tile is cleared. */
function mapResources(device: GPUDevice) {
  const heights = mapTexture(device, 'heights', 'r32float'),
    edges = mapTexture(device, 'edges', 'r8snorm'),
    blocks = mapTexture(device, 'blocks', 'r32float', R)
  const block = device.createBuffer({
    label: 'Trillion3D grass undersides block',
    size: UNDERSIDE_BLOCK_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const blockWords = new ArrayBuffer(UNDERSIDE_BLOCK_BYTES),
    texel = new Float32Array(blockWords, 16 * UNDERSIDE_LEVELS, 4)
  texel[0] = UNDERSIDE_TEXEL
  texel[1] = 1
  // The heights and edges start at 0, unknown; the blocks at nothing, so no tile is cleared.
  const none = new Float32Array(R * R * UNDERSIDE_LEVELS).fill(UNDERSIDE_NONE)
  device.queue.writeTexture(
    { texture: blocks, origin: { x: 0, y: 0, z: 0 } },
    none,
    { offset: 0, bytesPerRow: 4 * R, rowsPerImage: R },
    { width: R, height: R, depthOrArrayLayers: UNDERSIDE_LEVELS },
  )
  return {
    ...{ heights, edges, blocks, block, blockWords },
    heightsView: heights.createView({ dimension: '2d-array' }),
    edgesView: edges.createView({ dimension: '2d-array' }),
    blocksView: blocks.createView({ dimension: '2d-array' }),
    blockOrigins: new Int32Array(blockWords, 0, 4 * UNDERSIDE_LEVELS),
    blockRise: texel.subarray(1, 2),
  }
}

/** A map on `device`, nothing drawn: the first eye draws it whole. */
function createMap(device: GPUDevice, auto: boolean): UndersideMap {
  const resources = mapResources(device)
  return {
    device,
    auto,
    heights: resources.heights,
    edges: resources.edges,
    blocks: resources.blocks,
    heightsView: resources.heightsView,
    edgesView: resources.edgesView,
    blocksView: resources.blocksView,
    block: resources.block,
    origins: new Int32Array(2 * UNDERSIDE_LEVELS),
    mirrorHeights: new Float32Array(UNDERSIDE_LEVELS * SIDE * SIDE),
    mirrorEdges: new Int8Array(UNDERSIDE_LEVELS * SIDE * SIDE),
    filled: new Uint8Array(UNDERSIDE_LEVELS),
    pending: new Int32Array(4 * UNDERSIDE_LEVELS * SLOTS * SLOTS),
    chunks: new Int32Array(2 * UNDERSIDE_LEVELS * SLOTS * SLOTS),
    drawing: -1,
    drawRect: new Int32Array(4),
    afterChunk: new Int32Array(4 * MOST_BOXES),
    forgets: 0,
    takes: 0,
    takenAt: new Int32Array(UNDERSIDE_LEVELS * SLOTS * SLOTS).fill(-REDRAW_WAIT - 1),
    sends: 0,
    sentFrom: 0,
    sentImage: NaN,
    sentBoxes: new Float64Array(4 * UNDERSIDE_SENT_BOXES),
    sentCount: 0,
    drawShapes: [],
    drawBoxes: [],
    raster: null,
    revision: -1,
    held: new Map(),
    spare: new Map(),
    terrainVersion: -1,
    image: NaN,
    toLocal: new Float64Array(16),
    blockWords: resources.blockWords,
    blockOrigins: resources.blockOrigins,
    blockRise: resources.blockRise,
  }
}

/**
 * The map of terrain `terrain` (any object that names it: its samples) for the view of `gpu` on
 * `device`, of the objects that clear in auto too (`auto`) or of the `clear` ones alone: made at
 * its first ask (2.7 MB on the device, 2.6 MB of mirror on the processor, nothing drawn; 1.2 MB of
 * raster at its first chunk), found again after — at no allocation —; those made on another device
 * are destroyed at once and made again.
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

/** The maps of `terrain` for the view of `gpu` that no variety reads any more let go, retired with
 *  the image that may still name them: the one of the objects that clear in auto too unless `auto`
 *  is read, the one of the `clear` ones alone unless `clear` is — no object of its set stands, or
 *  no variety clears by it. Whether any went; allocates nothing where none goes. */
export function releaseUndersideMapsUnread(
  terrain: object,
  gpu: { viewKey?: object },
  auto: boolean,
  clear: boolean,
) {
  const list = maps.get(gpu)?.get(terrain)
  if (!list) return false
  // Taken out in place, the kept keeping their order: no map is written back into the view's list.
  let gone = false
  for (let k = list.length - 1; k >= 0; k--) {
    const map = list[k]!
    if (map.auto ? auto : clear) continue
    retireMap(map)
    list.splice(k, 1)
    gone = true
  }
  return gone
}

/** Every map of the view of `gpu` let go (`PassSlotCode.releaseView`): whether it held any. */
export const releaseUndersideView = (gpu: { viewKey?: object }) => maps.release(gpu)

/** @internal The bytes the view of `gpu`'s maps hold. */
export function undersideBytes(gpu: { viewKey?: object }) {
  const terrains = maps.get(gpu)
  return terrains ? countOf(terrains) * UNDERSIDE_BYTES : 0
}

/** A map of nothing on `device`, one texel a level, whose windows hold no point: what the
 *  seeding binds where no variety clears, never drawn. A stand-in every session binds alike and
 *  none writes after it is made: made once in the device's tenure (`oncePerSharedDevice`), and
 *  destroyed at its end, not left on a session's handle for its close's sweep. */
export const noUnderside = oncePerSharedDevice((device: GPUDevice) => {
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
  new Float32Array(words, 16 * UNDERSIDE_LEVELS, 4).set([UNDERSIDE_TEXEL, 1])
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

/** The blocks' values a region sends (`sendBlocks`), `R`² at most. */
const blockStaging = new Float32Array(R * R)
/** Edges of nothing known, what a forgotten region sends (`forgetRegion`). */
const unknownEdges = new Int8Array(SIDE * SIDE)
/** Blocks of nothing, what a level forgotten whole sends. */
const noBlocks = new Float32Array(R * R).fill(UNDERSIDE_NONE)

/** The value of block `(bu, bv)` of level `l` from `map`'s mirror (`undersideWgsl.ts`): its
 *  texels' highest underside where every centre of it and of the ring about it is covered — known
 *  and inside, a centre the window does not hold taken as uncovered —, `UNDERSIDE_NONE`
 *  otherwise. */
function blockValue(map: UndersideMap, l: number, bu: number, bv: number) {
  const ox = map.origins[2 * l],
    oz = map.origins[2 * l + 1]
  let high = -Infinity
  for (let v = bv * BLOCK - 1; v <= (bv + 1) * BLOCK; v++)
    for (let u = bu * BLOCK - 1; u <= (bu + 1) * BLOCK; u++) {
      if (u < ox || v < oz || u >= ox + SIDE || v >= oz + SIDE) return UNDERSIDE_NONE
      const at = undersideRank(l, u, v)
      if (map.mirrorEdges[at] >= 0) return UNDERSIDE_NONE
      const inner =
        u >= bu * BLOCK && v >= bv * BLOCK && u < (bu + 1) * BLOCK && v < (bv + 1) * BLOCK
      if (inner && map.mirrorHeights[at] > high) high = map.mirrorHeights[at]
    }
  return high
}

/** The region `[u0, u1) × [v0, v1)` of level `l` clamped to its window (`clamped`): none where it
 *  holds no texel of it — or is not a number, a shape of no finite box. */
const clamped = new Int32Array(4)
function clampToWindow(
  map: UndersideMap,
  l: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
) {
  const ox = map.origins[2 * l],
    oz = map.origins[2 * l + 1]
  clamped[0] = Math.max(u0, ox)
  clamped[1] = Math.max(v0, oz)
  clamped[2] = Math.min(u1, ox + SIDE)
  clamped[3] = Math.min(v1, oz + SIDE)
  return u0 < u1 && v0 < v1 && clamped[0] < clamped[2] && clamped[1] < clamped[3]
}

/** `data` — `[u0, u1) × [v0, v1)` of level `l` laid `width` a row from `(u0, v0)`, `bytes` a
 *  texel — written into `texture`, `side` texels a side of its layer, cut where the layer wraps:
 *  four writes at most. */
function writeWrapped(
  map: UndersideMap,
  texture: GPUTexture,
  data: Float32Array<ArrayBuffer> | Int8Array<ArrayBuffer>,
  width: number,
  bytes: number,
  l: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  side = SIDE,
) {
  for (let v = v0; v < v1;) {
    const y = wrap(v, side),
      rows = Math.min(v1 - v, side - y)
    for (let u = u0; u < u1;) {
      const x = wrap(u, side),
        columns = Math.min(u1 - u, side - x),
        first = (v - v0) * width + (u - u0)
      // The texels written alone: the queue copies every byte it is handed.
      map.device.queue.writeTexture(
        { texture, origin: { x, y, z: l } },
        data.subarray(first, first + (rows - 1) * width + columns),
        { offset: 0, bytesPerRow: bytes * width, rowsPerImage: rows },
        { width: columns, height: rows, depthOrArrayLayers: 1 },
      )
      u += columns
    }
    v += rows
  }
}

/** The blocks of level `l` whose texels or ring `[u0, u1) × [v0, v1)` holds — within the window's
 *  — found again from the mirror and sent. */
function sendBlocks(map: UndersideMap, l: number, u0: number, v0: number, u1: number, v1: number) {
  noteSent(map, l, u0, v0, u1, v1)
  const ox = map.origins[2 * l],
    oz = map.origins[2 * l + 1]
  const bu0 = Math.max(Math.floor((u0 - 1) / BLOCK), Math.floor(ox / BLOCK)),
    bv0 = Math.max(Math.floor((v0 - 1) / BLOCK), Math.floor(oz / BLOCK)),
    bu1 = Math.min(Math.floor(u1 / BLOCK), Math.floor((ox + SIDE - 1) / BLOCK)),
    bv1 = Math.min(Math.floor(v1 / BLOCK), Math.floor((oz + SIDE - 1) / BLOCK)),
    across = bu1 - bu0 + 1,
    down = bv1 - bv0 + 1
  for (let b = 0; b < down; b++)
    for (let a = 0; a < across; a++)
      blockStaging[b * across + a] = blockValue(map, l, bu0 + a, bv0 + b)
  writeWrapped(map, map.blocks, blockStaging, across, 4, l, bu0, bv0, bu1 + 1, bv1 + 1, R)
}

/** The chunk `[u0, u1) × [v0, v1)` of level `l`, within its window, begun (`beginUnderside`):
 *  the shapes whose box comes near it kept with their boxes, drawn over the next calls
 *  (`drawUnderside`). None where the window holds none of it. */
function beginChunk(
  map: UndersideMap,
  set: UndersideSet,
  l: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
) {
  if (!clampToWindow(map, l, u0, v0, u1, v1)) return
  map.drawRect.set(clamped)
  u0 = clamped[0]
  v0 = clamped[1]
  u1 = clamped[2]
  v1 = clamped[3]
  const s = UNDERSIDE_TEXEL * 2 ** l,
    reach = (SPREAD + 2) * s,
    x0 = u0 * s - reach,
    z0 = v0 * s - reach,
    x1 = u1 * s + reach,
    z1 = v1 * s + reach
  const { drawShapes, drawBoxes } = map
  drawShapes.length = 0
  drawBoxes.length = 0
  for (const shape of set.shapes) {
    const held = map.held.get(shape)
    if (!held || held[2] < x0 || held[0] > x1 || held[3] < z0 || held[1] > z1) continue
    drawShapes.push(shape)
    drawBoxes.push(held)
  }
  beginUnderside((map.raster ??= createUndersideRaster()), s, u0, v0, u1, v1)
  map.drawing = l
}

/** The chunk being drawn, drawn whole, answered (`endUnderside`) into the map's mirror and sent;
 *  then the blocks whose value its texels weigh in. */
function endChunk(map: UndersideMap) {
  const l = map.drawing,
    r = map.drawRect,
    u0 = r[0],
    v0 = r[1],
    u1 = r[2],
    v1 = r[3]
  map.drawing = -1
  endUnderside(map.raster!)
  const area = undersideArea
  for (let y = 0; y < area.depth; y++)
    for (let x = 0; x < area.width; x++) {
      const at = undersideRank(l, u0 + x, v0 + y),
        from = y * area.width + x
      map.mirrorHeights[at] = area.heights[from]
      map.mirrorEdges[at] = area.edges[from]
    }
  writeWrapped(map, map.heights, area.heights, area.width, 4, l, u0, v0, u1, v1)
  writeWrapped(map, map.edges, area.edges, area.width, 1, l, u0, v0, u1, v1)
  sendBlocks(map, l, u0, v0, u1, v1)
  map.drawShapes.length = 0
  map.drawBoxes.length = 0
  // What went while it was drawn: forgotten again, left to draw.
  const after = map.afterChunk
  for (let k = 0; k < map.forgets; k++)
    forgetRegion(map, l, after[4 * k], after[4 * k + 1], after[4 * k + 2], after[4 * k + 3])
  map.forgets = 0
}

/** The chunk being drawn given up — what it read changed, or the window left it —, its texels left
 *  to draw again. */
function abandonChunk(map: UndersideMap) {
  const l = map.drawing
  if (l < 0) return
  map.drawing = -1
  map.drawShapes.length = 0
  map.drawBoxes.length = 0
  map.forgets = 0
  const r = map.drawRect
  markPending(map, l, r[0], r[1], r[2], r[3])
}

/** Whether `[u0, u1) × [v0, v1)` of level `l` meets the chunk being drawn or the texels it reads
 *  about it. */
function meetsChunk(map: UndersideMap, l: number, u0: number, v0: number, u1: number, v1: number) {
  const r = map.drawRect,
    m = SPREAD + 2
  return map.drawing === l && u0 < r[2] + m && u1 > r[0] - m && v0 < r[3] + m && v1 > r[1] - m
}

/** The texels of level `l` over `[u0, u1) × [v0, v1)`, within its window, forgotten — their
 *  edges 0, unknown: the blades there read the next level that knows them — and sent, with the
 *  blocks they weigh in; at once, where what they hold may no longer be so. */
function forgetRegion(
  map: UndersideMap,
  l: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
) {
  if (!clampToWindow(map, l, u0, v0, u1, v1)) return
  u0 = clamped[0]
  v0 = clamped[1]
  u1 = clamped[2]
  v1 = clamped[3]
  for (let v = v0; v < v1; v++)
    for (let u = u0; u < u1; u++) map.mirrorEdges[undersideRank(l, u, v)] = 0
  writeWrapped(map, map.edges, unknownEdges, u1 - u0, 1, l, u0, v0, u1, v1)
  sendBlocks(map, l, u0, v0, u1, v1)
}

/** Level `l` forgotten whole — a jump past its window, a terrain moved —, in two writes. */
function forgetLevel(map: UndersideMap, l: number) {
  const ox = map.origins[2 * l]!,
    oz = map.origins[2 * l + 1]!
  noteSent(map, l, ox, oz, ox + SIDE, oz + SIDE)
  map.mirrorEdges.fill(0, l * SIDE * SIDE, (l + 1) * SIDE * SIDE)
  const queue = map.device.queue
  queue.writeTexture(
    { texture: map.edges, origin: { x: 0, y: 0, z: l } },
    unknownEdges,
    { offset: 0, bytesPerRow: SIDE, rowsPerImage: SIDE },
    { width: SIDE, height: SIDE, depthOrArrayLayers: 1 },
  )
  queue.writeTexture(
    { texture: map.blocks, origin: { x: 0, y: 0, z: l } },
    noBlocks,
    { offset: 0, bytesPerRow: 4 * R, rowsPerImage: R },
    { width: R, height: R, depthOrArrayLayers: 1 },
  )
}

/** The texels of level `l` over `[u0, u1) × [v0, v1)` left to draw (`drawPending`): each chunk of
 *  `CHUNK`² texels it meets holds the union of what it was asked, within its window. */
function markPending(map: UndersideMap, l: number, u0: number, v0: number, u1: number, v1: number) {
  if (!clampToWindow(map, l, u0, v0, u1, v1)) return
  u0 = clamped[0]
  v0 = clamped[1]
  u1 = clamped[2]
  v1 = clamped[3]
  const { pending, chunks } = map
  for (let cv = Math.floor(v0 / CHUNK); cv * CHUNK < v1; cv++)
    for (let cu = Math.floor(u0 / CHUNK); cu * CHUNK < u1; cu++) {
      const slot = l * SLOTS * SLOTS + wrap(cv, SLOTS) * SLOTS + wrap(cu, SLOTS),
        p = 4 * slot,
        a = Math.max(u0, cu * CHUNK),
        b = Math.max(v0, cv * CHUNK),
        c = Math.min(u1, (cu + 1) * CHUNK),
        d = Math.min(v1, (cv + 1) * CHUNK)
      if (pending[p] < pending[p + 2] && chunks[2 * slot] === cu && chunks[2 * slot + 1] === cv) {
        pending[p] = Math.min(pending[p], a)
        pending[p + 1] = Math.min(pending[p + 1], b)
        pending[p + 2] = Math.max(pending[p + 2], c)
        pending[p + 3] = Math.max(pending[p + 3], d)
      } else {
        // An empty slot, or a chunk the window left whose place this one takes.
        chunks[2 * slot] = cu
        chunks[2 * slot + 1] = cv
        pending[p] = a
        pending[p + 1] = b
        pending[p + 2] = c
        pending[p + 3] = d
      }
    }
}

/** Whether `map` holds texels left to draw (`drawPending`): a view that is not drawn again at
 *  each image keeps drawing while it does. */
export function undersidePending(map: UndersideMap) {
  if (map.drawing >= 0) return true
  const { pending } = map
  for (let p = 0; p < pending.length; p += 4) if (pending[p] < pending[p + 2]) return true
  return false
}

/** The chunk left to draw to begin next (`drawPending`): the finest level's, the nearest the eye
 *  at `(x, z)` its window holds; taken out of the pending. False where none is left. A chunk the
 *  window left is dropped. */
function takeNearest(map: UndersideMap, x: number, z: number, set: UndersideSet) {
  // The finest level that holds texels left to draw first; within it, the slots drawn among the
  // last `REDRAW_WAIT` wait their turn while another is left: an object changed at each image
  // marks its own again at each, and would starve every other.
  for (let l = 0; l < UNDERSIDE_LEVELS; l++)
    if (takeFrom(map, l, x, z, set, true) || takeFrom(map, l, x, z, set, false)) return true
  return false
}

/** The nearest slot of level `l` left to draw begun (`beginChunk`), none taken among the last
 *  `REDRAW_WAIT` where `fair`; a slot the window left dropped. Whether one was. */
function takeFrom(
  map: UndersideMap,
  l: number,
  x: number,
  z: number,
  set: UndersideSet,
  fair: boolean,
) {
  const { pending, takenAt } = map
  let best = -1,
    nearest = Infinity
  for (let slot = l * SLOTS * SLOTS; slot < (l + 1) * SLOTS * SLOTS; slot++) {
    const p = 4 * slot
    if (pending[p] >= pending[p + 2]) continue
    if (fair && map.takes - takenAt[slot]! <= REDRAW_WAIT) continue
    if (!clampToWindow(map, l, pending[p], pending[p + 1], pending[p + 2], pending[p + 3])) {
      pending[p + 2] = pending[p]
      continue
    }
    const s = UNDERSIDE_TEXEL * 2 ** l,
      dx = Math.max(clamped[0] * s - x, 0, x - clamped[2] * s),
      dz = Math.max(clamped[1] * s - z, 0, z - clamped[3] * s),
      d = dx * dx + dz * dz
    if (d < nearest) {
      nearest = d
      best = slot
    }
  }
  if (best < 0) return false
  takenAt[best] = ++map.takes
  const p = 4 * best,
    u0 = pending[p]
  pending[p] = pending[p + 2]
  beginChunk(map, set, l, u0, pending[p + 1], pending[p + 2], pending[p + 3])
  return true
}

/**
 * What is left to draw drawn for `budget` milliseconds: the chunk being drawn carried on
 * (`drawUnderside`), then the next nearest (`takeNearest`) — the finest level's first, so that a
 * point a level forgot is never left to a coarser one's outline, drawn anew but rounder —, each
 * answered and sent once drawn whole. Some triangles are drawn at each call. Whether any chunk was
 * sent.
 */
function drawPending(map: UndersideMap, x: number, z: number, set: UndersideSet, budget: number) {
  const deadline = performance.now() + budget
  let sent = false
  for (;;) {
    if (map.drawing < 0 && !takeNearest(map, x, z, set)) return sent
    if (map.drawing < 0) continue
    if (!drawUnderside(map.raster!, map.drawShapes, map.drawBoxes, map.toLocal, deadline))
      return sent
    endChunk(map)
    sent = true
    if (performance.now() >= deadline) return sent
  }
}

/** The box of `shape` in the terrain's local metres along x and z over its placements,
 *  `[x0, z0, x1, z1]`, then each placement's. */
const placed = new Float64Array(16),
  box = new Float64Array(BOX_VALUES)
function localBoxesOf(map: UndersideMap, shape: UndersideShape) {
  const out = new Float64Array(4 + 4 * shape.count)
  out.set([Infinity, Infinity, -Infinity, -Infinity])
  for (let p = 0; p < shape.count; p++) {
    multiplyMatrix4(placed, map.toLocal, shape.placements.subarray(16 * p, 16 * p + 16))
    boxTransform(box, 0, shape.box, 0, placed)
    const q = 4 + 4 * p
    out[q] = box[0]
    out[q + 1] = box[2]
    out[q + 2] = box[3]
    out[q + 3] = box[5]
    out[0] = Math.min(out[0], box[0])
    out[1] = Math.min(out[1], box[2])
    out[2] = Math.max(out[2], box[3])
    out[3] = Math.max(out[3], box[5])
  }
  return out
}

/** The boxes of the shapes that came (`cameCount`) and went (`goneCount`) since the map's last
 *  set, in the terrain's local metres (made once, grown as asked); `NO_BOX` in each once taken
 *  (`takeChanged`), so that a shape gone holds none of its boxes after. */
const came: Float64Array[] = frameRecord([]),
  gone: Float64Array[] = frameRecord([]),
  NO_BOX = new Float64Array(0)
let cameCount = 0,
  goneCount = 0

/** `set`'s shapes against those `map` holds: each that came or went names its box; the held
 *  shapes become `set`'s. */
function takeSet(map: UndersideMap, set: UndersideSet) {
  cameCount = 0
  goneCount = 0
  const next = map.spare,
    shapes = set.shapes
  next.clear()
  for (let k = 0; k < shapes.length; k++) {
    const shape = shapes[k]
    let held = map.held.get(shape)
    if (!held) came[cameCount++] = held = localBoxesOf(map, shape)
    next.set(shape, held)
  }
  map.held.forEach(noteGone, next)
  map.spare = map.held
  map.held = next
  // The shapes that went held no longer: their boxes are in `gone` for this call alone.
  map.spare.clear()
  map.revision = set.revision
}

/** A held shape the shapes `takeSet` keeps (`this`) do not names its box as gone. */
function noteGone(
  this: Map<UndersideShape, Float64Array>,
  held: Float64Array,
  shape: UndersideShape,
) {
  if (!this.has(shape)) gone[goneCount++] = held
}

/** The texel rectangles of a level about `count` boxes of `boxes` (`rects`): each widened by
 *  `SPREAD` texels of `s` metres, past `MOST_BOXES` their union once, those that meet joined. A box
 *  not finite — a page's mesh of a NaN vertex, a placement of NaN — is passed over: it would join
 *  and bound every other's rectangle to NaN, and their texels would never be drawn again. */
function rectsAbout(boxes: Float64Array[], count: number, s: number) {
  if (count > MOST_BOXES) {
    let x0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      z1 = -Infinity
    for (let k = 0; k < count; k++) {
      const b = boxes[k]
      if (!finiteBox(b)) continue
      x0 = Math.min(x0, b[0])
      z0 = Math.min(z0, b[1])
      x1 = Math.max(x1, b[2])
      z1 = Math.max(z1, b[3])
    }
    if (!(x0 <= x1)) return 0
    rectAbout(0, x0, z0, x1, z1, s)
    return 1
  }
  let n = 0
  for (let k = 0; k < count; k++) {
    const b = boxes[k]
    if (finiteBox(b)) rectAbout(n++, b[0], b[1], b[2], b[3], s)
  }
  return mergeRects(n)
}

/** Whether a box `[x0, z0, x1, z1]` has every bound finite. */
const finiteBox = (b: Float64Array) =>
  Number.isFinite(b[0]) && Number.isFinite(b[1]) && Number.isFinite(b[2]) && Number.isFinite(b[3])

/** Rectangle `n` of `rects`: the texels of `s` metres about `[x0, x1] × [z0, z1]`, widened by
 *  `SPREAD`. */
function rectAbout(n: number, x0: number, z0: number, x1: number, z1: number, s: number) {
  rects[4 * n] = Math.floor(x0 / s) - SPREAD
  rects[4 * n + 1] = Math.floor(z0 / s) - SPREAD
  rects[4 * n + 2] = Math.floor(x1 / s) + 1 + SPREAD
  rects[4 * n + 3] = Math.floor(z1 / s) + 1 + SPREAD
}

/** About the shapes that came and went, at each filled level: the texels about where one stood
 *  forgotten at once — what they hold of it is no longer so —, and every texel about either left
 *  to draw (`markPending`). Where one comes, the texels keep what they hold until drawn: the grass
 *  under it shown a moment, never a hole where nothing stands. */
function takeChanged(map: UndersideMap) {
  for (let l = 0; l < UNDERSIDE_LEVELS; l++) {
    if (!map.filled[l]) continue
    const s = UNDERSIDE_TEXEL * 2 ** l
    redrawAbout(map, l, rectsAbout(gone, goneCount, s), true)
    redrawAbout(map, l, rectsAbout(came, cameCount, s), false)
  }
  came.fill(NO_BOX, 0, cameCount)
  gone.fill(NO_BOX, 0, goneCount)
}

/** The first `n` rectangles of `rects` at level `l` left to draw, and forgotten at once where
 *  `forget`. The chunk being drawn goes on — given up, one an object changes at each image would
 *  never end —: a rectangle it meets is drawn again after it, and one forgotten forgotten again once
 *  it is drawn (`afterChunk`), the chunk given up only past `MOST_BOXES` of those. */
function redrawAbout(map: UndersideMap, l: number, n: number, forget: boolean) {
  for (let k = n; k-- > 0;) {
    const a = rects[4 * k],
      b = rects[4 * k + 1],
      c = rects[4 * k + 2],
      d = rects[4 * k + 3]
    if (forget) {
      if (meetsChunk(map, l, a, b, c, d)) {
        if (map.forgets < MOST_BOXES)
          map.afterChunk.set(rects.subarray(4 * k, 4 * k + 4), 4 * map.forgets++)
        else abandonChunk(map)
      }
      forgetRegion(map, l, a, b, c, d)
    }
    markPending(map, l, a, b, c, d)
  }
}

/** The texel rectangles of a level (`rectsAbout`), four numbers each. */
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

/** A terrain's frame at this image as the blades read it (`bladesFrame.ts`, `TerrainFrame`): its
 *  world's inverse, column-major, and the least scale of its axes (`BladeSpace.least`). */
export interface UndersideTerrain {
  readonly inverse: ArrayLike<number>
  readonly space: { readonly least: number }
}

/** The texels a window brought in over `[u0, u1) × [v0, v1)` of level `l`: forgotten, and left
 *  to draw. */
function enterRegion(map: UndersideMap, l: number, u0: number, v0: number, u1: number, v1: number) {
  forgetRegion(map, l, u0, v0, u1, v1)
  markPending(map, l, u0, v0, u1, v1)
}

/**
 * `map` brought level with the eye `eye` (the terrain's local metres, x at 0, z at 2), the objects
 * of `set` and the terrain's frame `terrain`, whose world's `_worldVersion` is `terrainVersion`;
 * once an image `image` of its view — whichever varieties read it, its budget spent once —, every
 * call where none is given. What it knows is never wrong, only late:
 *  - a terrain moved forgets every level, its rise written again — the local metres up a blade
 *    standing up in the world rises by for each of its height's metres, told in the least scale's
 *    metres (`localBlades`): the least scale times the inverse's y of y;
 *  - the shapes that came and went since its last set: the texels about where one stood forgotten
 *    at once, those about either left to draw (`takeChanged`);
 *  - each level's window follows the eye by whole texels, once the eye's texel lies more than
 *    `UNDERSIDE_LAG` texels from its middle along an axis — an eye shaking about a texel's border
 *    moves no window, so a point near one is read at the same level from one image to the next —;
 *    the texels it brings in forgotten and left to draw, a level moved a window or more, or not
 *    filled, whole; the block written once when an origin moved;
 *  - then what is left to draw is drawn nearest the eye first (`drawPending`) until `budget`
 *    milliseconds went by (`UNDERSIDE_BUDGET_MS`), the rest at the next images
 *    (`undersidePending`).
 * A texel forgotten or not drawn yet reads as unknown: a blade there reads the next level that
 * knows it, or none — the grass shown a moment under an object that came, never a hole where none
 * stands. Whether anything was sent. An unchanged set, an eye within its windows' lag and nothing
 * left to draw send nothing.
 */
export function followUnderside(
  map: UndersideMap,
  eye: ArrayLike<number>,
  set: UndersideSet,
  terrain: UndersideTerrain,
  terrainVersion: number,
  budget = UNDERSIDE_BUDGET_MS,
  image = NaN,
) {
  if (image === map.image) return false
  map.image = image
  // An image's sends begin: none yet, no box.
  map.sentFrom = map.sends
  map.sentCount = 0
  map.sentImage = image
  let moved = followTerrain(map, terrain, terrainVersion)
  let sent = false
  if (set.revision !== map.revision) {
    takeSet(map, set)
    takeChanged(map)
    sent = goneCount > 0
  }
  for (let l = 0; l < UNDERSIDE_LEVELS; l++) if (followLevel(map, l, eye)) moved = true
  if (moved) sendOrigins(map)
  const drew = drawPending(map, eye[0]!, eye[2]!, set, budget)
  return sent || moved || drew
}

/** `map` brought level with the terrain's frame `terrain`, whose world's `_worldVersion` is
 *  `terrainVersion`: every level forgotten and its rise written again where the frame moved —
 *  whether it did. */
function followTerrain(map: UndersideMap, terrain: UndersideTerrain, terrainVersion: number) {
  let moved = false
  // A version moved at the same matrix — a pose written again, a parent worked again — moves no
  // texel: the levels are forgotten where the terrain's frame did move alone.
  if (
    terrainVersion !== map.terrainVersion &&
    !(map.terrainVersion >= 0 && sameElements(map.toLocal, terrain.inverse))
  ) {
    const filled = map.filled
    map.toLocal.set(terrain.inverse)
    map.blockRise[0] = terrain.space.least * map.toLocal[5]!
    for (let l = 0; l < UNDERSIDE_LEVELS; l++) if (filled[l]) forgetLevel(map, l)
    filled.fill(0)
    // The chunk under way given up, what went while it drew with it: read in the old frame.
    abandonChunk(map)
    map.pending.fill(0)
    map.held.clear()
    map.spare.clear()
    map.revision = -1
    moved = true
  }
  map.terrainVersion = terrainVersion
  return moved
}

/** Level `l`'s window of `map` following the eye `eye` by whole texels past `UNDERSIDE_LAG`, the
 *  texels it brings in forgotten and left to draw: whether it moved. */
function followLevel(map: UndersideMap, l: number, eye: ArrayLike<number>) {
  const { origins, filled } = map
  const s = UNDERSIDE_TEXEL * 2 ** l,
    ox = origins[2 * l],
    oz = origins[2 * l + 1],
    tx = Math.floor(eye[0]! / s) - HALF,
    tz = Math.floor(eye[2]! / s) - HALF,
    nx = filled[l] && Math.abs(tx - ox) <= UNDERSIDE_LAG ? ox : tx,
    nz = filled[l] && Math.abs(tz - oz) <= UNDERSIDE_LAG ? oz : tz
  if (filled[l] && nx === ox && nz === oz) return false
  origins[2 * l] = nx
  origins[2 * l + 1] = nz
  // A chunk being drawn the window no longer holds whole would write the texels brought in.
  const r = map.drawRect
  if (
    map.drawing === l &&
    (r[0] < nx || r[1] < nz || r[2] > nx + SIDE || r[3] > nz + SIDE || !filled[l])
  )
    abandonChunk(map)
  if (!filled[l] || Math.abs(nx - ox) >= SIDE || Math.abs(nz - oz) >= SIDE) {
    if (filled[l]) {
      // The window left forgotten with the one come: both read anew, each its own box, never
      // the ground between them.
      noteSent(map, l, ox, oz, ox + SIDE, oz + SIDE)
      forgetLevel(map, l)
    }
    markPending(map, l, nx, nz, nx + SIDE, nz + SIDE)
  } else slideLevel(map, l, ox, oz, nx, nz)
  filled[l] = 1
  return true
}

/** Level `l`'s window of `map` slid from origin `(ox, oz)` to `(nx, nz)`, less than a window: the
 *  texels brought in forgotten and left to draw, the blocks along its edges sent again. */
function slideLevel(map: UndersideMap, l: number, ox: number, oz: number, nx: number, nz: number) {
  // The texels brought in hold those the window left, toric: forgotten before they are read.
  if (nx > ox) enterRegion(map, l, ox + SIDE, nz, nx + SIDE, nz + SIDE)
  else if (nx < ox) enterRegion(map, l, nx, nz, ox, nz + SIDE)
  const keptFrom = Math.max(nx, ox),
    keptTo = Math.min(nx, ox) + SIDE
  if (nz > oz) enterRegion(map, l, keptFrom, oz + SIDE, keptTo, nz + SIDE)
  else if (nz < oz) enterRegion(map, l, keptFrom, nz, keptTo, oz)
  // A block whose ring the window no longer holds clears no tile: those along its edges
  // found again.
  sendBlocks(map, l, nx, nz, nx + 1, nz + SIDE)
  sendBlocks(map, l, nx + SIDE - 1, nz, nx + SIDE, nz + SIDE)
  sendBlocks(map, l, nx, nz, nx + SIDE, nz + 1)
  sendBlocks(map, l, nx, nz + SIDE - 1, nx + SIDE, nz + SIDE)
}

/** `map`'s block written with its levels' origins, once one moved. */
function sendOrigins(map: UndersideMap) {
  const words = map.blockOrigins,
    origins = map.origins
  for (let l = 0; l < UNDERSIDE_LEVELS; l++) {
    words[4 * l] = origins[2 * l]
    words[4 * l + 1] = origins[2 * l + 1]
  }
  map.device.queue.writeBuffer(map.block, 0, map.blockWords)
}

/** What `map` sent of level `l`'s texels `[u0, u1) × [v0, v1)`: one more send, its box one more of
 *  the image's (`UndersideMap.sentBoxes`); the list full, joined to the box it grows least. A blade
 *  reads the two texels' centres about it, so the box reaches half a texel past the texels: those
 *  of `[u0, u1)` change the blades over `[(u0 − ½)·s, (u1 + ½)·s)`. */
function noteSent(map: UndersideMap, l: number, u0: number, v0: number, u1: number, v1: number) {
  const s = UNDERSIDE_TEXEL * 2 ** l,
    boxes = map.sentBoxes
  map.sends++
  const x0 = (u0 - 0.5) * s,
    z0 = (v0 - 0.5) * s,
    x1 = (u1 + 0.5) * s,
    z1 = (v1 + 0.5) * s
  let at = map.sentCount
  if (at < UNDERSIDE_SENT_BOXES) {
    map.sentCount++
    boxes[4 * at] = x0
    boxes[4 * at + 1] = z0
    boxes[4 * at + 2] = x1
    boxes[4 * at + 3] = z1
    return
  }
  // Full: the box whose area grows least joined to it.
  let least = Infinity
  for (let k = 0; k < UNDERSIDE_SENT_BOXES; k++) {
    const a = boxes[4 * k]!,
      b = boxes[4 * k + 1]!,
      c = boxes[4 * k + 2]!,
      d = boxes[4 * k + 3]!
    const grown =
      (Math.max(c, x1) - Math.min(a, x0)) * (Math.max(d, z1) - Math.min(b, z0)) - (c - a) * (d - b)
    if (grown < least) {
      least = grown
      at = k
    }
  }
  boxes[4 * at] = Math.min(boxes[4 * at]!, x0)
  boxes[4 * at + 1] = Math.min(boxes[4 * at + 1]!, z0)
  boxes[4 * at + 2] = Math.max(boxes[4 * at + 2]!, x1)
  boxes[4 * at + 3] = Math.max(boxes[4 * at + 3]!, z1)
}
