// A mirrored body (`bodiesNear`): its box, stretched by its signed scale when its slot is made,
// stands where its node draws it — a mast off its origin, mirrored along x or z, pushes the blades
// on the side it is drawn, not the other —, a compiled model's and a page's hull alike.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SHAPE } from '../../../../sdk-core/src/physics/layout.ts'
import { resolveShape } from '../../../../sdk-core/src/physics/shape.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { nodeMove, type CookedMadeBody } from '../cooked/cookedBodies.ts'
import type { Model } from '../tiles/tilePlace.ts'
import { bodiesNear, nearWalk } from './bodiesNear.ts'
import { extentOf, reachOf, type BodyExtent } from './bodyFrame.ts'
import { NEAR_BODY_FLOATS } from './nearBody.ts'
import { world, rows } from './bodiesNear.fixture.ts'

/** The one row read about the origin, within 30 m. */
function read(w: ReturnType<typeof world>) {
  const out = new Float32Array(4 * NEAR_BODY_FLOATS)
  assert.equal(bodiesNear(w.sources, nearWalk(), [0, 0, 0], 30, out), 1)
  return rows(out, 1)[0]
}

test("a compiled model's mirrored mast pushes where its node draws it, not mirrored back", () => {
  // A mast 20 m tall, 40 cm wide, standing 1.2 m along its node's x (or z) off its origin.
  const cases = [
    { scale: [-1, 1, 1], box: [1, 0, -0.2, 1.4, 20, 0.2], at: [-1.2, 0] },
    { scale: [-2, 1, 1], box: [1, 0, -0.2, 1.4, 20, 0.2], at: [-2.4, 0] },
    { scale: [1, 1, -1], box: [-0.2, 0, 1, 0.2, 20, 1.4], at: [0, -1.2] },
    { scale: [-1, 1, -1], box: [1, 0, 1, 1.4, 20, 1.4], at: [-1.2, -1.2] },
  ]
  for (const { scale, box: drawn, at } of cases) {
    const w = world(),
      node = new Group()
    node.scale.set(scale[0], scale[1], scale[2])
    const hull = { shape: SHAPE.cooked, size: scale as [number, number, number], triangles: 0 }
    const moves = nodeMove({ node, indices: [0], radius: 12, box: drawn }, 1, hull, scale)
    w.slots.take({ model: {} as Model, body: { moves } as CookedMadeBody })
    const [x, , z, radius] = read(w)
    const label = `scale ${scale}: ${x}, ${z}`
    assert.ok(Math.abs(x - at[0]) < 1e-5 && Math.abs(z - at[1]) < 1e-5, label)
    assert.ok(radius < 1, `${radius}: its width`)
  }
})

test("a page's mirrored hull pushes where its mesh draws it, not mirrored back", () => {
  const w = world()
  const index = w.page('kinematic', [0, 0, 0], 0, [0, 0, 0, 0, 0, 0])
  const mesh = w.slots.meshes[index]!
  // A post 40 cm wide, 4 m tall, drawn 1.2 m along its mesh's x, the mesh mirrored along x.
  const post = box(0.4, 4, 0.4).translate(1.2, 2, 0)
  mesh.scale.set(-1, 1, 1)
  const scale = { x: -1, y: 1, z: 1 }
  const shape = resolveShape(post, scale, 'kinematic', { type: 'hull' })
  const owner = w.slots.at(index) as {
    reach?: number
    extent?: BodyExtent
    scale?: readonly [number, number, number]
  }
  owner.scale = [-1, 1, 1]
  owner.reach = reachOf(shape)
  owner.extent = extentOf(shape)
  const [x, , z, radius] = read(w)
  assert.ok(Math.abs(x + 1.2) < 1e-5 && Math.abs(z) < 1e-5, `${x}, ${z}: where it is drawn`)
  assert.ok(Math.abs(radius - Math.hypot(0.2, 0.2)) < 1e-5, `${radius}: its width`)
})
