// The moving bodies about a point (`bodiesNear`): a mast whose origin is at its foot pushes at its foot
// standing, along its length lying; a shape's box along its axes; a slot taken again starts at zero
// velocity; a walk and a session's query hold nothing of the caller's past the call.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PhysicsOption } from '../../../../sdk-core/src/physics/options.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Bodied } from './bodied.ts'
import { bodiesNear, createNearQuery, nearWalk, type NearSources } from './bodiesNear.ts'
import { extentOf, reachOf, type BodyExtent } from './bodyFrame.ts'
import { createPhysicsBodies } from './bodies.ts'
import { createPhysicsPoses } from '../poses.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { SHAPE } from '../../../../sdk-core/src/physics/layout.ts'
import type { PhysicsHost } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { DEFAULT_PHYSICS_BUDGET, PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { NEAR_BODY_FLOATS } from './nearBody.ts'
import { SIZE, world, rows } from './bodiesNear.fixture.ts'

test('a mast whose origin is at its foot pushes at its foot standing, along its length lying', () => {
  const w = world()
  // A hull 20 m tall, 40 cm wide, its origin at its foot: an imported tree or post.
  const mast = {
    shape: SHAPE.hull,
    size: [0, 0, 0] as [number, number, number],
    triangles: 0,
    vertices: new Float32Array([-0.2, 0, -0.2, 0.2, 0, 0.2, -0.2, 20, -0.2, 0.2, 20, 0.2]),
  }
  const index = w.page('kinematic', [0, 0, 0], reachOf(mast), [0, 0, 0, 0, 0, 0])
  const owner = w.slots.at(index) as { extent?: BodyExtent }
  owner.extent = extentOf(mast)
  const out = new Float32Array(4 * NEAR_BODY_FLOATS)
  bodiesNear(w.sources, nearWalk(), [0, 0, 0], 5, out)
  const [x, y, z, radius] = rows(out, 1)[0]
  const wide = Math.hypot(0.2, 0.2)
  assert.ok(Math.abs(radius - wide) < 1e-6, `${radius}: its width`)
  assert.ok(Math.abs(y - wide) < 1e-5, `${y}: its foot's sphere, on the ground, not under it`)
  assert.ok(Math.abs(x) < 1e-6 && Math.abs(z) < 1e-6, `${x}, ${z}: over its foot`)
  // Laid along -x from its foot: its middle 10 m off its origin, on the ground, as long as it lies.
  w.slots.meshes[index]!.rotation.set(0, 0, Math.PI / 2)
  bodiesNear(w.sources, nearWalk(), [0, 0, 0], 5, out)
  const [ax, ay, az, across] = rows(out, 1)[0]
  assert.ok(Math.abs(ax + 10) < 1e-4, `${ax}: its middle`)
  assert.ok(Math.abs(ay) < 1e-5 && Math.abs(az) < 1e-6, `${ay}, ${az}`)
  assert.ok(Math.abs(across - Math.hypot(10, 0.2)) < 1e-4, `${across}`)
})

test("a shape's box along its axes: a primitive's sides, a hull's lowest and highest vertex by axis, a compound's parts", () => {
  assert.deepEqual(
    Array.from(extentOf({ shape: SHAPE.capsule, size: [0.5, 0.2, 0], triangles: 0 })),
    [-0.2, -0.7, -0.2, 0.2, 0.7, 0.2],
  )
  assert.deepEqual(
    Array.from(extentOf({ shape: SHAPE.cylinder, size: [0.4, 0.1, 0.3], triangles: 0 })),
    [-0.3, -0.4, -0.3, 0.3, 0.4, 0.3],
  )
  const hull = { shape: SHAPE.hull, size: [0, 0, 0] as [number, number, number], triangles: 0 }
  assert.deepEqual(
    Array.from(extentOf({ ...hull, vertices: new Float32Array([1, -2, 0.5, -3, 1, 0]) })),
    [-3, -2, 0, 1, 1, 0.5],
  )
  const parts = [
    {
      shape: SHAPE.box,
      size: [0.5, 0.2, 1] as const,
      position: [0, 0, 1],
      quaternion: [0, 0, 0, 1],
    },
    {
      shape: SHAPE.sphere,
      size: [0.5, 0, 0] as const,
      position: [0, 0, -2],
      quaternion: [0, 0.7071, 0, 0.7071],
    },
  ]
  assert.deepEqual(
    Array.from(extentOf({ shape: SHAPE.compound, size: [0, 0, 0], parts, triangles: 0 } as never)),
    [-0.5, -0.5, -2.5, 0.5, 0.5, 2],
  )
})

test("a slot taken again starts at zero velocity, never its last body's", () => {
  const scene = new Group()
  const budget = { ...DEFAULT_PHYSICS_BUDGET, bodies: 4 }
  const { state } = createPhysicsPoses(budget.bodies, scene)
  const bodies = createPhysicsBodies(new CommandWriter(), budget, {} as PhysicsHost, scene, state, {
    fixedStep: PHYSICS_STEP,
  })
  const mesh = (physics: PhysicsOption) => {
    const made = new Mesh(box(1, 1, 1), new Material('meshStandard'))
    made.physics = physics
    scene.add(made)
    bodies.add(made as Bodied)
    return made.physics!._index
  }
  const first = mesh('dynamic')
  bodies.state.velocity.set([8, 0, 3, 1, 1, 1], first * 6)
  bodies.removeAt(first)
  const platform = mesh('kinematic')
  assert.equal(platform, first, 'the same slot')
  assert.deepEqual(
    Array.from(bodies.state.velocity.subarray(first * 6, first * 6 + 6)),
    [0, 0, 0, 0, 0, 0],
  )
})

test("a walk and a session's query hold nothing of the caller's past the call", async () => {
  const w = world()
  w.page('dynamic', [1, 0, 0], 0.5, [0, 0, 0, 0, 0, 0])
  const walk = nearWalk(),
    out = new Float32Array(4 * NEAR_BODY_FLOATS)
  bodiesNear(w.sources, walk, [0, 0, 0], 5, out)
  assert.notEqual(walk.out, out)
  assert.notEqual(walk.velocity, w.velocity)
  const state = { velocity: new Float32Array(SIZE * 6) as Float32Array }
  const port = {
    body: {
      feet: [0, 0, 0],
      velocity: [0, 0, 0],
      settings: { capsuleRadius: 0.3 },
    } as NonNullable<NearSources['character']> | null,
  }
  const query = createNearQuery(w.slots, state, port)
  let refs: WeakRef<object>[] = []
  ;(() => {
    const given = new Float32Array(4 * NEAR_BODY_FLOATS)
    assert.equal(query([0, 0, 0], 5, given), 2)
    refs = [new WeakRef(given), new WeakRef(state.velocity), new WeakRef(port.body!)]
    // The array swapped and the character let go, as the session does.
    state.velocity = new Float32Array(SIZE * 6)
    port.body = null
  })()
  assert.ok(await collectUntil(() => refs.every((ref) => ref.deref() === undefined)), 'all let go')
})
