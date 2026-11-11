/**
 * The world's physics state (`worldPhysics.ts`): its scene and envelopes, its gravity, clock and
 * water, and the session's life — fetched on enable, ended on disable or on a fatal error.
 */
import type { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import type { WaterSpec } from '../../../sdk-core/src/fluids/buoyancy.ts'
import type { WaterSurface } from '../../../sdk-core/src/fluids/waterSurface.ts'
import {
  DEFAULT_RESTITUTION_THRESHOLD,
  GRAVITY_PRESETS,
  PHYSICS_STEP,
  physicsBudgetOf,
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
  budget: ReturnType<typeof physicsBudgetOf>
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
  /** The fixed step, s, and the restitution threshold, m/s²: set when the world is made. */
  timing: { readonly step: number; readonly restitutionThreshold: number }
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
    budget: physicsBudgetOf(settings.budget),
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
    timing: Object.freeze({
      step: physicsStepOf(settings.step ?? PHYSICS_STEP),
      restitutionThreshold: restitutionThresholdOf(
        settings.restitutionThreshold ?? DEFAULT_RESTITUTION_THRESHOLD,
      ),
    }),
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
        s.timing,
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
