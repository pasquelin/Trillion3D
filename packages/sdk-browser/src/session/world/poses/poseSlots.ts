import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { InstancePlacements } from '../../../../../sdk-core/src/world/object/instancePlacements.ts'
import type { PlacementRows } from '../../../placement/rows/rows.ts'
import { MATRIX_VALUES } from '../../../../../math/src/batch/strides.ts'
import { resized } from '../../../../../math/src/sequence/resized.ts'
import type { HeldMoves, RowFollowSend } from './poseState.ts'
import type { Seat } from '../batches.ts'

/**
 * THE SLOT EACH INSTANCE HELD (#1598).
 *
 * An object drawn at many — an instanced mesh, a model's instances — places its instance `i` at
 * slot `i`: the slot's rows, the cut's placements that read them and the poses the last drawn frame
 * drew of those (`../../../geometry/dag/previousPoses.ts`) are the slot's, whichever instance it
 * holds. A page that writes another instance into a slot — a list kept compact as it culls, a pool
 * that reuses its places — would have that slot's motion measured from one instance to another:
 * metres in one image, which the motion blur and the temporal pass smear. So the motion follows the
 * instance. Each write compares, slot by slot, the local matrix written with the one each slot held
 * at the object's last write (`SlotHistory`), and names, for each slot drawn whose local changed
 * (`followSlots`):
 * - the slot whose local at the last write is this one, its sixteen words equal, among the slots
 *   drawn then: its instance changed slot, not place — its previous pose is that slot's, the
 *   object's own move still counted;
 * - none (`NEWCOMER`) where no slot held it and either this slot was not drawn then, or the local
 *   it held then is held by another slot now — its instance went there: this one is new, its
 *   previous pose its own, no motion made up;
 * - nothing otherwise: its instance moved where it stands, measured from the pose it had.
 * An instance that moved and changed slot in one write is thus no slot's: a newcomer, or, where its
 * slot was drawn and that slot's former instance is drawn nowhere now, measured from that one's
 * pose as a move in place. Equal locals are one look: a slot takes, of the slots that held its
 * local, the one that took it last — of those that took it in one write, the highest.
 *
 * The locals drawn are held in groups of equal ones, found by a hash of six of their words and told
 * apart by all sixteen: a write pays one comparison for a slot whose local stayed, a few probes of
 * the groups for one whose local changed or that was shown or hidden, nothing for a slot it did not
 * write — never a walk of the others. Nothing is made per write; a history is made at an object's
 * first write, at its capacity: its locals' words, and the groups that hold them.
 */

/** The slot a move names for an instance new to its slot: its previous pose is its own. */
export const NEWCOMER = -1

/** The words of a local its hash reads: the diagonal and the translation. Equality reads all
 *  sixteen. */
const HASHED = [0, 5, 10, 12, 13, 14] as const

/** What a slot a write visits changed: its local, and whether it was drawn, whether it is. */
const CHANGED = 1,
  WAS = 2,
  IS = 4

/** What a write's look-up of a local finds where no group holds it. */
const UNMATCHED = -2

/** What an object drawn at many held at its last write: each slot's local, and the drawn locals
 *  grouped by value. */
export type SlotHistory = {
  /** The bits of the object's matrices: a view of its array, which is its own for good. */
  bits: Uint32Array
  /** Each slot's local as the last write that wrote it held it, sixteen words a slot. */
  words: Uint32Array
  /** Per slot drawn at the last write, its group — the drawn slots that hold its local —, -1 for a
   *  slot not drawn; the next and the one before it in that group, -1 past an end. */
  group: Int32Array
  next: Int32Array
  prev: Int32Array
  /** Per group: the slot that took its local last, how many hold it, its hash; the write that last
   *  counted its slots leaving it and how many it counted; the write a slot took its local in. */
  head: Int32Array
  size: Int32Array
  hash: Int32Array
  counted: Int32Array
  leaving: Int32Array
  taken: Int32Array
  /** The groups no local holds, the first `free` of `spare`. */
  spare: Int32Array
  free: number
  /** The groups by hash: a group + 1 a bucket, 0 none, a power of two of them, probed in turn. */
  buckets: Int32Array
  /** The write under way, from 1. */
  write: number
}

/** Each object's history, by object (`PoseState.slots`). */
export type SlotHistories = WeakMap<Object3D, SlotHistory>

/** An object drawn at many, as a write reads it. */
type Holder = Object3D & InstancePlacements

/** The moves of a write: `[to, from]` pairs of slots, `count` of them, `from` `NEWCOMER` for an
 *  instance new to its slot. */
export type SlotMoves = { pairs: Int32Array; count: number }

/** The moves of the last write (`followSlots`): a scratch the next write overwrites. */
const slotMoves: SlotMoves = { pairs: new Int32Array(64), count: 0 }

/** Per slot the write under way visits whose local or drawn state changed: the slot, what changed
 *  (`CHANGED`, `WAS`, `IS`), its local's hash where it is drawn, the slot whose local it took
 *  (`UNMATCHED` none). Scratches grown, never made per write. */
let visited = new Int32Array(64),
  states = new Uint8Array(64),
  hashes = new Int32Array(64),
  matches = new Int32Array(64)

/** The one run of a whole write, `[0, last]`. */
const whole = new Int32Array(2)

/** The history of `holder`, of `capacity` slots: nothing drawn, every group free. */
function createSlotHistory(matrices: Float32Array, capacity: number): SlotHistory {
  let buckets = 2
  while (buckets < 2 * capacity) buckets *= 2
  const spare = new Int32Array(capacity)
  for (let g = 0; g < capacity; g++) spare[g] = capacity - 1 - g
  return {
    bits: new Uint32Array(matrices.buffer, matrices.byteOffset, capacity * MATRIX_VALUES),
    words: new Uint32Array(capacity * MATRIX_VALUES),
    group: new Int32Array(capacity).fill(-1),
    next: new Int32Array(capacity),
    prev: new Int32Array(capacity),
    head: new Int32Array(capacity),
    size: new Int32Array(capacity),
    hash: new Int32Array(capacity),
    counted: new Int32Array(capacity),
    leaving: new Int32Array(capacity),
    taken: new Int32Array(capacity),
    spare,
    free: capacity,
    buckets: new Int32Array(buckets),
    write: 0,
  }
}

/** Whether the sixteen words of `a` from `i` and of `b` from `j` are equal. */
function sameWords(a: Uint32Array, i: number, b: Uint32Array, j: number) {
  for (let k = 0; k < MATRIX_VALUES; k++) if (a[i + k] !== b[j + k]) return false
  return true
}

/** The hash of the local at word `at` of `words`: six of its words (`HASHED`), mixed. */
function hashOf(words: Uint32Array, at: number) {
  let h = 0x811c9dc5 | 0
  for (let k = 0; k < HASHED.length; k++) h = Math.imul(h ^ words[at + HASHED[k]], 0x01000193)
  return h ^ (h >>> 16)
}

/** The group whose local is the one at word `at` of `words`, hashed `hash`, or -1: its bucket
 *  found by the hash, its local told by its last taker's words. */
function groupOf(h: SlotHistory, words: Uint32Array, at: number, hash: number) {
  const mask = h.buckets.length - 1
  let b = hash & mask
  while (h.buckets[b]) {
    const g = h.buckets[b] - 1
    if (h.hash[g] === hash && sameWords(words, at, h.words, h.head[g] * MATRIX_VALUES)) return g
    b = (b + 1) & mask
  }
  return -1
}

/** Group `g`'s bucket emptied, the buckets after it in its probe moved back where their own hash
 *  allows, so that no probe stops short of one. */
function dropBucket(h: SlotHistory, g: number) {
  const { buckets, hash } = h,
    mask = buckets.length - 1
  let i = hash[g] & mask
  while (buckets[i] !== g + 1) i = (i + 1) & mask
  let j = (i + 1) & mask
  while (buckets[j]) {
    const entry = buckets[j],
      home = hash[entry - 1] & mask
    // It moves back unless its home lies after the emptied bucket and up to it, around the end.
    if (i <= j ? home <= i || home > j : home <= i && home > j) {
      buckets[i] = entry
      i = j
    }
    j = (j + 1) & mask
  }
  buckets[i] = 0
}

/** Slot `s` leaves its group; the group, held by none, is freed. */
function unlink(h: SlotHistory, s: number) {
  const g = h.group[s],
    before = h.prev[s],
    after = h.next[s]
  if (before >= 0) h.next[before] = after
  else h.head[g] = after
  if (after >= 0) h.prev[after] = before
  h.group[s] = -1
  if (--h.size[g] > 0) return
  dropBucket(h, g)
  h.spare[h.free++] = g
}

/** Slot `s`, its local in `words` hashed `hash`, joins the group of that local — made where none
 *  holds it —, as its last taker. */
function link(h: SlotHistory, s: number, hash: number) {
  let g = groupOf(h, h.words, s * MATRIX_VALUES, hash)
  if (g < 0) {
    g = h.spare[--h.free]
    h.size[g] = 0
    h.hash[g] = hash
    h.head[g] = -1
    h.counted[g] = h.taken[g] = 0
    const mask = h.buckets.length - 1
    let b = hash & mask
    while (h.buckets[b]) b = (b + 1) & mask
    h.buckets[b] = g + 1
  }
  const first = h.head[g]
  h.next[s] = first
  h.prev[s] = -1
  if (first >= 0) h.prev[first] = s
  h.head[g] = s
  h.group[s] = g
  h.size[g]++
}

/** One more slot of group `g` leaves it in write `write`. */
function leave(h: SlotHistory, g: number, write: number) {
  if (h.counted[g] !== write) {
    h.counted[g] = write
    h.leaving[g] = 0
  }
  h.leaving[g]++
}

/** Whether group `g`'s local is held, after write `write`, by a slot other than those that left it:
 *  one that took it in the write, or one that kept it. */
const heldElsewhere = (h: SlotHistory, g: number, write: number) =>
  h.taken[g] === write || h.size[g] > (h.counted[g] === write ? h.leaving[g] : 0)

/** Slot `to` holds the instance slot `from` held — `NEWCOMER`, one new to it —: one more move. */
function move(to: number, from: number) {
  const at = slotMoves.count * 2
  slotMoves.pairs = resized(slotMoves.pairs, at + 2)
  slotMoves.pairs[at] = to
  slotMoves.pairs[at + 1] = from
  slotMoves.count++
}

/** Room for `n` slots visited. */
function holdVisited(n: number) {
  if (visited.length >= n) return
  visited = resized(visited, n)
  states = resized(states, n)
  hashes = resized(hashes, n)
  matches = resized(matches, n)
}

/** Whether a slot of state `state` leaves its group: drawn at the last write, and its local changed
 *  or it is drawn no more. */
const leaves = (state: number) => !!(state & WAS) && (!!(state & CHANGED) || !(state & IS))

/** Whether a slot of state `state` joins a group: drawn now, and its local changed or it was not
 *  drawn. */
const joins = (state: number) => !!(state & IS) && (!!(state & CHANGED) || !(state & WAS))

/** What changed of slot `s`, drawn now as `is` says: its local (`CHANGED`) and whether it was and
 *  is drawn (`WAS`, `IS`); 0 where its local stayed and it is drawn as it was. */
function stateOf(h: SlotHistory, s: number, is: boolean) {
  const at = s * MATRIX_VALUES,
    was = h.group[s] >= 0,
    changed = !sameWords(h.bits, at, h.words, at)
  if (!changed && was === is) return 0
  return (changed ? CHANGED : 0) | (was ? WAS : 0) | (is ? IS : 0)
}

/** Visited slot `i` of write `write`, read in the history as the last write left it: its group's
 *  slots that leave counted, its local hashed where it is drawn, and a new local looked for among
 *  the drawn ones — the group found taken. */
function lookUp(h: SlotHistory, i: number, write: number) {
  const s = visited[i],
    state = states[i],
    at = s * MATRIX_VALUES
  if (leaves(state)) leave(h, h.group[s], write)
  matches[i] = UNMATCHED
  if (!(state & IS)) return
  hashes[i] = hashOf(h.bits, at)
  if (!(state & CHANGED)) return
  const g = groupOf(h, h.bits, at, hashes[i])
  if (g < 0) return
  matches[i] = h.head[g]
  h.taken[g] = write
}

/** The slots of runs `[runs[2r], runs[2r + 1]]`, `count` runs, whose local or drawn state changed,
 *  the first `drawn` slots drawn now: each visited (`visited`, `states`) and looked up (`lookUp`).
 *  Their count. */
function visitSlots(
  h: SlotHistory,
  drawn: number,
  runs: ArrayLike<number>,
  count: number,
  write: number,
) {
  const capacity = h.group.length
  let n = 0
  for (let r = 0; r < count; r++) {
    const last = Math.min(runs[2 * r + 1], capacity - 1)
    for (let s = Math.max(0, runs[2 * r]); s <= last; s++) {
      const state = stateOf(h, s, s < drawn)
      if (!state) continue
      holdVisited(n + 1)
      visited[n] = s
      states[n] = state
      lookUp(h, n, write)
      n++
    }
  }
  return n
}

/** The moves of the `n` slots visited in write `write`: each drawn whose local changed takes the
 *  slot whose local it found (`lookUp`); else it is new where it was not drawn, or where the local
 *  it held is held elsewhere now (`heldElsewhere`); else its instance moved where it stands. */
function moveSlots(h: SlotHistory, n: number, write: number) {
  for (let i = 0; i < n; i++) {
    if ((states[i] & (IS | CHANGED)) !== (IS | CHANGED)) continue
    const s = visited[i]
    if (matches[i] >= 0) move(s, matches[i])
    else if (!(states[i] & WAS) || heldElsewhere(h, h.group[s], write)) move(s, NEWCOMER)
  }
}

/** The history taken as the write of the `n` slots visited leaves it: the groups they leave, their
 *  locals written, the groups they join — each found by its last taker's words, written first. */
function takeSlots(h: SlotHistory, n: number) {
  for (let i = 0; i < n; i++) if (leaves(states[i])) unlink(h, visited[i])
  for (let i = 0; i < n; i++) {
    if (!(states[i] & CHANGED)) continue
    const at = visited[i] * MATRIX_VALUES
    for (let k = 0; k < MATRIX_VALUES; k++) h.words[at + k] = h.bits[at + k]
  }
  for (let i = 0; i < n; i++) if (joins(states[i])) link(h, visited[i], hashes[i])
}

/**
 * Slots `[runs[2r], runs[2r + 1]]` of `holder`, `count` runs, increasing, were written, it drawn
 * as `shown` says: the moves of the instances they hold (`slotMoves`, see the module), then its
 * history taken as this write leaves it. An object's first write makes its history and moves
 * nothing: its slots' former locals are not known. Returns `slotMoves`.
 *
 * Its passes: each slot written compared with its former local — one that stayed and is drawn as
 * it was is left —, its group's slots that leave counted, its new local looked for among the
 * former ones (`visitSlots`); then each slot drawn whose local changed told (`moveSlots`); then the
 * groups left, the locals written, the groups joined (`takeSlots`).
 */
export function followSlots(
  histories: SlotHistories,
  holder: Holder,
  shown: boolean,
  runs: ArrayLike<number>,
  count: number,
) {
  slotMoves.count = 0
  let h = histories.get(holder)
  const first = !h
  if (!h) {
    h = createSlotHistory(holder.instanceMatrix.array as Float32Array, holder.instanceMatrix.count)
    histories.set(holder, h)
  }
  const write = ++h.write
  const n = visitSlots(h, shown ? holder.count : 0, runs, count, write)
  if (!first) moveSlots(h, n, write)
  takeSlots(h, n)
  return slotMoves
}

/** `followSlots` of every slot of `holder`: a write of them all. */
export function followEverySlot(histories: SlotHistories, holder: Holder, shown: boolean) {
  whole[1] = holder.instanceMatrix.count - 1
  return followSlots(histories, holder, shown, whole, 1)
}

/** `moves`, of a write of `holder` no frame's write tells — a seat taken, a model's instances
 *  written outside one —, held in `held` to tell at the next one (`PoseState.heldMoves`), with
 *  `draws`, a model's instances' rows; nothing for a write that moved none. */
export function holdMoves(
  held: HeldMoves[],
  holder: Object3D,
  moves: SlotMoves,
  draws?: HeldMoves['draws'],
) {
  if (moves.count) held.push({ holder, pairs: moves.pairs.slice(0, moves.count * 2), draws })
}

/** The rows `moves` sends: slot `s` at row `base + s` of `rows`. */
let rowMoves = new Int32Array(64)

/** `moves` of slots that lie at rows `base + slot` of `rows`, told to `follow`. */
export function sendSlotMoves(
  follow: RowFollowSend,
  rows: PlacementRows,
  base: number,
  moves: SlotMoves,
) {
  const { count, pairs } = moves
  rowMoves = resized(rowMoves, count * 2)
  for (let i = 0; i < count; i++) {
    const from = pairs[2 * i + 1]
    rowMoves[2 * i] = base + pairs[2 * i]
    rowMoves[2 * i + 1] = from === NEWCOMER ? NEWCOMER : base + from
  }
  follow(rows, rowMoves, count)
}

/** No slot moved: an object written as it stood, or one of a single row. */
export const IN_PLACE: SlotMoves = { pairs: new Int32Array(0), count: 0 }

/**
 * The `slots` slots of an object handed over to the rows of `to` from those of `from` (`../seats.ts`,
 * `handOver`), told to `follow`: slot `s`, now at row `to.row + s`, holds the instance row
 * `from.row + s` held — the one the last drawn frame drew there —, or, where `moves` says it took
 * another's in the same write, the row of that one, or none for a newcomer. Rows the session holds
 * alone: the caller says so.
 */
export function sendSeatMoves(
  follow: RowFollowSend,
  to: Seat,
  from: Seat,
  moves: SlotMoves,
  slots: number,
) {
  rowMoves = resized(rowMoves, slots * 2)
  for (let s = 0; s < slots; s++) {
    rowMoves[2 * s] = to.row + s
    rowMoves[2 * s + 1] = from.row + s
  }
  for (let i = 0; i < moves.count; i++) {
    const was = moves.pairs[2 * i + 1]
    rowMoves[2 * moves.pairs[2 * i] + 1] = was === NEWCOMER ? NEWCOMER : from.row + was
  }
  follow(to.batch.rows!, rowMoves, slots, from.batch.rows!)
}
