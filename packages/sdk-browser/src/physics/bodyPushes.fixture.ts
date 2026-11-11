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
import { createPhysicsBodies } from './bodies/bodies.ts'
import { startModule } from './module.fixture.ts'
import { physicsLink } from './physicsLink.ts'
import { createPhysicsPoses } from './poses.ts'
import { createSessionHost } from './session/sessionHost.ts'
import { createPendingPushes } from './session/sessionPushes.ts'
import { createStepClock } from './step/stepClock.ts'

/** Three numbers, each to `digits` decimals (no negative zero). */
export const rounded = (v: { x: number; y: number; z: number }, digits = 3) =>
  [v.x, v.y, v.z].map((n) => Math.round(n * 10 ** digits) / 10 ** digits + 0)

/** A unit cube's mass, kg, and its inertia about any axis through its centre, kg·m². */
export const CUBE_MASS = 1000
export const CUBE_INERTIA = (CUBE_MASS * 2) / 12

/**
 * A world of `gravity` m/s² downward, none by default, whose bodies the page writes as a session's
 * do (`sessionHost.ts`): its
 * forces kept until a frame sends them (`sessionPushes.ts`), the frames on the session's clock
 * (`stepClock.ts`), stepped on the committed module in place of the worker — a frame owing no
 * step sends its commands with the next that owes one, as the worker queues them —, and each step's
 * poses read back, so `physics.velocity` and `angularVelocity` read the last step.
 */
export async function pushRig(gravity = 0) {
  const scene = new Group()
  scene._link = physicsLink(null, { pose() {}, structure() {}, content() {} })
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
  )
  const bodies = createPhysicsBodies(writer, budget, host, scene, poses.state, {
    fixedStep: PHYSICS_STEP,
  })
  const jolt = await startModule(budget)
  const clock = createStepClock(PHYSICS_STEP)
  const queued: Uint32Array[] = []
  writer.gravity([0, -gravity, 0])
  return {
    clock,
    /** The bodies, for a test that makes one again as the session does (`remake`, `removeAt`). */
    bodies,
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
    /** A frame `seconds` after the last: the bodies reconciled, the forces applied since the last
     *  frame sent over the time it moved the clock by, then the steps it owes. */
    frame(seconds: number) {
      const steps = clock.frame(seconds)
      bodies.reconcile(new Set(), (error) => {
        throw error
      })
      pushes.write(writer, clock.advanced)
      if (writer.length) queued.push(writer.take())
      for (let s = 0; s < steps; s++) {
        const words = queued.length ? joinedWords(queued.splice(0)) : null
        const count = jolt.step(words, PHYSICS_STEP)
        poses.receive(jolt.poses(count), count, bodies, 1)
      }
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
