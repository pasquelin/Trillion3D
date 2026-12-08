// A live world's scene for the carry across a budget write (`sessionCarry.ts`): a crate, a cloth
// and two cars, and what the page posts to its fake workers.
import { HALF_PI } from '../../../../math/src/constants.ts'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import type { SoftBodyOptions } from '../../../../sdk-core/src/physics/soft/soft.ts'
import { vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { VEHICLE_MASSES } from '../../../../sdk-core/src/physics/vehicle/vehicleSpec.ts'
import { box, cylinder, plane } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { crate, type liveOptions } from './liveOptions.fixture.ts'

export type World = Awaited<ReturnType<typeof liveOptions>>

/** A cloth, a car and a crate added to `world`'s scene, made by its next frame. */
export function scene(world: World) {
  return { crate: crate(world), cloth: cloth(world), cars: [car(world, -4), car(world, 4)] }
}

/** A cloth of 3 × 3 squares pinned by two corners, added to `world`'s scene, made by its next
 *  frame. */
export function cloth(world: World) {
  const mesh = new Mesh(plane(1, 1, 3, 3), new Material('meshStandard'))
  mesh.physics = { type: 'cloth', pins: [0, 3] } as SoftBodyOptions
  world.scene.add(mesh)
  return mesh
}

/** A car on its four wheels at `x`, held by `world.physics`. */
function car(world: World, x: number) {
  const body = new Mesh(box(1.8, 0.5, 4.4), new Material('meshStandard'))
  body.physics = { mass: VEHICLE_MASSES.car }
  body.position.set(x, 0.63, 0)
  const wheels = [-1, 1].flatMap((z) =>
    [-0.8, 0.8].map((side) => {
      const wheel = new Mesh(cylinder(0.33, 0.33, 0.25), new Material('meshStandard'))
      wheel.position.set(side, -0.3, z * 1.33)
      wheel.rotation.z = HALF_PI
      body.add(wheel)
      return wheel
    }),
  )
  world.scene.add(body)
  const driven = vehicle.car(body, { wheels })
  world.physics.handle.add(driven)
  return driven
}

/** What the page posts to worker `rank` from now on, kept in `into` (a fake's own record names
 *  the newest worker). */
export function heard(world: World, rank: number, into: unknown[] = []) {
  const worker = world.workers[rank] as unknown as { postMessage(message: unknown): void }
  worker.postMessage = (message) => void into.push(message)
  return into
}

export const typesOf = (sent: World['sent']) => sent.map(({ message }) => message.type)

/** The engine ids `session` gives `nodes` (-1 written into a word for one not simulated), in
 *  slot order, as a carry lists them. */
export const idsOf = (session: { engineIdOf(node: object): number }, nodes: object[]) =>
  Uint32Array.from(nodes, (node) => session.engineIdOf(node as never)).sort(
    (a, b) => (a & BODY_INDEX) - (b & BODY_INDEX),
  )
