/**
 * THE INDEX OF A WORLD'S HLOD CELLS, FROM VERSION 41 ON (docs/FORMAT.md, World HLOD).
 *
 * `world-roots.table` is then a header of constant size and at most eight slots, each a page of the
 * index in `world-roots.bin`: a page of slots, or a page of cell entries (`cell_index.rs`). An entry
 * says where its cell's head lies and what it holds, before any of it is read; the head itself is
 * `worldRootsHead.ts`'s. A page or a table that breaks its contract is refused, `INVALID_CACHE`,
 * the field named.
 */
import { hexOfBytes } from '../../../math/src/scalar/hex.ts'
import { alignUp } from '../../../math/src/scalar/integers.ts'
import { NO_INDEX } from '../../../math/src/constants.ts'
import { uint64FromWords } from '../../../math/src/scalar/uint64.ts'
import { WORLD_ROOTS_BIN, refuseWorldRoots } from './worldRoots.ts'
import { WORLD_HEADS_VERSION, below, indexOf, levelOf, openRecords } from './worldRootsTable.ts'

/** Bytes of the table's header, of a slot, of a page's or the world actors' header, of a cell's
 *  entry and of a world actor (`cell_index.rs`), and the least a cell's records take. */
const [TABLE_HEADER, SLOT, HEADER, ENTRY, ACTOR, LEAST_RECORDS] = [120, 112, 16, 192, 16, 64]
/** The slots the table holds. */
const TOP_SLOTS = 8
const [KIND_INDEX, KIND_CELLS] = [1, 2]
const VERSIONS = [WORLD_HEADS_VERSION]

/** A range of `world-roots.bin` and the SHA-256 of its bytes. */
export type WorldRootsRange = { offset: number; bytes: number; sha256: string }

/** A page of the index as the page over it, or the table, names it: whether it lists cells or other
 *  pages, how many cells lie under it, and where they are needed — within `range` metres of
 *  `bounds`, everywhere for a range without end. */
export type WorldRootsSlot = WorldRootsRange & {
  lists: 'pages' | 'cells'
  cells: number
  range: number
  bounds: Float64Array
}

/** One HLOD cell as the index names it, before its head is read. */
export type WorldRootsEntry = {
  /** Its rank in the chain, and the cell its actor lies in: -1 for an actor always loaded, or a cell
   *  nothing is built of. */
  cell: number
  parent: number
  /** What `WorldRoots.chain` says of it: its level, its actor's, its grid, its level on that grid,
   *  and whether its actor asks a warm-up. */
  level: number
  actorLevel: number
  grid: number
  rung: number
  warmup: boolean
  /** What its actor holds: none of either `clusters` or `rows`, no actor stands. */
  clusters: number
  groups: number
  nodes: number
  rootBundles: number
  bundles: number
  rows: number
  /** How many cells whose actor stands lie in it, itself their `parent`. It is shown in its actor's
   *  place once that many are read (`standingChildren`) and each one's actor is resident: a child
   *  whose index page is late misses as one whose head is. */
  children: number
  /** Its head: its range in the binary and its digest; its first `recordBytes` are its records. */
  head: WorldRootsRange
  recordBytes: number
  /** The bounds it streams by, and its content's. */
  bounds: Float64Array
  content: Float64Array
}

/** `world-roots.table` from version 41 on. */
export type WorldRootsHeader = {
  version: number
  cells: number
  worldActors: number
  clusters: number
  /** The most clusters, and the most culling nodes, one cell holds. */
  largest: { clusters: number; nodes: number }
  payload: { url: string; sha256: string; bytes: number }
  /** The world actors' section (`readWorldActors`). */
  actors: WorldRootsRange
  slots: WorldRootsSlot[]
}

type Records = ReturnType<typeof openRecords>

const digestAt = (bytes: Uint8Array, at: number) => hexOfBytes(bytes.subarray(at, at + 32))
/** The offset the two words at `at` hold. */
const wideAt = ({ word }: Records, at: number) => uint64FromWords(word(at), word(at + 4))
/** The six numbers of the box at `at`, refused unless ordered: `what` names it. */
function boxAt({ view }: Records, at: number, what: string) {
  const box = Float64Array.from({ length: 6 }, (_, k) => view.getFloat64(at + 8 * k, true))
  for (let axis = 0; axis < 3; axis++)
    if (!(box[axis] <= box[3 + axis])) refuseWorldRoots(`${what} bounds`)
  return box
}

/** Whether box `outer` holds box `inner`. */
const holds = (outer: Float64Array, inner: Float64Array) =>
  [0, 1, 2].every((k) => outer[k] <= inner[k] && outer[3 + k] >= inner[3 + k])

/** The slot at `at`, its page inside the binary's `end` first bytes. */
function readSlot(bytes: Uint8Array, file: Records, at: number, end: number): WorldRootsSlot {
  const [offset, size, kind] = [wideAt(file, at), file.word(at + 8), file.word(at + 12)]
  const range = file.view.getFloat64(at + 16, true),
    cells = file.word(at + 104)
  if (kind !== KIND_INDEX && kind !== KIND_CELLS) refuseWorldRoots(`index slot kind ${kind}`)
  if (size <= HEADER || offset + size > end) refuseWorldRoots('index slot range in the binary')
  if (!(range >= 0)) refuseWorldRoots(`index slot loading range ${range}`)
  if (cells === 0) refuseWorldRoots('index slot of no cell')
  file.zeros(at + 108, at + SLOT)
  return {
    ...{ offset, bytes: size, sha256: digestAt(bytes, at + 72) },
    ...{ lists: kind === KIND_CELLS ? 'cells' : 'pages', cells, range },
    bounds: boxAt(file, at + 24, 'index slot'),
  }
}

/** The cells under `slots`. */
const cellsUnder = (slots: readonly WorldRootsSlot[]) =>
  slots.reduce((sum, { cells }) => sum + cells, 0)

/** `bytes` as `world-roots.table` of version 41, or `INVALID_CACHE`. */
export function readWorldRootsHeader(bytes: Uint8Array): WorldRootsHeader {
  const file = openRecords(bytes, 'WRTB', TABLE_HEADER, () => bytes.byteLength, VERSIONS),
    { word } = file
  if (bytes.byteLength !== TABLE_HEADER + TOP_SLOTS * SLOT) refuseWorldRoots('table length')
  const [cells, worldActors, clusters, used] = [8, 12, 16, 20].map(word),
    payload = { url: WORLD_ROOTS_BIN, sha256: digestAt(bytes, 32), bytes: wideAt(file, 24) }
  const actors = {
    ...{ offset: wideAt(file, 64), bytes: word(72) },
    sha256: digestAt(bytes, 80),
  }
  if (actors.bytes < HEADER || actors.offset + actors.bytes > payload.bytes)
    refuseWorldRoots('world actors range in the binary')
  if (used > TOP_SLOTS) refuseWorldRoots(`${used} top slots`)
  const slots = Array.from({ length: used }, (_, k) =>
    readSlot(bytes, file, TABLE_HEADER + k * SLOT, payload.bytes),
  )
  if (cellsUnder(slots) !== cells) refuseWorldRoots(`top slots over ${cells} cells`)
  file.zeros(76, 80)
  file.zeros(TABLE_HEADER + used * SLOT, bytes.byteLength)
  const largest = { clusters: word(112), nodes: word(116) }
  if (largest.clusters > clusters) refuseWorldRoots(`a cell of ${largest.clusters} clusters`)
  return { version: word(4), cells, worldActors, clusters, largest, payload, actors, slots }
}

/** The entry at `at` of a page of cells, of a table of `header`. */
function readEntry(bytes: Uint8Array, file: Records, at: number, header: WorldRootsHeader) {
  const { word } = file
  const [cell, parent, level, actorLevel, children] = [0, 4, 8, 12, 184].map((k) => word(at + k)),
    [clusters, groups, nodes, rootBundles, bundles, rows] = [16, 20, 24, 28, 32, 36].map((k) =>
      word(at + k),
    )
  const what = `HLOD cell ${cell}`
  if (cell >= header.cells) refuseWorldRoots(`${what} of ${header.cells}`)
  if (parent !== NO_INDEX && (parent <= cell || parent >= header.cells))
    refuseWorldRoots(`${what} parent`)
  const head = {
      ...{ offset: wideAt(file, at + 40), bytes: word(at + 52) },
      sha256: digestAt(bytes, at + 152),
    },
    recordBytes = word(at + 48)
  if (recordBytes < LEAST_RECORDS || recordBytes > head.bytes) refuseWorldRoots(`${what} records`)
  if (head.offset + head.bytes > header.payload.bytes) refuseWorldRoots(`${what} head range`)
  // An actor of clusters has a root bundle and a node, and no cell has either without one; the rows'
  // bundle is no root one.
  const pageBundles = bundles - (rows > 0 ? 1 : 0)
  if (clusters > 0 !== rootBundles > 0 || clusters > 0 !== nodes > 0 || rootBundles > pageBundles)
    refuseWorldRoots(`${what} counts`)
  if (bundles > 0 !== (clusters > 0 || rows > 0)) refuseWorldRoots(`${what} counts`)
  if (clusters > header.largest.clusters || nodes > header.largest.nodes)
    refuseWorldRoots(`${what} past the largest`)
  // A child's rank is below its parent's.
  if (children > cell) refuseWorldRoots(`${what} children`)
  file.zeros(at + 188, at + ENTRY)
  const entry: WorldRootsEntry = {
    ...{ cell, parent: indexOf(parent), ...levelOf(level), actorLevel, children },
    ...{ clusters, groups, nodes, rootBundles, bundles, rows, head, recordBytes },
    bounds: boxAt(file, at + 56, what),
    content: boxAt(file, at + 104, `${what} content`),
  }
  return entry
}

/** How many of `entries` whose actor stands lie in each cell, by the cell's rank. Refused: a cell of
 *  `entries` in which more lie than it states. Over every entry read so far, a cell whose number is
 *  its `children` misses none. */
export function standingChildren(entries: readonly WorldRootsEntry[]) {
  const standing = new Map<number, number>()
  for (const { parent, bundles } of entries)
    if (parent >= 0 && bundles > 0) standing.set(parent, (standing.get(parent) ?? 0) + 1)
  for (const { cell, children } of entries)
    if ((standing.get(cell) ?? 0) > children) refuseWorldRoots(`HLOD cell ${cell} children`)
  return standing
}

/** `bytes`, the page of the index `slot` names in a table of `header`, or `INVALID_CACHE`: the slots
 *  of the pages under it, each box and range inside `slot`'s, or the entries of its cells, each
 *  one's bounds inside `slot`'s box. That `slot`'s range covers an entry is not checked: an entry
 *  states no range, its grid does. */
export function readWorldRootsPage(
  bytes: Uint8Array,
  slot: WorldRootsSlot,
  header: WorldRootsHeader,
): { slots: WorldRootsSlot[]; entries: WorldRootsEntry[] } {
  const file = openRecords(bytes, 'WRTI', HEADER, () => bytes.byteLength, VERSIONS),
    [kind, count] = [file.word(8), file.word(12)],
    listsCells = slot.lists === 'cells'
  if (kind !== (listsCells ? KIND_CELLS : KIND_INDEX)) refuseWorldRoots(`index page kind ${kind}`)
  const stride = listsCells ? ENTRY : SLOT
  if (HEADER + count * stride !== bytes.byteLength) refuseWorldRoots('index page length')
  const at = (k: number) => HEADER + k * stride,
    ranks = Array.from({ length: count }, (_, k) => k)
  const entries = listsCells ? ranks.map((k) => readEntry(bytes, file, at(k), header)) : [],
    slots = listsCells ? [] : ranks.map((k) => readSlot(bytes, file, at(k), header.payload.bytes))
  if ((listsCells ? count : cellsUnder(slots)) !== slot.cells)
    refuseWorldRoots(`index page over ${slot.cells} cells`)
  for (const under of slots)
    if (!holds(slot.bounds, under.bounds) || !(under.range <= slot.range))
      refuseWorldRoots('index page past its slot')
  for (const { cell, bounds } of entries)
    if (!holds(slot.bounds, bounds)) refuseWorldRoots(`HLOD cell ${cell} past its index slot`)
  standingChildren(entries)
  return { slots, entries }
}

/** `bytes`, the world actors' section of a table of `header`, or `INVALID_CACHE`: each world actor's
 *  id (`WorldRoots.worldActors`) and the HLOD 0 cells that hold an object it poured. */
export function readWorldActors(bytes: Uint8Array, header: WorldRootsHeader) {
  const { worldActors: count, cells } = header
  const pool = HEADER + count * ACTOR
  const { word, list, text } = openRecords(
    bytes,
    'WRTA',
    HEADER,
    (w) => {
      if (w(8) !== count) refuseWorldRoots(`${w(8)} world actors of ${count}`)
      if (pool + w(12) * 4 !== bytes.byteLength) refuseWorldRoots('world actors length')
      return pool
    },
    VERSIONS,
  )
  return Array.from({ length: count }, (_, rank) => {
    const at = HEADER + rank * ACTOR,
      held = list(at + 8)
    if (!below(held, cells)) refuseWorldRoots(`world actor ${rank} cells`)
    const id = text(at),
      end = pool + word(at) * 4 + word(at + 4)
    // The bytes the id leaves unused in its last word.
    if (bytes.subarray(end, alignUp(end, 4)).some((byte) => byte !== 0))
      refuseWorldRoots(`world actor ${rank} id past its end`)
    return { id, cells: held }
  })
}
