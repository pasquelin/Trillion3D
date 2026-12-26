import { CommandWriter } from '../../../sdk-core/src/physics/commands.ts'
import {
  DEFAULT_PHYSICS_BUDGET,
  PHYSICS_STEP,
  type PhysicsBodyOptions,
} from '../../../sdk-core/src/physics/options.ts'
import { box } from '../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../sdk-core/src/world/object/object3d.ts'
import { joinedWords } from '../../../math/src/sequence/joined.ts'
import { mulberry32 } from '../../../math/src/sequence/random.ts'
import { createPhysicsBodies } from './bodies/bodies.ts'
import { createNodeFollower } from './followNode.ts'
import { startModule, thrown } from './module.fixture.ts'
import { physicsLink } from './physicsLink.ts'
import { createPhysicsPoses } from './poses.ts'
import { createSessionHost } from './session/sessionHost.ts'
import { createPendingPushes } from './session/sessionPushes.ts'
import { createPendingFields } from './session/sessionFields.ts'
import { createStepClock } from './step/stepClock.ts'

/** Three numbers, each to `digits` decimals (no negative zero). */
export const rounded = (v: { x: number; y: number; z: number }, digits = 3) =>
  [v.x, v.y, v.z].map((n) => Math.round(n * 10 ** digits) / 10 ** digits + 0)

/** A unit cube's mass, kg, and its inertia about any axis through its centre, kg·m². */
export const CUBE_MASS = 1000
export const CUBE_INERTIA = (CUBE_MASS * 2) / 12

/** A browser's frames: their mean lengths, s — a page drawn 60 and 120 times a second —, how far
 *  each strays from it either way at most, as a share of it — frames under load —, and the seed
 *  their lengths are drawn from: the same frames at every run (`unevenFrames`). */
export const FRAME_MEANS = [1 / 60, 1 / 120]
export const FRAME_JITTER = 0.3
const FRAME_SEED = 1527

/** Frame lengths about `mean`, `FRAME_JITTER` of it either way at most, drawn from `FRAME_SEED`. */
export function unevenFrames(mean: number) {
  const random = mulberry32(FRAME_SEED)
  return () => mean * (1 + FRAME_JITTER * (2 * random() - 1))
}

/**
 * A world of `gravity` m/s² downward, none by default, whose bodies the page writes as a session's
 * do (`sessionHost.ts`): its forces kept until a frame sends them (`sessionPushes.ts`), a node it
 * moves followed by its body (`createNodeFollower`), the frames on the session's clock
 * (`stepClock.ts`), stepped on the committed module in place of the worker — a frame owing no
 * step sends its commands with the next that owes one, as the worker queues them, their
 * kinematic moves over all that frame's steps —, and each step's poses read back, with the
 * centres of mass of the kinematic bodies it added, so `physics.velocity` and `angularVelocity`
 * read the last step.
 */
export async function pushRig(gravity = 0) {
  const scene = new Group()
  scene._link = physicsLink(null, { pose: (node) => follow(node), structure() {}, content() {} })
  const writer = new CommandWriter()
  const budget = { ...DEFAULT_PHYSICS_BUDGET, bodies: 16 }
  const poses = createPhysicsPoses(budget.bodies, scene)
  const pushes = createPendingPushes()
  const meshes = () => bodies.meshes
  const host = createSessionHost(
    writer,
    meshes,
    () => {},
    () => {},
    pushes,
    createPendingFields(),
  )
  const bodies = createPhysicsBodies(writer, budget, host, scene, poses.state, {
    fixedStep: PHYSICS_STEP,
  })
  const follow = createNodeFollower(bodies, writer, { moved() {} }, poses.follow, thrown, scene)
  const jolt = await startModule(budget)
  const clock = createStepClock(PHYSICS_STEP)
  const queued: Uint32Array[] = []
  writer.gravity([0, -gravity, 0])
  return {
    clock,
    /** The bodies, for a test that makes one again as the session does (`remake`, `removeAt`). */
    bodies,
    /** Its scene and its module, for a test that adds a body of its own and reads it. */
    ...{ scene, jolt },
    /** A dynamic unit cube of `CUBE_MASS` at `x, y, z`, losing no speed nor spin by itself, made
     *  with `options` over that. */
    cube(x = 0, y = 0, z = 0, options: PhysicsBodyOptions = {}) {
      const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
      mesh.position.set(x, y, z)
      const still = { linear: 0, angular: 0 }
      mesh.physics = { type: 'dynamic', mass: CUBE_MASS, damping: still, ...options }
      scene.add(mesh)
      return mesh
    },
    /** A frame `seconds` after the last: what it simulates and what its steps leave owed told the
     *  kinematic moves, what the page does in it (`page`), the bodies reconciled, the kinematic
     *  ones driven after their nodes as its commands go (`createKinematicMoves`), the forces
     *  applied since the last frame sent over the time it moved the clock by, then the steps it
     *  owes as the worker takes them, `stepped` after each, and what the page does after them
     *  (`after`), as a world's frame functions run (`onFrame`). */
    frame(seconds: number, page = () => {}, stepped = () => {}, after = () => {}) {
      const steps = clock.frame(seconds)
      bodies.kinematic.frame(clock.advanced, clock.left)
      page()
      bodies.reconcile(new Set(), thrown)
      bodies.kinematic.settle()
      bodies.kinematic.stepped(steps * PHYSICS_STEP)
      pushes.write(writer, clock.advanced)
      if (writer.length) queued.push(writer.take())
      for (let s = 0; s < steps; s++) {
        const words = queued.length ? joinedWords(queued.splice(0)) : null
        // Its kinematic moves over the steps of their frame still owed (`owing`, the worker's).
        const count = jolt.step(words, PHYSICS_STEP, words?.length ?? 0, steps - s)
        poses.receive(jolt.poses(count), count, bodies, 1)
        // The centres of mass of the kinematic bodies it added, as the worker tells them.
        const centred = jolt.centred()
        if (centred) bodies.centred(centred.bodies, centred.centres)
        stepped()
      }
      after()
    },
    /** Frames of `seconds` for `duration` seconds, `each` run before each. */
    frames(seconds: number, duration: number, each: () => void = () => {}) {
      for (let n = Math.round(duration / seconds); n > 0; n--) {
        each()
        this.frame(seconds)
      }
    },
  }
}
