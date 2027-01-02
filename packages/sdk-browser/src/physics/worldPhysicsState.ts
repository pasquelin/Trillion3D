/**
 * The world's physics state (`worldPhysics.ts`): its scene and envelopes, its gravity, clock and
 * water, and the session's life — fetched on enable, ended on disable or on a fatal error, opened
 * again when the envelopes it was sized by change (`reopen`).
 */
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import type { ObjectPhysics } from '../../../sdk-core/src/physics/objectPhysics.ts'
import type { WaterSpec } from '../../../sdk-core/src/fluids/buoyancy.ts'
import { WaterSurface } from '../../../sdk-core/src/fluids/waterSurface.ts'
import {
  DEFAULT_PHYSICS_BUDGET,
  GRAVITY_PRESETS,
  physicsBudgetOf,
  physicsBudgetValue,
  type PhysicsBudget,
} from '../../../sdk-core/src/physics/options.ts'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { families } from '../session/host/families.ts'
import { createJointList } from './joint/jointList.ts'
import { createWaterCarry, everyWave, type WaterSight } from './water/waterCarry.ts'
import type { PhysicsSession } from './session/session.ts'
import type { Carry } from './session/sessionCarry.ts'
import { createStepHooks, type StepHooks } from './step/stepHooks.ts'
import {
  gpuDebrisOf,
  penetrationSlopOf,
  physicsStepOf,
  restitutionThresholdOf,
  simulationRangeOf,
  timingOf,
  type PhysicsTiming,
  type GravityInput,
  type WorldPhysicsOptions,
} from './worldPhysicsOptions.ts'
import { log } from '../diagnostic/events/log.ts'
import { nothing } from '../../../sdk-core/src/runtime/nothing.ts'

/** What the world's physics holds: its scene and envelopes, its gravity, joints and carried
 *  meshes, the session running — if any — and what the handle set. */
export type PhysicsState = {
  root: Object3D
  invalidate: () => void
  /** The envelopes, live (`world.budget.physics`): a value written that differs opens the
   *  session again (`liveBudget`). */
  budget: PhysicsBudget
  /** Writes the envelopes whole (`liveBudget`): one session opened for them all. */
  writeBudget: (budget: Partial<PhysicsBudget>) => void
  /** Bodies taken out — asleep decorative or refused ones —, their mesh left where it came to
   *  rest until their `physics` is set again: kept by every session, the one a reopen starts
   *  too (`createPhysicsBodies`). */
  retired: WeakSet<ObjectPhysics>
  gravity: Vector3
  carry: ReturnType<typeof createWaterCarry>
  joints: ReturnType<typeof createJointList>
  /** The page's hooks run at each fixed step (`onStep`): every session runs them. */
  hooks: StepHooks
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
  /** The fixed step, s, the restitution threshold, m/s², and the penetration slop, m: the world's
   *  options, written live since (`setFixedStep`, `setRestitutionThreshold`, `setPenetrationSlop`);
   *  a session holds a copy of those it was started with. */
  timing: PhysicsTiming
  /** Whether decorative bodies fly on the GPU (`WorldPhysicsOptions.gpuDebris`). */
  gpuDebris: boolean
  water: WaterSpec | null
  surface: WaterSurface | null
  /** The world's water where no waves carry it (`SceneLink.flatWater`), at the time of `surface`;
   *  without a water set, at the seconds a view showed it for (`runWater`). */
  flat: WaterSurface
  /** Whether a view shows a mesh move with the water's time (`WaterSight`). */
  sight: WaterSight
  /** Simulated seconds the water has run at the last frame while no session runs (`runWater`): a
   *  session that opens takes them on (`open`), one that ends leaves its own (`end`). */
  waterRun: number
  /** The world's seconds the frame under way spans, as `time` set them. */
  span: number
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
  sight = everyWave,
) {
  const budget = liveBudget(() => reopen(state), physicsBudgetOf(settings.budget))
  const state: PhysicsState = {
    root,
    invalidate,
    ...{ budget: budget.live, writeBudget: budget.write },
    retired: new WeakSet(),
    gravity: new Vector3(),
    carry: createWaterCarry(root),
    joints: createJointList(() => {
      state.session?.structure()
      invalidate()
    }),
    hooks: createStepHooks(),
    session: null,
    wanted: false,
    paused: false,
    held: false,
    stepping: 0,
    timeScale: 1,
    range: simulationRangeOf(settings.simulationRange ?? null),
    timing: timingOf(settings),
    gpuDebris: gpuDebrisOf(settings.gpuDebris),
    water: null,
    surface: null,
    flat: new WaterSurface({ level: 0, waves: [] }),
    sight,
    waterRun: 0,
    span: 0,
    error: null,
    watcher: null,
    starts,
  }
  return state
}

/** The surface at the simulation's time, its waves drawn where they stand (`drawWater`): the running session's, the one buoyancy reads its
 *  waves at, else the time the water runs alone (`runWater`). */
export const clocked = (s: PhysicsState) =>
  s.water ? s.surface!._ahead(s.session ? s.session.waterTime() : s.waterRun) : null

/** What is drawn of `water`, the world's or the flat one of a world that set none, stands no more behind its time: a view shows it (`WaterSight`), or nothing draws it. */
export function drawWater({ flat }: PhysicsState, water: WaterSurface) {
  water.setTime(water.time)
  flat.setTime(water.time)
}

/** The water runs on alone, no session running: the frame's seconds (`span`) more, at the
 *  simulation's scale. Before its first second it waits for a session asked for, whose bodies and
 *  waves then start together. With no water set, the flat water's time runs on, a session or not. */
export function runWater(s: PhysicsState) {
  const run = s.span * s.timeScale
  if (!s.water) s.flat._ahead(s.flat.time + run)
  else if (!s.session && (s.waterRun || !s.wanted || !s.starts)) s.waterRun += run
}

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

/** The physics session's code (`../session/host/families.ts`). */
type PhysicsCode = NonNullable<ReturnType<typeof families.physics.get>>

/** Opens the session on the options as they stand, its water's waves `waterTime` seconds on — the
 *  time they ran alone by default, and the step its first frame draws them behind, so that they
 *  stand where they were drawn —, the world of the session it replaces carried over (`carried`): any throw — envelopes the page
 *  cannot size — fails the physics by name (`failed`, fatal), never left unheard with `enabled`
 *  true and no session. */
function open(
  s: PhysicsState,
  { createPhysicsSession }: PhysicsCode,
  waterTime = s.waterRun && s.waterRun + s.timing.step,
  carried: Carry | null = null,
) {
  // None opens — turned off meanwhile (a pair's leave its end told) —: none takes the carry in.
  if (!s.wanted || s.session) return void carried?.release()
  try {
    const session = createPhysicsSession(
      s.root,
      Object.freeze({ ...s.budget }), // sizes the session's arrays for its life
      s.invalidate,
      (cause: EngineError, fatal?: boolean) => failed(s, cause, fatal),
      s.joints,
      s.gravity,
      Object.freeze({ ...s.timing }),
      s.retired,
      carried,
      s.hooks,
    )
    s.session = session
    session.writer.gravity(s.gravity.elements)
    if (s.water) session.setWater(s.water, waterTime)
    if (s.gpuDebris) void flyDebris(s, session)
    clock(s)
    s.watcher?.()
  } catch (cause) {
    // No session takes the carry in: the ended worker is let go.
    carried?.release()
    const error =
      cause instanceof EngineError ? cause : new EngineError('PHYSICS_FAILED', String(cause))
    failed(s, error, true)
  }
}

/** The GPU debris of `session`, their code a family on demand: until it has loaded, and where it cannot
 *  — told as a notice by the family itself —, decorative bodies go to the worker, as in any world. */
const flyDebris = (s: PhysicsState, session: PhysicsSession) =>
  families.debris.load().then(({ createSessionDebris }) => {
    if (s.session !== session) return
    const world = { gravity: s.gravity.elements, timing: s.timing, flooded: () => !!s.water }
    session.flyDebris((parts) => createSessionDebris(parts, world))
  }, nothing)

/** The session's code is a family on demand (`../session/host/families.ts`): a world without physics
 *  loads none of it; one that could not load is `FAMILY_LOAD_FAILED`, asked again next time. */
const start = (s: PhysicsState) =>
  families.physics.load().then(
    (code) => open(s, code),
    (cause: EngineError) => failed(s, cause, true),
  )

/** The running session ended, if any — gone from the state first, so a handler its end tells (a
 *  pair left) that writes the envelopes opens none twice —, its queries handed to `next` when one
 *  opens in its place: told to who watches it (the character). */
function end(s: PhysicsState, next?: () => PhysicsSession | null) {
  const session = s.session
  // The water runs on from where the last frame drew it.
  if (session && s.water) s.waterRun = session.waterTime()
  s.session = null
  session?.dispose(next)
  s.watcher?.()
}

/** The simulation wanted (`on`: its session started, a headless world's none) or not (its session
 *  ended); nothing when it already stands so. A world's switch reaches it through the physics
 *  module's hooks alone (`PhysicsLife`, `session/world/worldModules.ts`); a fatal failure ends it
 *  here too (`failed`), its module's word left on. */
export function enable(s: PhysicsState, on: boolean) {
  if (on === s.wanted) return
  s.wanted = on
  if (on) {
    if (s.starts) void start(s)
  } else end(s)
  s.invalidate()
}

/** The session running ended and opened again at once on the envelopes as they stand now — the
 *  one option a running simulation cannot take, its module sized by them —, the world carried
 *  over: each body made again where its last step left it, moving as it moved (`_detach` keeps
 *  its velocities); what the page holds no state of read out of the module that ends and into the
 *  new one before its first step (`carry`, `sessionCarry.ts`) — the soft bodies' vertices and
 *  their velocities, the ragdolls' parts moving as they moved, the vehicles' engines, gearboxes,
 *  clutches and wheels, the character's drive —; those taken out kept out (`retired`), every pair
 *  it touched left first, the steps asked of it and its water's time handed on. None running —
 *  off, or starting — there is nothing to end, and the session to come reads them all. */
function reopen(s: PhysicsState) {
  const session = s.session
  if (!session) return
  s.stepping += session.asked()
  const waterTime = session.waterRun()
  const carried = session.carry()
  end(s, () => s.session)
  open(s, families.physics.get()!, waterTime, carried)
  s.invalidate()
}

/** The fixed step written live (`world.physics.fixedStep`): the running session takes it from its
 *  next step, in place (`setStep`), its soft bodies' bend floors and its
 *  vehicles' anti-roll bars set again for it, no body made again. */
export function setFixedStep(s: PhysicsState, seconds: number) {
  const step = physicsStepOf(seconds)
  if (step === s.timing.step) return
  s.timing.step = step
  s.session?.setStep(step)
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

/** The penetration slop written live (`world.physics.penetrationSlop`): the running session takes
 *  it from its next step, as the module reads its contacts' settings at each step. */
export function setPenetrationSlop(s: PhysicsState, metres: number) {
  const slop = penetrationSlopOf(metres)
  if (slop === s.timing.penetrationSlop) return
  s.timing.penetrationSlop = slop
  s.session?.setPenetrationSlop(slop)
}

/** `values` as the world's live envelopes (`world.budget.physics`), and their one write (`write`):
 *  the given keys over the current ones, every one checked as `createWorld`'s before any is written
 *  — a key that is no budget refused (`TypeError`), a value by its rule (`physicsBudgetValue`:
 *  `TypeError`, `RangeError`) —, `changed` told once if any differs, whatever their count — a
 *  session sizes its module and its arrays once, by them. Each key an accessor writing itself so;
 *  sealed, so a key that is no budget is refused there too (`TypeError`). */
function liveBudget(changed: () => unknown, values: PhysicsBudget) {
  const write = (budget: Partial<PhysicsBudget>) => {
    const checked = Object.entries(budget).map(([name, value]) => {
      const key = name as keyof PhysicsBudget
      if (!(key in values))
        throw new TypeError(`Physics budget "${key}" does not exist (world.budget.physics.${key}).`)
      return [key, physicsBudgetValue(key, value)] as const
    })
    let differs = false
    for (const [key, value] of checked)
      if (values[key] !== value) [values[key], differs] = [value, true]
    if (differs) changed()
  }
  const live = {} as PhysicsBudget
  for (const key of Object.keys(DEFAULT_PHYSICS_BUDGET) as (keyof PhysicsBudget)[])
    Object.defineProperty(live, key, {
      enumerable: true,
      get: () => values[key],
      set: (value: number) => write({ [key]: value }),
    })
  return { live: Object.seal(live), write }
}

/** The envelopes written whole (`world.physics.budget`): the given keys over the current ones,
 *  checked and written at once (`liveBudget`), the session opened again once if any differs. */
export function setBudget(s: PhysicsState, budget: Partial<PhysicsBudget>) {
  if (typeof budget !== 'object' || budget === null || Array.isArray(budget))
    throw new TypeError(`physics.budget must be an object of budgets, not ${String(budget)}.`)
  s.writeBudget(budget)
}
