import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { PhysicsBudget } from '../../../../sdk-core/src/physics/options.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { emptyPhysicsStats } from '../protocol.ts'
import { createSessionBodies } from './sessionBodies.ts'
import { createSessionControls } from './sessionControls.ts'
import { createSessionFrame } from './sessionFrame.ts'
import { createSessionState, createWorkerLink } from './sessionLink.ts'
import { listenToWorker } from './sessionMessages.ts'
import type { SessionParts, WantedPhysics } from './sessionParts.ts'
import { startPhysicsWorker } from '../sessionWorker.ts'
import { createPhysicsVehicles } from '../vehicle/vehicles.ts'
import { createSoftVertices } from '../soft/softVertices.ts'
import { createTileStreamer } from '../tiles/tiles.ts'
import { createPhysicsView } from '../view.ts'
import { createCharacterPort, createPhysicsCharacter } from '../character/physicsCharacter.ts'
import { createAvatarProbes } from '../character/avatarProbes.ts'
import { bodiesNear, nearWalk, type NearSources } from '../bodies/bodiesNear.ts'
import { createStepClock } from '../step/stepClock.ts'
import { createStepHooks, type StepHooks } from '../step/stepHooks.ts'
import { createStepReads } from '../step/stepReads.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import type { Carry } from './sessionCarry.ts'
import type { PhysicsTiming } from '../worldPhysicsOptions.ts'

/**
 * One running simulation: the worker, the bodies, the drawn poses. It exists only once physics is
 * enabled — a world without physics creates none, and fetches no byte of the physics module. Its time is the
 * frames' (`stepClock.ts`): each frame's time is set at its start (`time`), the bodies, the
 * wheels, the soft bodies and the character all drawn at it, between their two states
 * (`twoSteps.ts`) at the one fraction `along` reads; then the frame sends its commands and the
 * steps it owes while the world is awake. A world at rest is sent nothing.
 */
export function createPhysicsSession(
  root: Object3D,
  budget: Readonly<PhysicsBudget>,
  invalidate: () => void,
  failed: (error: EngineError, fatal?: boolean) => void,
  /** The joints and vehicles `world.physics.add` holds: made once their bodies are simulated. */
  wanted: WantedPhysics,
  /** The world's gravity, live (`world.physics.gravity`): the character falls under it. */
  gravity: { readonly y: number },
  /** The fixed step, the restitution threshold and the penetration slop (`WorldPhysicsOptions`),
   *  as it starts. */
  timing: Readonly<PhysicsTiming>,
  /** The bodies taken out, the world's: every session keeps them out (`createPhysicsBodies`). */
  retired: WeakSet<ObjectPhysics> = new WeakSet(),
  /** The world of the session this one is opened in place of (`carryOut` there), taken in
   *  before it sends anything (`sessionCarry.ts`); none for a session that replaces none. */
  carried: Carry | null = null,
  /** The page's hooks run at each fixed step (`world.physics.onStep`), the world's. */
  hooks: StepHooks = createStepHooks(),
) {
  const writer = new CommandWriter()
  const clock = createStepClock(timing.step)
  const stale = new Set<Object3D>()
  const s = createSessionState()
  const touched: SessionParts['touched'] = { id: budget.bodies, eye: null }
  const { poses, bodies, joints, retire, pushes } = createSessionBodies(
    { writer, budget, root, pace: clock.pace, stale, s, invalidate, retired, touched },
    wanted,
  )
  const worker = startPhysicsWorker(budget, timing)
  const link = createWorkerLink(s, worker, writer, clock)
  const vehicles = createPhysicsVehicles(writer, bodies, invalidate)
  const parts: SessionParts = {
    ...{ root, budget, invalidate, failed, wanted },
    ...{ s, link, writer, clock, stale, poses, bodies, joints, pushes },
    ...{ vehicles, hooks, reads: createStepReads({ poses, vehicles, bodies }) },
    soft: createSoftVertices(bodies, budget.bodies),
    ...{ view: createPhysicsView(), stats: emptyPhysicsStats(), ragdolls: null },
    ...{ touched, casts: new Map() },
    objectOf: bodies.objectOf,
    worker,
    tiles: createTileStreamer(writer, budget, bodies, invalidate, (error) => failed(error)),
    // The capsule is the slot past the page's bodies (`touched.id`); its sweeps go as the page's.
    character: createCharacterPort(
      link.send,
      link.at,
      () => gravity.y,
      (query, answer) => controls.castTo(query, answer),
      budget.bodies,
    ),
    ...{ retire, carried, kept: null, next: null },
    ...readiness(),
  }
  listenToWorker(parts)
  const controls = createSessionControls(parts)
  // What `bodiesNear` reads, made once: the velocities and the character read anew at each call,
  // the velocities' array swapped while the page's per-step hooks lag the reads (`poses.lag`).
  const near: NearSources = {
    slots: parts.bodies.slots,
    velocity: new Float32Array(0),
    character: null,
  }
  const walk = nearWalk()
  return {
    ...{ stats: parts.stats, writer },
    characterBody: createPhysicsCharacter.bind(null, parts.character),
    /** The moving bodies and the possessed character within `r` metres of `(x, z)` along the
     *  ground, written into `out` from row `at` (`bodiesNear`, `NEAR_BODY_FLOATS` numbers each):
     *  the count written so far. */
    bodiesNear(x: number, z: number, r: number, out: Float32Array, at = 0) {
      near.velocity = parts.bodies.state.velocity
      near.character = parts.character.body
      return bodiesNear(near, walk, x, z, r, out, at)
    },
    ...controls,
    // The possessed avatars' sweeps; the tree's changes heard by them, then by the controls.
    ...createAvatarProbes(parts, controls),
    ...createSessionFrame(parts),
  }
}

/** The worker's word that it is ready (`started`), refused when the session ends first
 *  (`onEnded`): each query waiting on it hears so on its own. */
function readiness() {
  const ready = createDeferred<void>()
  ready.promise.catch(() => {})
  return {
    started: ready.promise,
    onReady: () => ready.resolve(),
    onEnded: (error: EngineError) => ready.reject(error),
  }
}

/** What `createPhysicsSession` returns. */
export type PhysicsSession = ReturnType<typeof createPhysicsSession>
