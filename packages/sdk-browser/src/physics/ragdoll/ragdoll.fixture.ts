import '../../wasm/sdkWasm.fixture.ts'
import assert from 'node:assert/strict'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import {
  DEFAULT_PHYSICS_BUDGET,
  GRAVITY_PRESETS,
  PHYSICS_STEP,
} from '../../../../sdk-core/src/physics/options.ts'
import { createSessionHost } from '../session/sessionHost.ts'
import { createPendingPushes } from '../session/sessionPushes.ts'
import { createPendingFields } from '../session/sessionFields.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_STATE_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { LoadedModel, placeModel } from '../../session/world/models/loadedModel.ts'
import type { Joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import type { Vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { createPhysicsBodies } from '../bodies/bodies.ts'
import { createNodeFollower } from '../followNode.ts'
import { createPhysicsJoints } from '../joint/joints.ts'
import { startModule, thrown } from '../module.fixture.ts'
import { physicsLink } from '../physicsLink.ts'
import { createPhysicsPoses } from '../poses.ts'
import type { createStepClock } from '../step/stepClock.ts'
import { createPhysicsVehicles } from '../vehicle/vehicles.ts'
import { createWaterStep } from '../water/water.ts'
import { makeRagdoll } from './ragdollCode.ts'
import { humanoid } from './ragdollHumanoid.fixture.ts'
import { createSessionRagdolls } from './ragdollSession.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The page side of a world of ragdolls, joints and vehicles, as a session keeps them, with no
 *  module: a frame reconciles what changed — the bodies, the vehicles, the ragdolls, then the
 *  joints, the session's order — and writes the commands a worker takes (`writer`). What fails is
 *  thrown, or told to `failed`. */
export function ragdollPage(
  budget: { ragdolls?: number; bodies?: number } = {},
  failed: (error: unknown) => void = thrown,
) {
  const scene = new Group()
  let dirty = true
  // A node the page moved: its body follows as the session's does (`createNodeFollower`) — a
  // kinematic one driven after it (`createKinematicMoves`), any other placed there.
  let follow: ((node: Object3D) => void) | null = null
  scene._link = physicsLink(null, {
    pose: (node) => follow?.(node),
    posed() {},
    structure: () => void (dirty = true),
    content() {},
    collision: () => void (dirty = true),
  })
  const writer = new CommandWriter()
  const full = { ...DEFAULT_PHYSICS_BUDGET, bodies: 256, ...budget }
  const state = createPhysicsPoses(full.bodies, scene).state
  // A body's page writes — a velocity, an impulse, a wake — sent as a session's host sends them.
  const host = createSessionHost(
    writer,
    () => bodies.meshes,
    () => void (dirty = true),
    () => {},
    createPendingPushes(),
    createPendingFields(),
  )
  const bodies = createPhysicsBodies(writer, full, host, scene, state, {
    fixedStep: PHYSICS_STEP,
  })
  follow = createNodeFollower(bodies, writer, { moved() {} }, () => {}, failed, scene)
  const joints = createPhysicsJoints(writer, bodies, () => {})
  const vehicles = createPhysicsVehicles(writer, bodies, () => {})
  // The page's waking messages sent (`SessionState.wakes`): each frame's commands one.
  const s = { wakes: 0 }
  const ragdolls = createSessionRagdolls({
    writer,
    bodies,
    root: scene,
    budget: full,
    invalidate() {},
    failed,
    s,
  })
  const view = { eye: [0, 1.5, 6], reach: 1000 }
  /** The joints and the vehicles held, as `world.physics.add` holds them. */
  const wanted = new Set<Joint>()
  const driven = new Set<Vehicle>()
  return {
    scene,
    bodies,
    writer,
    ragdolls,
    /** Its joints, as a session keeps them: told the ones a step broke (`broke`). */
    joints,
    wanted,
    vehicles,
    driven,
    budget: full,
    view,
    s,
    /** A humanoid placed at `x, z` — another placement of `of`'s model, when given —, and its
     *  ragdoll (`asset`, its own by default). */
    place(x = 0, z = 0, of?: LoadedModel) {
      const { model, asset } = of
        ? { model: placeModel(of), asset: of.record.ragdoll! }
        : humanoid()
      model.position.set(x, 0, z)
      scene.add(model)
      return { model, asset, ragdoll: makeRagdoll(model) as Ragdoll }
    },
    /** A frame's page side: the scene reconciled when it changed, the frame's ragdolls — the frame
     *  owing `steps` fixed steps, one by default: a page drawn slower than the physics steps, or a
     *  frame catching up, owes more —, its commands sent in a waking message (`s.wakes`). */
    frame(seconds = PHYSICS_STEP, steps = 1) {
      if (dirty) {
        bodies.reconcile(new Set(), failed)
        vehicles.reconcile(driven)
        ragdolls.reconcile()
        joints.reconcile(wanted)
        dirty = false
      }
      ragdolls.frame(1, false, steps, seconds, view.eye, view.reach)
      s.wakes++
    },
    /** The scene changed: reconciled at the next frame. */
    touch: () => void (dirty = true),
    /** A tick of the ragdoll made under `id`, as the worker hands it: `status`, its parts `torn`
     *  off (a bit a part by its rank), and each part's body where `ragdoll`'s part stands, moved by
     *  `by` (world, metres), the tick having `heard` the first waking messages — every one sent by
     *  default. */
    tick(
      id: number,
      ragdoll: Ragdoll,
      status: number,
      by: readonly number[] = [0, 0, 0],
      torn = 0,
      heard = s.wakes,
    ) {
      const count = ragdoll.parts.length
      const words = new Uint32Array(RAGDOLL_STATE_WORDS + count * PART_POSE_WORDS)
      const floats = new Float32Array(words.buffer)
      words.set([id, count, status, 0, torn])
      ragdoll.parts.forEach(({ position, quaternion }, k) => {
        const o = RAGDOLL_STATE_WORDS + k * PART_POSE_WORDS
        for (let i = 0; i < 3; i++) floats[o + i] = position.elements[i] + by[i]
        floats.set(quaternion.elements, o + 3)
      })
      ragdolls.receive({ words, befores: null }, 1, heard)
    },
  }
}

/** The test world's ground's size, m: 40 wide, 1 deep. */
export const GROUND = [40, 1, 40] as const

/** A world of ground and ragdolls, as a session keeps them, stepped on the committed module in
 *  place of the worker: a frame, then one fixed step, then its tick; frames of any length on a
 *  session's clock by `pacedFrame`. */
export async function ragdollWorld(budget: { ragdolls?: number; bodies?: number } = {}) {
  const page = ragdollPage(budget)
  const { scene, writer, ragdolls, joints, vehicles, driven } = page
  const jolt = await startModule(page.budget)
  const ground = new Mesh(box(...GROUND), new Material('meshStandard'))
  ground.position.y = -0.5
  ground.physics = 'static'
  scene.add(ground)
  writer.gravity([0, -GRAVITY_PRESETS.earth, 0])
  const water = createWaterStep()
  let stepped = 0
  return {
    ...page,
    jolt,
    /** Its ground: a static box 40 m wide and 1 m deep, its top at 0. */
    ground,
    /** Its water (`world.physics.water`), stepped as the worker steps it: none until `water.set`. */
    water,
    /** One fixed step of the module, the frame's commands first — its water's buoyancy before
     *  them, as the worker runs it; their kinematic moves over the `frameSteps` steps of their
     *  frame still owed —, the joints it broke told the page then, as the worker tells them after
     *  each step (`../step/tickResults.ts` reportStep): the module forgets them at the next. Its
     *  count of poses. */
    step(frameSteps = 1) {
      const words = writer.length ? writer.take() : null
      const count = water.step(jolt, words, PHYSICS_STEP, stepped++, frameSteps)
      const broken = jolt.broken()
      if (broken.length) joints.broke(broken)
      return count
    },
    /** The tick of a frame's last step, as the worker hands it — the frame having taken `steps`,
     *  one by default —: its ragdolls', and its vehicles' while one is held, their poses and then
     *  their speed, engine and gear read from the same records, as a session does. */
    receive(steps = 1) {
      ragdolls.receive({ words: jolt.ragdolls().slice(), befores: null }, steps, page.s.wakes)
      if (!driven.size) return
      const records = jolt.vehicles().slice()
      vehicles.receive({ words: records, befores: null }, steps)
      vehicles.note(records, new Float32Array(records.buffer), records.length)
    },
    /** `frames` frames of one fixed step each (`frame`, `step`, `receive`); `animate(frame)` writes
     *  the animation first, as a clip does. */
    run(frames: number, animate?: (frame: number) => void) {
      for (let f = 0; f < frames; f++) {
        animate?.(f)
        this.frame()
        this.step()
        this.receive()
      }
      // The last tick drawn, as the next frame draws it.
      this.frame(0)
    },
    /** A frame of a paused world: its commands reach the bodies in place, no step taken, as the
     *  worker runs an advance of no step (`physicsWorker.ts`). */
    hold() {
      this.frame(0)
      jolt.step(writer.length ? writer.take() : null, 0)
      ragdolls.receive({ words: jolt.ragdolls().slice(), befores: null }, 0, page.s.wakes)
      this.frame(0)
    },
    /** The ragdolls made, with their parts' engine ids (`SessionRagdolls.made`). */
    made: () => ragdolls.made(),
  }
}

/**
 * A frame of `world` `seconds` after the last on `clock`, a session's (`../step/stepClock.ts`), as
 * a page whose frames last as long as they come plays it: the kinematic moves told what it
 * simulates and what its steps leave owed, its hooks and its page side (`frame`), the kinematic
 * bodies driven after their nodes as its commands go (`createKinematicMoves`), then the steps it
 * owes as the worker takes them — the frame's commands with the first, their kinematic moves over
 * them all —, and their tick. A frame owing none sends its commands with the next that does.
 */
export function pacedFrame(
  world: Pick<Awaited<ReturnType<typeof ragdollWorld>>, 'bodies' | 'frame' | 'step' | 'receive'>,
  clock: ReturnType<typeof createStepClock>,
  seconds: number,
) {
  const steps = clock.frame(seconds)
  world.bodies.kinematic.frame(clock.advanced, clock.left)
  world.frame(seconds, Math.max(1, steps))
  world.bodies.kinematic.settle()
  world.bodies.kinematic.stepped(steps * clock.pace.fixedStep)
  for (let owing = steps; owing > 0; owing--) world.step(owing)
  if (steps > 0) world.receive(steps)
}

/** The local place and turn of `node`, as numbers. */
export const localOf = (node: Object3D) => [...node.position.elements, ...node.quaternion.elements]

/** Asserts each of `ragdoll`'s bones on `model` stands where the animation set it: as `animated`,
 *  part by part (`localOf`). */
export const assertAnimated = (
  model: LoadedModel,
  ragdoll: Ragdoll,
  animated: readonly (readonly number[])[],
) =>
  ragdoll.parts.forEach(({ bone }, k) =>
    assert.deepEqual(localOf(model.bone(bone)!), animated[k], `bone ${bone} is the animation's`),
  )

/** Asserts each mark of `guides` stands on its part of `ragdoll`, part by part. */
export const assertMarksOnParts = (guides: Object3D, ragdoll: Ragdoll) =>
  guides.children.forEach((mark, k) =>
    assert.deepEqual([...mark.position.elements], [...ragdoll.parts[k].position.elements]),
  )

/** The distance between two points: the maths' own (`distanceVector3`). */
export { distanceVector3 as gap } from '../../../../math/src/vector/vector.ts'

/** Whether every part of `ragdoll` stands at finite numbers. */
export const finite = (ragdoll: Ragdoll) =>
  ragdoll.parts.every(({ position: p, quaternion: q }) =>
    [p.x, p.y, p.z, q.x, q.y, q.z, q.w].every(Number.isFinite),
  )
