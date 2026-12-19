import {
  PART_POSE_WORDS,
  RAGDOLL_STATE_WORDS,
} from '../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { SOFT_STATE_WORDS } from '../../../sdk-core/src/physics/soft/softLayout.ts'
import { CHARACTER_STATE_AT as STATE_AT } from '../../../sdk-core/src/physics/layout.ts'
import {
  VEHICLE_STATE_WORDS,
  WHEEL_STATE_WORDS,
} from '../../../sdk-core/src/physics/vehicle/vehicleLayout.ts'
import type { TickRecords } from './protocol.ts'
import { resized } from '../../../math/src/sequence/resized.ts'

/** The earlier-state word of a record its tick met once: its id word inverted, naming none
 *  (`keptBefore`). */
export const noBefore = (id: number) => ~id

/**
 * A record of `size` words its tick met again in a later run, `fresh` at `from`, written over its
 * copy at `at` of `words`, beside its state a step before at `beforeAt` of `befores` (the same
 * array may hold both): `stepped`, its copy so far becomes its state a step before; a run of no
 * step (commands run while paused, or before a query) that changed it moved it in place, nothing
 * to draw it over, so the new copy is its step before too; one that left it as it was changes
 * nothing. Every record the worker hands the page — poses (`step/tickResults.ts`), wheels, soft
 * vertices, ragdolls' parts, the character's feet — is kept by this rule.
 */
export function rewriteRecord(
  words: Uint32Array,
  at: number,
  befores: Uint32Array,
  beforeAt: number,
  fresh: Uint32Array,
  from: number,
  size: number,
  stepped: boolean,
) {
  let moved = stepped
  if (stepped) for (let k = 0; k < size; k++) befores[beforeAt + k] = words[at + k]
  else for (let k = 0; k < size && !moved; k++) moved = words[at + k] !== fresh[from + k]
  if (moved && !stepped) for (let k = 0; k < size; k++) befores[beforeAt + k] = fresh[from + k]
  for (let k = 0; k < size; k++) words[at + k] = fresh[from + k]
}

/** The soft-body vertices of one tick (`SOFT_STATE_WORDS` records, 3 words a vertex). */
export function createSoftTick() {
  return createRecordTick(SOFT_STATE_WORDS, 3)
}

/**
 * The vehicles' state of one tick (`vehicleLayout.ts`): a vehicle at rest is written by the module
 * only as it comes to rest (`vehicles.cpp`), so the tick holds only the vehicles that moved. Each
 * step's records are kept too, in their order (`TickRecords.steps`): the tyre marks are laid step
 * by step, whatever the steps a tick takes.
 */
export function createVehicleTick() {
  return createRecordTick(VEHICLE_STATE_WORDS, WHEEL_STATE_WORDS, true)
}

/** The ragdolls' state of one tick (`ragdollLayout.ts`): a resting ragdoll is written by the module
 *  only as it comes to rest, an animated one never (`ragdoll.cpp`). */
export function createRagdollTick() {
  return createRecordTick(RAGDOLL_STATE_WORDS, PART_POSE_WORDS)
}

/** Words of the character's feet in a tick (`createFeetTick`): `x, y, z`, the slot of the
 *  kinematic body that carries them, -1 none, then `x, y, z` in that body's frame. */
export const FEET_WORDS = 7

/** The character's feet of one tick: one record (id 0, one item of `FEET_WORDS` words). */
export function createFeetTick() {
  const tick = createRecordTick(2, FEET_WORDS),
    record = new Uint32Array(2 + FEET_WORDS),
    feet = new Float32Array(record.buffer, 8, FEET_WORDS)
  record[1] = 1
  return {
    /** Keeps the feet of a run's character state (`jolt_character`: present, then `x, y, z`, and
     *  past its ground and crouch, its carrier and the feet on it), `stepped` when it took a step;
     *  none without a character. */
    gather(state: Float32Array, stepped: boolean) {
      if (!state[STATE_AT.present]) return
      feet.set(state.subarray(STATE_AT.feet, STATE_AT.feet + 3))
      feet.set(state.subarray(STATE_AT.carrier, STATE_AT.onCarrier + 3), 3)
      tick.gather(record, stepped)
    },
    take: tick.take,
  }
}

/**
 * The records of one tick in the physics worker, `head` words (`id, count, …`) then `count` items
 * of `item` words: each run's records kept, a record's later copy written over its earlier one
 * by id (`rewriteRecord`), so the page hears every record the tick wrote once, where its last step
 * left it, and, of a record two steps wrote, its copy of the step before beside it
 * (`TickRecords.befores`): the page draws it between its last two steps as it draws the bodies.
 * Where `everyStep`, each run that took a step also keeps its records whole after the last's
 * (`TickRecords.steps`). The words grow to the tick's size once, and are reused.
 */
function createRecordTick(head: number, item: number, everyStep = false) {
  let words = new Uint32Array(0),
    befores = new Uint32Array(0),
    steps = new Uint32Array(0),
    length = 0,
    stepsLength = 0,
    twice = false
  const at = new Map<number, number>()
  return {
    /** Keeps the records of a run, `stepped` when it took a step. */
    gather(fresh: Uint32Array, stepped: boolean) {
      if (everyStep && stepped && fresh.length) {
        steps = resized(steps, stepsLength + fresh.length)
        steps.set(fresh, stepsLength)
        stepsLength += fresh.length
      }
      for (let from = 0; from < fresh.length;) {
        const id = fresh[from],
          size = head + fresh[from + 1] * item
        let to = at.get(id)
        if (to === undefined) {
          at.set(id, (to = length))
          length += size
          words = resized(words, length)
          befores = resized(befores, length)
          words.set(fresh.subarray(from, from + size), to)
          befores[to] = noBefore(id)
        } else {
          rewriteRecord(words, to, befores, to, fresh, from, size, stepped)
          twice ||= befores[to] === id
        }
        from += size
      }
    },
    /** The tick's records, copied out (`null` when none), and the tick emptied. */
    take(): TickRecords | null {
      const out = length
        ? {
            words: words.slice(0, length),
            befores: twice ? befores.slice(0, length) : null,
            steps: stepsLength ? steps.slice(0, stepsLength) : null,
          }
        : null
      ;[length, stepsLength, twice] = [0, 0, false]
      at.clear()
      return out
    },
  }
}
