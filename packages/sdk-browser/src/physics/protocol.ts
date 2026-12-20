import { ASLEEP_BIT, EVENT_WORDS, POSE_WORDS } from '../../../sdk-core/src/physics/layout.ts'
import { MAX_CATCH_UP_STEPS, type PhysicsBudget } from '../../../sdk-core/src/physics/options.ts'
import type { WaterSpec } from '../../../sdk-core/src/fluids/buoyancy.ts'
import type { EngineErrorCode } from '../../../sdk-core/src/contracts/errorCodes.ts'
import type { StaticTree } from '../../../physics-jolt-wasm/drivers/debris-gpu/worker.ts'
import type { JoltThreadStart } from './joltThreads.ts'
import type { CharacterReport } from './character/characterDriver.ts'
import type { CharacterCarry } from './character/driverCarry.ts'
import type { CharacterSettings } from '../../../sdk-core/src/collision/characterSettings.ts'
import type { CharacterInput } from '../../../sdk-core/src/collision/characterDrive.ts'

/** What the page tells the physics worker. */
export type ToPhysics =
  | {
      type: 'start'
      protocol: number
      /** URL of `joltPhysics.wasm`, or of `joltPhysicsThreads.wasm` when `threads` is above 1. */
      wasm: string
      budget: PhysicsBudget
      /** Threads that step the module, the worker's included (`budget.threads`, capped). */
      threads: number
      /** Seconds of one fixed step: the page's clock owes them (`step/stepClock.ts`), the worker
       *  takes them. */
      step: number
      /** The acceleration below which a contact does not bounce, m/s² (`jolt_init`). */
      restitutionThreshold: number
      /** How far bodies sink into each other before their contacts push them apart, m
       *  (`jolt_penetration_slop`, written once the module started). */
      penetrationSlop: number
      /** Two result buffers, exchanged back and forth. */
      buffers: ArrayBuffer[]
    }
  /** A frame's commands, applied before the next step. */
  | { type: 'commands'; words: Uint32Array<ArrayBuffer> }
  /** A frame's time: the page's clock stands `to` fixed steps from its start, `steps` of them
   *  this frame's (`step/stepClock.ts`); the steps before them passed while the page sent nothing, the
   *  world at rest. None, the clock standing still: the commands sent before it run in place.
   *  `apart`: a step the page's hooks wrote for (`onStep`), whose state the page reads on its own —
   *  it takes a tick of its own, never shared with the step before it. */
  | { type: 'advance'; to: number; steps: number; apart?: boolean }
  /** The body of water the bodies float in (`fluids/buoyancy.ts`), or none; its waves start at 0 s
   *  when the page's clock stands `at` steps from its start. */
  | { type: 'water'; water: WaterSpec | null; at: number }
  /** The acceleration below which a contact does not bounce, m/s², from the next step on
   *  (`jolt_restitution`): the world's `restitutionThreshold` written live. */
  | { type: 'restitution'; threshold: number }
  /** How far bodies sink into each other before their contacts push them apart, m, from the next
   *  step on (`jolt_penetration_slop`): the world's `penetrationSlop` written live. */
  | { type: 'penetrationSlop'; slop: number }
  /** The fixed step, s, from the next step on (`jolt_fixed_step`): the world's `fixedStep` written
   *  live, the steps of the advances sent before it taken at the last one. `at` is the page's
   *  step the worker stands at when it reads this, the water's waves re-reckoned there so that
   *  they run on unbroken. */
  | { type: 'fixedStep'; step: number; at: number }
  /** Scene queries (`CAST_WORDS` each), answered against the last step by a `cast` reply. */
  | { type: 'cast'; id: number; query: Uint32Array }
  /** Ignore set `set` written (`jolt_ignore_set`): the engine ids, sorted, the queries after it
   *  that name it pass through — a possessed avatar's bodies. */
  | { type: 'ignore'; set: number; ids: Uint32Array }
  /** An overlap query (`OVERLAP_WORDS`), answered against the last step by an `overlap` reply. */
  | { type: 'overlap'; id: number; query: Uint32Array }
  /** The tree of the compiled tile in slot `index`, for the GPU debris alone (`debris/tileTrees.ts`): the
   *  restored shape `handle` at `scale`, placed by `position` and `rotation`. Told by a `tileTree` reply
   *  under the number `ask` once the commands sent before have run: its restore is one. A later
   *  question of the same slot takes its place. */
  | {
      type: 'tileTree'
      index: number
      ask: number
      handle: number
      position: number[]
      rotation: number[]
      scale: number[]
      friction: number
      restitution: number
    }
  /** The triangles of the shape `handle`, kept for the trees of its other placements, may go. */
  | { type: 'tileForget'; handle: number }
  /** The world's character: its settings (`null` removes it), the downward pull the world's
   *  gravity gives it in m/s² (`characterGravity`), and its feet when it is put there. */
  | {
      type: 'character'
      settings: CharacterSettings | null
      gravity: number
      feet: number[] | null
    }
  /** The character's keys, and the jump presses counted since it began. */
  | { type: 'input'; input: CharacterInput; jumps: number }
  /** A result buffer the page has read, handed back. */
  | { type: 'buffer'; buffer: ArrayBuffer }
  /** The run-time state the session opened in this one's place takes on (`carry.cpp`): of the
   *  soft bodies and ragdoll parts by engine id, of the vehicles by id, as the steps sent before it
   *  leave them; answered by a `carried` reply, with the character's drive. */
  | { type: 'carryOut'; bodies: Uint32Array; vehicles: Uint32Array }
  /** What the `carried` reply of the session this one replaces held, read into the same things by
   *  their ids here, in its order (`0xFFFFFFFF`: not made here), after the next step's commands
   *  make them and before it steps; the character's drive taken on by the next body made. */
  | {
      type: 'carry'
      words: Uint32Array
      bodies: Uint32Array
      vehicles: Uint32Array
      character: CharacterCarry | null
    }
  /** Sent by the worker to a worker of its own: run one of the module's threads. */
  | JoltThreadStart

/**
 * A tick's records of one kind (`recordTick.ts`), `id, count, …` then `count` items each: in
 * `words`, each where its last step left it; in `befores`, at the same words, a record the tick's
 * step before wrote too as that step left it, any other's id word inverted, naming none (`null`
 * when the tick wrote none twice). The page draws between the two (`step/twoSteps.ts`). The
 * vehicles' alone hold `steps`: the records each step of the tick wrote, whole, one step's after
 * the step's before (`null` when no run took a step), which the tyre marks are laid from step by
 * step (`vehicle/vehicles.ts`, `lay`).
 */
export interface TickRecords {
  words: Uint32Array
  befores: Uint32Array | null
  steps?: Uint32Array | null
}

/** One tick's results: the poses and events of every step it took, in one buffer. */
export interface PhysicsResults {
  type: 'results'
  buffer: ArrayBuffer
  /** Pose records from the buffer's start, event records from `eventsAt` (`layout.ts`), the
   *  page's step of each from `eventStepsAt`. */
  poses: number
  events: number
  /** Enters dropped past `budget.contactEvents` in one step. */
  dropped: number
  /** Fixed steps taken. */
  steps: number
  /** The page's step the simulation stands at after them (`advance.to`): the state its poses
   *  hold. */
  step: number
  /** Whether the world rests after them — every body asleep, no leave owed, the character
   *  still —: it steps no more until the page sends something that wakes it. */
  resting: boolean
  /** The page's messages that may wake the world the worker had run by then (commands, the
   *  character, keys): a rest the page sent more since says nothing of them. */
  heard: number
  /** Worker milliseconds spent in the module during this tick: its own clock, never the page's. */
  stepMs: number
  /** Worker milliseconds of the tick's slowest fixed step, on the same clock. */
  stepMaxMs: number
  /** Bodies awake after the tick. */
  active: number
  /** The character after the tick, when it has one and it stepped; its feet, as a record of one
   *  item of 3 words (`recordTick.ts`). */
  character: CharacterReport | null
  feet: TickRecords | null
  /** Each vehicle the tick wrote (`vehicleLayout.ts`); a parked one is not written: `null` when
   *  none. */
  vehicles: TickRecords | null
  /** The soft bodies the tick moved (`softLayout.ts`), or `null` when none moved. */
  soft: TickRecords | null
  /** The simulated ragdolls the tick moved (`ragdollLayout.ts`), or `null` when none moved. */
  ragdolls: TickRecords | null
  /** Command buffers the worker ran since its last results, handed back for the page to fill
   *  again (`CommandWriter.recycle`). */
  spent: ArrayBuffer[]
}

/**
 * What the physics worker tells the page. An error names a code (`PHYSICS_BUDGET`,
 * `PHYSICS_FAILED`, `PHYSICS_DIVERGED`); a fatal one stopped the simulation, and one with `bodies`
 * refused those bodies alone (their engine ids).
 */
export type FromPhysics =
  | { type: 'ready' }
  | PhysicsResults
  /** An advance found the world at rest after the page's first `heard` waking messages: the
   *  simulation stands at `step`, and steps no more. */
  | { type: 'rest'; step: number; heard: number }
  /** The hits of a `cast` request (`HIT_WORDS` each), in its order. */
  | { type: 'cast'; id: number; hits: Uint32Array }
  /** The bodies an `overlap` request meets (`OVERLAP_HIT_WORDS` each). */
  | { type: 'overlap'; id: number; hits: Uint32Array }
  /** The tree question `ask` of slot `index` wanted, its buffers transferred, and the triangles the
   *  module reads of its shape: 0 where it reads none. No tree where none of them has an area. */
  | { type: 'tileTree'; index: number; ask: number; triangles: number; tree?: StaticTree }
  /** The state a `carryOut` asked for, in words only a module reads, and the character's drive. */
  | { type: 'carried'; words: Uint32Array; character: CharacterCarry | null }
  /** The joints a step broke, by id (`JOINT_WORDS`): the module took them out. */
  | { type: 'broken'; joints: number[] }
  /** The kinematic bodies a step added, by engine id, and the centre of mass of the shape the
   *  module built each on, three numbers a body (`centred` of `joltModule.ts`). */
  | { type: 'centred'; bodies: number[]; centres: number[] }
  | { type: 'error'; code: EngineErrorCode; message: string; fatal: boolean; bodies?: number[] }

/** Word where a result buffer's earlier poses start: after one pose per body. Record `r` there
 *  is the pose of record `r`'s body one step before it (`step/tickResults.ts`). */
export const beforesAt = (budget: Pick<PhysicsBudget, 'bodies'>) => budget.bodies * POSE_WORDS

/** Whether the earlier-state word `before` beside a record whose id word is `id` holds its state a
 *  step before: one the tick met once has its id word inverted there (`~id`), naming none. A
 *  pose's sleep bit may change between the two steps. */
export const keptBefore = (id: number, before: number) => ((id ^ before) & ~ASLEEP_BIT) === 0

/** Word where a result buffer's events start: after two poses per body. */
export const eventsAt = (budget: PhysicsBudget) => 2 * beforesAt(budget)

/** Most events one result buffer holds: `MAX_CATCH_UP_STEPS` steps' worth. */
const eventsHeld = (budget: PhysicsBudget) => budget.contactEvents * MAX_CATCH_UP_STEPS

/** Word where a result buffer's event steps start, after its events: the page's step of each
 *  event record — the step whose run found it —, one word each, in their order. */
export const eventStepsAt = (budget: PhysicsBudget) =>
  eventsAt(budget) + eventsHeld(budget) * EVENT_WORDS

/**
 * Words of one result buffer: every body's pose once, its pose a step before when the tick took
 * that step too, then `MAX_CATCH_UP_STEPS` steps' worth of events, and the step of each. A tick
 * writes one pose per body at most (a later step overwrites an earlier one), and steps no more
 * once the next step's events might not fit: nothing is ever cut.
 */
export const resultWords = (budget: PhysicsBudget) => eventStepsAt(budget) + eventsHeld(budget)

/** What the world's physics reports: counts from the last tick, and both clocks apart. */
export interface PhysicsStats {
  /** Bodies the simulation holds. */ bodies: number
  /** Bodies awake after the last tick. */ active: number
  /** Worker milliseconds per fixed step, last tick: the worker's clock, never added to the page's. */
  stepMs: number
  /** Worker milliseconds of the slowest fixed step of the last tick: a slow step the mean hides. */
  stepMaxMs: number
  /** Page milliseconds the physics took in the last frame (the `physics` CPU stage). */
  mainMs: number
  /** Poses the last tick sent back. */ poses: number
  /** Contact events the last tick sent back. */ events: number
  /** `enter` events dropped since the physics started, past `budget.physics.contactEvents` in
   *  one step (their `leave` is never sent). */
  droppedEvents: number
}

/** The stats of a world whose physics holds nothing yet. */
export const emptyPhysicsStats = (): PhysicsStats => ({
  bodies: 0,
  active: 0,
  stepMs: 0,
  stepMaxMs: 0,
  mainMs: 0,
  poses: 0,
  events: 0,
  droppedEvents: 0,
})
