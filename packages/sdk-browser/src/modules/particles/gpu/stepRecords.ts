// The steps an image takes, every pool's (`stepPlan.ts`), kept as the planner takes them, then put in
// the order the pass runs them (`roundLayout.ts`): by arena, by round, by set of modules, the pools of
// one set in the order they came. Nothing is allocated once the lists have grown.
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { grownLength } from '../../../../../math/src/sequence/resized.ts'
import type { PoolState } from './poolModules.ts'
import type { StepPipelines } from './particleStep.ts'
import { MOST_STEPS, type ParticleStep } from './poolStep.ts'
import type { Arena } from './arena.ts'
import { NO_TALLY } from './stateWgsl.ts'

/** One step of one pool of the image: its state, its pool, its set's key and pipelines, its round —
 *  the pool's how manyth step of the image —, the step's numbers, and its word in the counts. */
export type StepRecord = {
  kept: PoolState
  pool: ParticlePool
  key: string
  set: StepPipelines
  round: number
  first: number
  count: number
  dt: number
  born: number
  clock: number
  readonly from: Float64Array
  tally: number
}

/** The rounds, sets a round and records an image holds at most before their order's fields
 *  overflow: a pool's steps of an image (`MOST_STEPS`), 4,096 sets of modules ever seen, 2^24
 *  records. */
const RECORD_BITS = 24,
  SET_BITS = 12,
  ROUNDS = MOST_STEPS,
  SETS = 2 ** SET_BITS,
  RECORDS = 2 ** RECORD_BITS

/** A record not taken yet: every field named, a number one from the start — every record one
 *  shape (docs/engine/rules-across-files.md, "No garbage in a frame"). */
const fresh = (): StepRecord =>
  ({
    kept: undefined,
    pool: undefined,
    key: '',
    set: undefined,
    round: 0,
    first: 0,
    count: 0,
    dt: 0,
    born: 0,
    clock: 0,
    from: new Float64Array(3),
    tally: NO_TALLY,
  }) satisfies Record<keyof StepRecord, unknown> as unknown as StepRecord

/**
 * An image's step records: `clear` starts the image's, the last image's let go of their states,
 * pools and sets — a pool given back is held by no record —; `take` keeps one more, copied from the
 * planner's step; `ordered` gives their keys by arena (its index among the renderer's), round and
 * set — a set's ordinal its key's, the first time a key is seen —, then the order they were taken
 * in. A set's ordinal is below `SETS`: the sets of modules are fewer (`moduleSet.ts`, 768 at most).
 * The keys' list is made again only when the records' count changes.
 */
export function createStepRecords() {
  const records: StepRecord[] = [],
    ordinals = new Map<string, number>()
  let count = 0,
    keys = new Float64Array(64),
    sorted = keys.subarray(0, 0)
  return {
    records,
    get count() {
      return count
    },
    clear() {
      for (let at = 0; at < count; at++) {
        const record: Partial<StepRecord> = records[at]
        record.kept = record.pool = record.set = undefined
      }
      count = 0
    },
    take(
      kept: PoolState,
      pool: ParticlePool,
      set: StepPipelines,
      round: number,
      step: Readonly<ParticleStep>,
    ) {
      const record = (records[count] ??= fresh())
      count++
      record.kept = kept
      record.pool = pool
      record.key = kept.stepKey
      record.set = set
      record.round = round
      record.tally = NO_TALLY
      record.first = step.first
      record.count = step.count
      record.dt = step.dt
      record.born = step.born
      record.clock = step.clock
      record.from.set(step.from)
      return record
    },
    /** The records' keys in the pass's order, `arenas` the renderer's in their order: a view of the
     *  keys' list, read by the image's layout (`layRounds`) before the next image orders again. */
    ordered(arenas: readonly Arena[]) {
      if (keys.length < count) keys = new Float64Array(grownLength(keys.length, count))
      if (sorted.length !== count || sorted.buffer !== keys.buffer) sorted = keys.subarray(0, count)
      for (let at = 0; at < count; at++) {
        const record = records[at],
          arena = arenas.indexOf(record.kept.arena)
        let ordinal = ordinals.get(record.key)
        if (ordinal === undefined) ordinals.set(record.key, (ordinal = ordinals.size))
        keys[at] = ((arena * ROUNDS + record.round) * SETS + ordinal) * RECORDS + at
      }
      return sorted.sort()
    },
  }
}

/** The index of the record the `at`th of the ordered keys `ordered` names (`ordered`), read here: a
 *  key past an arena's first is past 2^31, a boxed number wherever it is handed to a call. */
export const recordAt = (ordered: Float64Array, at: number) => ordered[at] % RECORDS
/** The bits of an ordered key below its set, and below its round: the key divided by two to one of
 *  them, rounded down, names its set or its round. A count of bits is handed, not the divisor, which
 *  past 2^31 would be a boxed number. */
export const SET_KEY_BITS = RECORD_BITS,
  ROUND_KEY_BITS = RECORD_BITS + SET_BITS
