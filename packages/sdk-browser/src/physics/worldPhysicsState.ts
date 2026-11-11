/**
 * The world's physics state (`worldPhysics.ts`): its scene and envelopes, its gravity, clock and
 * water, and the session's life — fetched on enable, ended on disable or on a fatal error, opened
 * again when an option it was started with changes (`reopen`).
 */
import type { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import type { WaterSpec } from '../../../sdk-core/src/fluids/buoyancy.ts'
import type { WaterSurface } from '../../../sdk-core/src/fluids/waterSurface.ts'
import {
  DEFAULT_PHYSICS_BUDGET,
  DEFAULT_RESTITUTION_THRESHOLD,
  GRAVITY_PRESETS,
  PHYSICS_STEP,
  physicsBudgetOf,
  physicsBudgetValue,
  type PhysicsBudget,
} from '../../../sdk-core/src/physics/options.ts'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { families } from '../session/host/families.ts'
import { createJointList } from './joints/jointList.ts'
import { createWaterCarry } from './water/waterCarry.ts'
import type { PhysicsSession } from './session/session.ts'
import {
  physicsStepOf,
  restitutionThresholdOf,
  simulationRangeOf,
  type GravityInput,
  type WorldPhysicsOptions,
} from './worldPhysicsOptions.ts'
import { log } from '../diagnostic/events/log.ts'

/** What the world's physics holds: its scene and envelopes, its gravity, joints and carried
 *  meshes, the session running — if any — and what the handle set. */
export type PhysicsState = {
  root: Object3D
  invalidate: () => void
  /** The envelopes, live (`world.budget.physics`): a value written that differs opens the
   *  session again (`liveBudget`). */
  budget: PhysicsBudget
  gravity: Vector3
  carry: ReturnType<typeof createWaterCarry>
  joints: ReturnType<typeof createJointList>
  session: PhysicsSession | null
  wanted: boolean
  paused: boolean
  /** Whether the world's clock is paused (`world.clock.paused`): the simulation stands as
   *  `paused` makes it, its own pause kept. */
  held: boolean
  /** Whole steps asked of the paused simulation (`step`) no session took yet. */
  stepping: number
  timeScale: number
  range: ReturnType<typeof simulationRangeOf>
  /** The fixed step, s, and the restitution threshold, m/s²: the world's options, written live
   *  since (`setFixedStep`, `setRestitutionThreshold`); a session holds a copy of those it was
   *  started with. */
  timing: { step: number; restitutionThreshold: number }
  water: WaterSpec | null
  surface: WaterSurface | null
  error: EngineError | null
  /** Told when a session starts or ends (the character). */
  watcher: (() => void) | null
  /** Whether turning the physics on starts its session: not in a headless world, whose physics
   *  holds what its page writes and simulates nothing (`worldParts`). */
  starts: boolean
}

export function physicsState(
  invalidate: () => void,
  root: Object3D,
  settings: WorldPhysicsOptions,
  starts = true,
) {
  const state: PhysicsState = {
    root,
    invalidate,
    budget: liveBudget(() => reopen(state), physicsBudgetOf(settings.budget)),
    gravity: new Vector3(),
    carry: createWaterCarry(root),
    joints: createJointList(() => {
      state.session?.structure()
      invalidate()
    }),
    session: null,
    wanted: false,
    paused: false,
    held: false,
    stepping: 0,
    timeScale: 1,
    range: simulationRangeOf(settings.simulationRange ?? null),
    timing: {
      step: physicsStepOf(settings.step ?? PHYSICS_STEP),
      restitutionThreshold: restitutionThresholdOf(
        settings.restitutionThreshold ?? DEFAULT_RESTITUTION_THRESHOLD,
      ),
    },
    water: null,
    surface: null,
    error: null,
    watcher: null,
    starts,
  }
  return state
}

/** The surface clocked at the simulation's time: still without a session, as the worker's. */
export const clocked = (s: PhysicsState) =>
  s.water ? s.surface!.setTime(s.session?.waterTime() ?? 0) : null

/** Whether the simulation's time stands: its own pause, or the world's (`held`). */
export const stands = (s: PhysicsState) => s.paused || s.held

/** The clock the handle set — and the steps asked of it — standing while the world's does, handed
 *  to the session, if one runs. */
export function clock(s: PhysicsState) {
  s.session?.setClock(stands(s), s.timeScale)
  if (s.session && s.stepping) s.session.step(s.stepping)
  if (s.session) s.stepping = 0
  s.invalidate()
}

export const setGravity = ({ gravity }: PhysicsState, g: GravityInput) =>
  typeof g === 'string' ? gravity.set(0, -GRAVITY_PRESETS[g], 0) : gravity.set(g.x, g.y, g.z)

function failed(s: PhysicsState, cause: EngineError, fatal = false) {
  s.error = cause
  log.error('physics failed', cause)
  // The simulation stopped: its session ends and sends nothing more; `enabled` reads false.
  if (fatal) enable(s, false)
}

/** The session's code is a family on demand (`../session/host/families.ts`): a world without physics
 *  loads none of it; one that could not load is `FAMILY_LOAD_FAILED`, asked again next time. */
const start = (s: PhysicsState) =>
  families.physics.load().then(
    ({ createPhysicsSession }) => {
      if (!s.wanted || s.session) return
      const frozen = Object.freeze({ ...s.budget }) // sizes the session's arrays for its life
      const session = createPhysicsSession(
        s.root,
        frozen,
        s.invalidate,
        (cause: EngineError, fatal?: boolean) => failed(s, cause, fatal),
        s.joints,
        s.gravity,
        Object.freeze({ ...s.timing }),
      )
      s.session = session
      session.writer.gravity(s.gravity.elements)
      if (s.water) session.setWater(s.water)
      clock(s)
      s.watcher?.()
    },
    (cause: EngineError) => failed(s, cause, true),
  )

export function enable(s: PhysicsState, on: boolean) {
  if (on === s.wanted) return
  s.wanted = on
  if (on) {
    if (s.starts) void start(s)
  } else {
    s.session?.dispose()
    s.session = null
    s.watcher?.()
  }
  s.invalidate()
}

/** The session running ended and started again on the options as they stand now — the world's
 *  bodies, joints, vehicles and water kept, each made again where its last step left it, moving as
 *  it moved (`_detach` keeps its velocities) —, as Unreal reads `UPhysicsSettings` again: what one
 *  step a session was opened at cannot change in it. None running — off, or starting — there is
 *  nothing to end, and the session to come reads them all. */
export function reopen(s: PhysicsState) {
  if (!s.session) return
  s.session.dispose()
  s.session = null
  s.watcher?.()
  void start(s)
  s.invalidate()
}

/** The fixed step written live (`world.physics.fixedStep`): every rate a session holds is
 *  reckoned with it — its clock, its soft bodies' bend floors, its vehicles' anti-roll bars —, so
 *  a step that differs opens the session again (`reopen`). */
export function setFixedStep(s: PhysicsState, seconds: number) {
  const step = physicsStepOf(seconds)
  if (step === s.timing.step) return
  s.timing.step = step
  reopen(s)
}

/** The restitution threshold written live (`world.physics.restitutionThreshold`): the running
 *  session takes it from its next step, as Jolt reads `mMinVelocityForRestitution` at each step's
 *  contacts — no body made again. */
export function setRestitutionThreshold(s: PhysicsState, acceleration: number) {
  const threshold = restitutionThresholdOf(acceleration)
  if (threshold === s.timing.restitutionThreshold) return
  s.timing.restitutionThreshold = threshold
  s.session?.setRestitutionThreshold(threshold)
}

/** `values` as the world's live envelopes (`world.budget.physics`): each key an accessor whose
 *  write is checked as `createWorld`'s (`physicsBudgetValue`) and, differing, tells `changed` — a
 *  session sizes its module and its arrays once, by them —; sealed, so a key that is no budget is
 *  refused (`TypeError`). */
function liveBudget(changed: () => void, values: PhysicsBudget): PhysicsBudget {
  const live = {} as PhysicsBudget
  for (const key of Object.keys(DEFAULT_PHYSICS_BUDGET) as (keyof PhysicsBudget)[])
    Object.defineProperty(live, key, {
      enumerable: true,
      get: () => values[key],
      set(value: number) {
        if (physicsBudgetValue(key, value) === values[key]) return
        values[key] = value
        changed()
      },
    })
  return Object.seal(live)
}

/** The envelopes written whole (`world.physics.budget`): `budget` over the defaults, as
 *  `createWorld` takes it, each key that differs written to the live ones — the session opened
 *  again once, whatever their count. */
export function setBudget(s: PhysicsState, budget: Partial<PhysicsBudget>) {
  if (typeof budget !== 'object' || budget === null || Array.isArray(budget))
    throw new TypeError(`physics.budget must be an object of budgets, not ${String(budget)}.`)
  Object.assign(s.budget, physicsBudgetOf(budget))
}
