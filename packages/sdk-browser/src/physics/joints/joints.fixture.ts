import { TAU } from '../../../../math/src/constants.ts'
import {
  PHYSICS_STEP,
  DEFAULT_PHYSICS_BUDGET,
  type PhysicsType,
} from '../../../../sdk-core/src/physics/options.ts'
import { ASLEEP_BIT, BODY_INDEX, POSE_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { joint, type Joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import type { PhysicsHost } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import type { Vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createPhysicsBodies } from '../bodies/bodies.ts'
import { createPhysicsJoints } from './joints.ts'
import { moduleRaycast, startModule } from '../module.fixture.ts'
import { physicsLink } from '../physicsLink.ts'
import { createPhysicsPoses } from '../poses.ts'
import { createPhysicsVehicles } from '../vehicles/vehicles.ts'

/** A scene, its bodies, joints and vehicles as a session keeps them, stepped on the committed
 *  module in place of the worker: commands, poses, broken joints, vehicles drawn and read at each
 *  step. */
export async function jointRig(
  gravity: [number, number, number] = [0, -9.81, 0],
  step = PHYSICS_STEP,
) {
  const scene = new Group()
  // Linked as a world's scene is, so a body taken out of it leaves the simulation.
  scene._link = physicsLink(null, { pose() {}, structure() {}, content() {} })
  const writer = new CommandWriter()
  const budget = { ...DEFAULT_PHYSICS_BUDGET, bodies: 64 }
  const state = createPhysicsPoses(budget.bodies, scene).state
  const bodies = createPhysicsBodies(writer, budget, {} as PhysicsHost, scene, state, {
    fixedStep: step,
  })
  const joints = createPhysicsJoints(writer, bodies, () => {})
  const vehicles = createPhysicsVehicles(writer, bodies, () => {})
  const jolt = await startModule(budget, null, step)
  const wanted = new Set<Joint>()
  const driven = new Set<Vehicle>()
  /** Each body's last pose, by slot: `px, py, pz, qx, qy, qz, qw`. */
  const poses = new Map<number, number[]>()
  writer.gravity(gravity)
  return {
    scene,
    /** The bodies as the session keeps them: their engine ids (`engineIdOf`). */
    bodies,
    wanted,
    /** The vehicles held, as `world.physics.add` holds them. */
    driven,
    writer,
    /** A dynamic unit cube (or of `type`) at `x, y, z`, in the scene. */
    cube(x: number, y: number, z: number, type: PhysicsType = 'dynamic') {
      const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
      mesh.position.set(x, y, z)
      mesh.physics = type
      scene.add(mesh)
      return mesh
    },
    /** The vehicles as the session keeps them: their wheels drawn at a frame's time (`apply`). */
    vehicles,
    /** Reconciles the bodies and joints, then takes `steps` fixed steps, the wheels drawn on
     *  each step's state; `live`: the page then waits for the next tick, as a live worker's does,
     *  and the wheels stay on their way (`../step/twoSteps.ts`). */
    run(steps: number, live = false) {
      bodies.reconcile(new Set(), (error) => {
        throw error
      })
      joints.reconcile(wanted)
      vehicles.reconcile(driven)
      vehicles.flush()
      for (let s = 0; s < steps; s++) {
        const count = jolt.step(writer.length ? writer.take() : null, 1 / 60)
        const words = jolt.poses(count)
        const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
        for (let r = 0; r < count; r++) {
          const at = r * POSE_WORDS
          poses.set(
            words[at] & ~ASLEEP_BIT & BODY_INDEX,
            Array.from(floats.subarray(at + 1, at + 8)),
          )
        }
        const broken = jolt.broken()
        if (broken.length) joints.broke(broken)
        const records = jolt.vehicles().slice()
        vehicles.receive({ words: records, befores: null }, 1)
        // What the page reads of them, as a session reads a tick (`../step/stepReads.ts`): this
        // step's records, the newest, and the tyre marks laid from them.
        const vehicleFloats = new Float32Array(records.buffer)
        vehicles.note(records, vehicleFloats, records.length)
        vehicles.lay(records, vehicleFloats, records.length)
        vehicles.apply(1, live)
      }
    },
    /** `world.raycast(ray, options)` against the bodies of the last step. */
    raycast: moduleRaycast(jolt, bodies),
    /** A body's position after the last step. */
    at(mesh: Mesh) {
      const pose = poses.get(mesh.physics!._index)
      return pose ? pose.slice(0, 3) : [mesh.position.x, mesh.position.y, mesh.position.z]
    },
    /** A body's quaternion after the last step. */
    turn: (mesh: Mesh) => poses.get(mesh.physics!._index)!.slice(3, 7),
    /** The joints the gear linking, the path carry and the breaking have visited: cost, not time. */
    visits: jolt.visits,
    /** The module itself, for a test that writes to it between the rig's steps. */
    jolt,
    /** A body's turn about y after the last step, radians. */
    yaw(mesh: Mesh) {
      const pose = poses.get(mesh.physics!._index)!
      return 2 * Math.atan2(pose[4], pose[6])
    },
  }
}

/** The distance between two points. */
export const gap = (p: ArrayLike<number>, q: ArrayLike<number>) =>
  Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])

/** Twelve points round a 3 m circle about the y axis, at height `y`. */
export const circle = (y = 0) =>
  Array.from({ length: 12 }, (_, i) => {
    const angle = (TAU * i) / 12
    return [3 * Math.cos(angle), y, 3 * Math.sin(angle)] as const
  })

/** A pull no joint in these tests holds: a 1000 kg cube weighs about 9810 N. */
export const WEAK = 500

export type Rig = Awaited<ReturnType<typeof jointRig>>

/**
 * Pushes two cubes hung 2 m below their anchors at x 0 and 4 sideways, and returns the widest
 * swing from the vertical each reached over 40 steps, radians.
 */
export function widestSwings(rig: Rig, coned: Mesh, free: Mesh): [number, number] {
  rig.run(1)
  rig.writer.velocity(coned.physics!._index, [4, 0, 0])
  rig.writer.velocity(free.physics!._index, [4, 0, 0])
  let widest = 0,
    freest = 0
  for (let s = 0; s < 40; s++) {
    rig.run(1)
    const swing = (p: number[], x: number) => Math.atan2(Math.abs(p[0] - x), 2 - p[1])
    widest = Math.max(widest, swing(rig.at(coned), 0))
    freest = Math.max(freest, swing(rig.at(free), 4))
  }
  return [widest, freest]
}

/**
 * Makes each kind twice on a cube at `x, 1, z` — breaking at `WEAK`, then at 1e6 N — steps 20
 * times and returns which broke, in that order.
 */
export function brokenPastForce<K extends keyof typeof joint>(
  rig: Rig,
  kinds: readonly K[],
  options: (kind: K, x: number, z: number) => object,
) {
  const made = kinds.flatMap((kind, i) =>
    [WEAK, 1e6].map((breakForce, k) => {
      const [x, z] = [i * 3, k * 3]
      const cube = rig.cube(x, 1, z)
      const made = (joint[kind] as (a: Mesh, b: null, o: object) => Joint)(cube, null, {
        ...options(kind, x, z),
        breakForce,
      })
      rig.wanted.add(made)
      return made
    }),
  )
  rig.run(20)
  return made.map((j) => j.broken)
}
