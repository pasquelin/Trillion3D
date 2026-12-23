/**
 * A LIST OF BOXES THAT KEEPS TO ITS ROOM: apart while they fit, else joined by zones, the cells of a grid
 * widened until its zones fit. The frame's boxes of the finer groups that came in (`finerBoxes.ts`) and
 * the zones a model's placements are kept in (`finerZones.ts`) are two of them.
 */
import { boxEmpty, boxUnion } from '../../../../../math/src/geometry/box.ts'
import { length3 } from '../../../../../math/src/vector/vector.ts'

/** What a box says of its clusters: all move; finer shapes that reach out of the coarser ones. */
const MOVING = 1,
  REACH = 2
/** An error every map shows. */
export const ANY_ERROR = 1e30

/** The cells a grid counts each way from the origin along an axis: a key of three is a small integer, which
 *  a forest looks up once a tree. */
const CELLS = 1 << 9

/** The cell of side `side` the centre of `box` lies in along axis `a`. */
const cellAlong = (box: ArrayLike<number>, a: number, side: number) =>
  Math.floor((box[a] + box[3 + a]) / 2 / side) + CELLS

/** The key of the cell of side `side` the centre of the flat box `box` lies in; -1 past the grid. */
function cellOf(box: ArrayLike<number>, side: number) {
  const x = cellAlong(box, 0, side),
    y = cellAlong(box, 1, side),
    z = cellAlong(box, 2, side)
  if (!(x >= 0 && y >= 0 && z >= 0 && x < 2 * CELLS && y < 2 * CELLS && z < 2 * CELLS)) return -1
  return (x * 2 * CELLS + y) * 2 * CELLS + z
}

/** What the list holds, shared by the functions below and the object `createFinerList` returns. */
interface FinerStore {
  readonly capacity: number
  count: number
  /** The side of a zone's cell (0: none yet), and the box of each cell. */
  side: number
  readonly zones: Map<number, number>
  readonly boxes: Float64Array
  /** Of each box: its error, the radius it is judged in, and the boxes joined in it. */
  readonly facts: Float64Array
  readonly flags: Uint8Array
  /** The box and the facts `widen` moves. */
  readonly held: Float64Array
  readonly heldFacts: Float64Array
}

/** The flat box `b` and its facts `f` joined to box `k`, a new one where it is the count; whether it is new or grew. */
function grow(
  store: FinerStore,
  k: number,
  b: ArrayLike<number>,
  f: ArrayLike<number>,
  flag: number,
) {
  const { boxes, facts, flags } = store,
    o = k * 6
  let grew = k === store.count
  if (grew) {
    store.count++
    boxEmpty(boxes, o)
    facts.fill(0, k * 3, k * 3 + 3)
    flags[k] = MOVING
  }
  for (let a = 0; a < 3; a++) grew ||= b[a] < boxes[o + a] || b[3 + a] > boxes[o + 3 + a]
  boxUnion(boxes, o, b[0], b[1], b[2], b[3], b[4], b[5])
  facts[k * 3] = Math.max(facts[k * 3], f[0])
  facts[k * 3 + 1] = Math.max(facts[k * 3 + 1], f[1])
  facts[k * 3 + 2] += f[2]
  flags[k] = (flags[k] & flag & MOVING) | ((flags[k] | flag) & REACH)
  return grew
}

/** The zones made twice as wide, each box joined to the first of its zone. */
function widen(store: FinerStore) {
  const { zones, boxes, facts, flags, held, heldFacts, count } = store
  store.side *= 2
  zones.clear()
  store.count = 0
  for (let k = 0; k < count; k++) {
    held.set(boxes.subarray(k * 6, k * 6 + 6))
    heldFacts.set(facts.subarray(k * 3, k * 3 + 3))
    const cell = cellOf(held, store.side),
      to = zones.get(cell) ?? store.count
    zones.set(cell, to)
    grow(store, to, held, heldFacts, flags[k])
  }
}

/** The rank the flat box `box` takes: that of its zone's, else a new one, the zones widened until the grid
 *  holds it and the list has a place. */
function zoneOf(store: FinerStore, box: ArrayLike<number>) {
  const { zones } = store
  let cell = cellOf(box, store.side)
  // A box that is not finite lies in no cell, however wide.
  const finite = cell >= 0 || Number.isFinite(box[0] + box[1] + box[2] + box[3] + box[4] + box[5])
  for (; finite && cell < 0; cell = cellOf(box, store.side)) widen(store)
  const held = zones.get(cell)
  if (held !== undefined) return held
  for (; store.count === store.capacity; cell = cellOf(box, store.side)) widen(store)
  const k = zones.get(cell) ?? store.count
  zones.set(cell, k)
  return k
}

/** The bytes the arrays of a list of `capacity` boxes take. */
export const finerListBytes = (capacity: number) => capacity * (9 * 8 + 1)

/** A list of `capacity` boxes at most, read then emptied (`settled`). */
export function createFinerList(capacity: number) {
  const store: FinerStore = {
    ...{ capacity, count: 0, side: 0, zones: new Map() },
    boxes: new Float64Array(capacity * 6),
    facts: new Float64Array(capacity * 3),
    flags: new Uint8Array(capacity),
    ...{ held: new Float64Array(6), heldFacts: new Float64Array(3) },
  }
  const { boxes, facts, flags } = store,
    entered = new Float64Array(3)
  const read = {
    ...{ min: boxes.subarray(0, 3), max: boxes.subarray(3, 6) },
    ...{ moving: false, reach: false, error: 0, radius: 0 },
  }
  const list = {
    /** Whether arrivals are still named that a later frame tells (`shadowsFollowFiner`): a view that
     *  stands still is drawn till none is. */
    owed: false,
    count: () => store.count,
    /** The flat box `box` entered: its error over the maps' tolerance, judged within `radius` of its
     *  centre; its casters all `moving`; the finer shapes that `reach` out of the coarser. Apart, or joined
     *  `byZone` to those of its zone: a cell of a grid as fine as the list holds.
     *  Whether a box is new or grew. */
    enter(box: Float64Array, { error, radius, moving, reach, byZone }: FinerFacts) {
      entered[0] = Math.min(error, ANY_ERROR)
      entered[1] = radius
      entered[2] = 1
      store.side ||= Math.max(1, box[3] - box[0], box[4] - box[1], box[5] - box[2])
      if (!byZone) while (store.count === capacity) widen(store)
      const k = byZone ? zoneOf(store, box) : store.count
      return grow(store, k, box, entered, (moving ? MOVING : 0) | (reach ? REACH : 0))
    },
    /** Box `k`: its bounds, and its facts as `enter` took them. */
    read(k: number) {
      const min = (read.min = boxes.subarray(k * 6, k * 6 + 3)),
        max = (read.max = boxes.subarray(k * 6 + 3, k * 6 + 6))
      read.moving = (flags[k] & MOVING) !== 0
      read.reach = (flags[k] & REACH) !== 0
      read.error = facts[k * 3]
      // A radius is about the centre of the box joined, which lies in this one.
      const across = length3(max[0] - min[0], max[1] - min[1], max[2] - min[2])
      read.radius = facts[k * 3 + 1] + (facts[k * 3 + 2] > 1 ? across / 2 : 0)
      return read
    },
    settled() {
      store.count = store.side = 0
      store.zones.clear()
    },
  }
  return list
}

/** What a box says of its clusters (`createFinerList`). */
interface FinerFacts {
  error: number
  radius: number
  moving: boolean
  reach: boolean
  byZone: boolean
}

export type FinerList = ReturnType<typeof createFinerList>
