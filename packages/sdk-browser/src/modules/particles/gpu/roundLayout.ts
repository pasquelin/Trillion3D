// The image's steps laid into its words (`stepSlots.ts`) as the pass runs them (`stepEncode.ts`):
// each arena's round its sets' heads, then its entries — a set's together —, then its colliding
// sets' sights; each entry its pool's step, its place in its arena, its set's starts and its first
// workgroup among its set's births.
import { particleGroups } from './particlesWgsl.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { poolClip } from '../drawWords.ts'
import { SET_ARGS_FIRST, type Arena } from './arena.ts'
import { SET_HEAD, SIGHT, STEP } from './stepLayout.ts'
import type { StepPipelines } from './particleStep.ts'
import type { StepSlots } from './stepSlots.ts'
import { writePlaceWords, writeSight, writeStepWords, type StepTarget } from './stepWords.ts'
import { recordAt, ROUND_KEY_BITS, SET_KEY_BITS, type StepRecord } from './stepRecords.ts'

/** One set of a round: its pipelines, the slots of its entries and of its sights, its entries and
 *  its births' workgroups. */
export type SetRun = {
  set: StepPipelines
  entries: number
  sights: number
  count: number
  births: number
}

/** One round of one arena: the arena, the slots of its sets' heads and of its entries, its entries,
 *  and its sets — the first `sets` of `runs`. */
export type RoundRun = {
  arena: Arena
  heads: number
  entries: number
  count: number
  sets: number
  readonly runs: SetRun[]
}

/** A set and a round not laid yet: every field named, a number one from the start — every run one
 *  shape (docs/engine/rules-across-files.md, "No garbage in a frame"). */
const newSet = () =>
  ({
    set: undefined,
    entries: 0,
    sights: 0,
    count: 0,
    births: 0,
  }) satisfies Record<keyof SetRun, unknown> as unknown as SetRun
const newRound = () =>
  ({
    arena: undefined,
    heads: 0,
    entries: 0,
    count: 0,
    sets: 0,
    runs: [],
  }) satisfies Record<keyof RoundRun, unknown> as unknown as RoundRun

/** Words of a slot, of a set's head, of a sight. */
const SLOT_WORDS = STEP.words,
  HEADS_A_SLOT = SLOT_WORDS / SET_HEAD.words,
  SIGHTS_A_SLOT = SLOT_WORDS / SIGHT.words

/** What a layout reads beside the records: the image's words and the slots they hold so far, and
 *  the view a colliding step reads — its view-projection and the size it is drawn in. */
export type LayoutScope = {
  slots: StepSlots
  stepped: { slots: number }
  viewProj?: ArrayLike<number>
  drawn?: ArrayLike<number>
}

/** The end of the run of `ordered` from `from` whose keys name one group, the bits below it `bits`
 *  (`SET_KEY_BITS`, `ROUND_KEY_BITS`). A key past an arena's first is past 2^31, a boxed number
 *  wherever it is handed to a call: it is read and divided here. */
function runEnd(ordered: Float64Array, from: number, bits: number) {
  const keys = 2 ** bits,
    at = Math.floor(ordered[from] / keys)
  let end = from + 1
  while (end < ordered.length && Math.floor(ordered[end] / keys) === at) end++
  return end
}

/** Writes entry `slot` of a set from `record` into `target`: its step, its place, its word in the
 *  counts, its births from workgroup `emitStart` of its set's, its set's `starts` and `count`. */
function writeEntry(
  scope: LayoutScope,
  target: StepTarget,
  slot: number,
  record: StepRecord,
  set: SetRun,
  starts: number,
  emitStart: number,
) {
  const base = scope.slots.base(slot),
    { uints } = target,
    at = STEP.at
  writeStepWords(target, base, record.pool, record, particleGroups(record.count), scope.drawn)
  writePlaceWords(target, base, record.kept)
  uints[base + at.tally] = record.tally
  uints[base + at.emitStart] = emitStart
  uints[base + at.setStart] = starts
  uints[base + at.setCount] = set.count
}

/** Lays the round of `ordered[from, to)` — one arena's, one round's — into `run`. */
function layRound(
  scope: LayoutScope,
  records: readonly StepRecord[],
  ordered: Float64Array,
  from: number,
  to: number,
  run: RoundRun,
) {
  const { slots, stepped } = scope
  run.arena = records[recordAt(ordered, from)].kept.arena
  run.count = to - from
  run.sets = 0
  for (let at = from; at < to; at = runEnd(ordered, at, SET_KEY_BITS)) run.sets++
  run.heads = stepped.slots
  run.entries = run.heads + ceilDiv(run.sets, HEADS_A_SLOT)
  stepped.slots = run.entries + run.count
  let starts = 0
  for (let at = from, s = 0; at < to; s++) {
    const end = runEnd(ordered, at, SET_KEY_BITS),
      count = end - at,
      first = records[recordAt(ordered, at)]
    const set = (run.runs[s] ??= newSet())
    set.set = first.set
    set.entries = run.entries + (at - from)
    set.count = count
    set.sights = first.set.collides ? stepped.slots : 0
    if (first.set.collides) stepped.slots += ceilDiv(count, SIGHTS_A_SLOT)
    const target = slots.reserve(stepped.slots)
    set.births = layEntries(scope, target, records, ordered, at, set, starts)
    writeHead(target, slots.base(run.heads) + s * SET_HEAD.words, at - from, count, starts, s)
    starts += count + 1
    at = end
  }
}

/** Writes the entries of `set` from `ordered[at]`, its starts at `starts`, and its sights where it
 *  collides; returns its births' workgroups. */
function layEntries(
  scope: LayoutScope,
  target: StepTarget,
  records: readonly StepRecord[],
  ordered: Float64Array,
  at: number,
  set: SetRun,
  starts: number,
) {
  let emitStart = 0
  for (let j = 0; j < set.count; j++) {
    const record = records[recordAt(ordered, at + j)]
    writeEntry(scope, target, set.entries + j, record, set, starts, emitStart)
    emitStart += particleGroups(record.count)
    if (!set.set.collides) continue
    const sight = poolClip(record.pool, scope.viewProj!)
    writeSight(target, scope.slots.base(set.sights) + j * SIGHT.words, sight)
  }
  return emitStart
}

/** Writes set `s`'s head at word `base`: its first entry, its count, its starts and its dispatch's
 *  slot among the arena's (`SET_ARGS_FIRST`). */
function writeHead(
  target: StepTarget,
  base: number,
  first: number,
  count: number,
  starts: number,
  s: number,
) {
  const at = SET_HEAD.at
  target.uints[base + at.first] = first
  target.uints[base + at.count] = count
  target.uints[base + at.starts] = starts
  target.uints[base + at.args] = SET_ARGS_FIRST + s
}

/**
 * The image's rounds laid from the records `records` in the pass's order `ordered`
 * (`StepRecord`, `ordered`): each run of one arena's one round laid into the next of `runs` — kept
 * from image to image —; returns how many.
 */
export function layRounds(
  scope: LayoutScope,
  records: readonly StepRecord[],
  ordered: Float64Array,
  runs: RoundRun[],
) {
  let count = 0
  for (let at = 0; at < ordered.length;) {
    const end = runEnd(ordered, at, ROUND_KEY_BITS)
    const run = (runs[count++] ??= newRound())
    layRound(scope, records, ordered, at, end, run)
    at = end
  }
  return count
}
