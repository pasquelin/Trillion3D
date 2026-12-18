import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { PhysicsBudget } from '../../../../sdk-core/src/physics/options.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { createPhysicsBodies } from '../bodies/bodies.ts'
import type { createPhysicsJoints } from '../joint/joints.ts'
import type { createJointList } from '../joint/jointList.ts'
import type { createCharacterPort } from '../character/physicsCharacter.ts'
import type { createPhysicsPoses } from '../poses.ts'
import type { PhysicsStats } from '../protocol.ts'
import type { SessionState, WorkerLink } from './sessionLink.ts'
import type { startPhysicsWorker } from '../sessionWorker.ts'
import type { createSoftVertices } from '../soft/softVertices.ts'
import type { createStepClock } from '../step/stepClock.ts'
import type { createTileStreamer } from '../tiles/tiles.ts'
import type { createPhysicsVehicles } from '../vehicle/vehicles.ts'
import type { createPendingPushes } from './sessionPushes.ts'
import type { createPendingFields } from './sessionFields.ts'
import type { createPhysicsView } from '../view.ts'
import type { SessionRagdolls } from './ragdollHook.ts'
import type { Carry } from './sessionCarry.ts'
import type { StepHooks } from '../step/stepHooks.ts'
import type { createStepReads } from '../step/stepReads.ts'

/** Asks a scene query of a session, answered to `answer`, or refused to `refuse` (`ask`,
 *  `sessionControls.ts`); handed over (`transfer`) or copied. */
export type AskQuery = (
  type: 'cast' | 'overlap',
  query: Uint32Array,
  transfer: boolean,
  answer: (hits: Uint32Array) => void,
  refuse?: (error: EngineError) => void,
) => void

/** The joints and vehicles `world.physics.add` holds: made once their bodies are simulated. */
export type WantedPhysics = Pick<ReturnType<typeof createJointList>, 'joints' | 'vehicles'>

/** What one session is made of, handed to the parts that drive it (`session.ts`). */
export interface SessionParts {
  root: Object3D
  budget: Readonly<PhysicsBudget>
  invalidate: () => void
  failed: (error: EngineError, fatal?: boolean) => void
  wanted: WantedPhysics
  s: SessionState
  link: WorkerLink
  writer: CommandWriter
  clock: ReturnType<typeof createStepClock>
  stale: Set<Object3D>
  /** The meshes with physics and the models that came into the scene since its bodies were last
   *  reconciled, as they came, and the models whose `collision` changed: what a reconcile reads.
   *  None until the session's first, which reads the whole scene. */
  arrived?: Object3D[]
  poses: ReturnType<typeof createPhysicsPoses>
  bodies: ReturnType<typeof createPhysicsBodies>
  joints: ReturnType<typeof createPhysicsJoints>
  /** The forces and torques the page applied, sent by the next frame. */
  pushes: ReturnType<typeof createPendingPushes>
  /** The regions of height fields the page wrote, sent by the next frame to a ready worker. */
  fields: ReturnType<typeof createPendingFields>
  vehicles: ReturnType<typeof createPhysicsVehicles>
  /** The page's hooks run at each fixed step (`world.physics.onStep`), the world's: a session
   *  opened again runs the same. */
  hooks: StepHooks
  /** What the page reads of each tick, lagging the steps the hooks run at while one is held. */
  reads: ReturnType<typeof createStepReads>
  soft: ReturnType<typeof createSoftVertices>
  view: ReturnType<typeof createPhysicsView>
  stats: PhysicsStats
  /** The character's inner capsule is the slot past the page's; its contacts name the camera. */
  touched: { id: number; eye: Object3D | null }
  /** The node an engine id names — the model of a tile, cooked or ragdoll body, the mesh of a
   *  body, the character's camera for its inner capsule —, or `null`: what a contact tells the
   *  other side, and a scene query its hit. */
  objectOf: (id: number) => Object3D | null
  worker: ReturnType<typeof startPhysicsWorker>
  tiles: ReturnType<typeof createTileStreamer>
  /** The scene queries asked and not answered yet, by id: their answer, and their refusal, told
   *  instead when the session ends first. */
  casts: Map<number, { answer: (hits: Uint32Array) => void; refuse: (error: EngineError) => void }>
  character: ReturnType<typeof createCharacterPort>
  /** Its ragdolls, once the ragdoll family has loaded and the scene was reconciled since
   *  (`ragdollHook.ts`); `null` in a world that never asked for one. */
  ragdolls: SessionRagdolls | null
  /** A body leaves: its joints and vehicles with it; out for good, they break. */
  retire: (index: number, forGood?: boolean) => void
  onReady: () => void
  /** The world of the session this one was opened in place of, which it waits for before it
   *  sends anything (`carryIn`), then holds until its worker's first results (`receiveResults`):
   *  until then, what it hands on whole; null after, or when it replaced none. */
  carried: Carry | null
  /** What this session hands the session opened in its place (`carryOut`): asked of its worker,
   *  which outlives the session until it answers, or its own `carried` handed on whole. */
  kept: Carry | null
  /** The session opened in this one's place once it ended (`dispose`): the queries still waiting
   *  for this one's worker are asked of it instead. Null while it runs, or once it ended for good. */
  next: (() => { ask: AskQuery } | null) | null
  /** The session is ready — its worker said so and the world it carries over is in —; refused
   *  when the session ended first (`onEnded`). */
  started: Promise<void>
  /** The session ended before its worker said it is ready: `started` refused with `error`. */
  onEnded: (error: EngineError) => void
}
