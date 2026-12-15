// The moving bodies about a point along the ground (`bodiesNear`), on a world of slots made here:
// a page's dynamic and kinematic meshes, a compiled model's body moving its node and the possessed
// character — `kind = 'character'` and an avatar possessed alike drive the one physics character
// (`createPhysicsCharacter`) —, each where it is drawn, at its velocity; static and soft bodies,
// the far ones and those past the room given, left out.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HUMAN_BODY } from '../../../../sdk-core/src/collision/characterSettings.ts'
import type { PhysicsOption } from '../../../../sdk-core/src/physics/options.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createCharacterPort, createPhysicsCharacter } from '../character/physicsCharacter.ts'
import { nodeMove, type CookedMadeBody } from '../cooked/cookedBodies.ts'
import type { Model } from '../tiles/tilePlace.ts'
import type { Bodied } from './bodied.ts'
import { bodiesNear, createNearQuery, nearWalk, type NearSources } from './bodiesNear.ts'
import { extentOf, reachOf, type BodyExtent } from './bodyFrame.ts'
import { createPhysicsBodies } from './bodies.ts'
import { createPhysicsPoses } from '../poses.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { SHAPE } from '../../../../sdk-core/src/physics/layout.ts'
import type { ResolvedShape } from '../../../../sdk-core/src/physics/shape.ts'
import type { PhysicsHost } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { DEFAULT_PHYSICS_BUDGET, PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { createBodySlots, type SlotOwner } from './bodySlots.ts'
import { NEAR_BODY_FLOATS } from './nearBody.ts'

const SIZE = 16

/** A world of slots: `page` takes a mesh of `physics` at `at` reaching `reach`, moving at `v`. */
function world() {
  const slots = createBodySlots(SIZE),
    velocity = new Float32Array(SIZE * 6)
  const page = (physics: PhysicsOption, at: number[], reach: number, v: number[]) => {
    const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
    mesh.physics = physics
    mesh.position.set(at[0], at[1], at[2])
    const owner: SlotOwner = { mesh: mesh as Bodied, physics: mesh.physics!, reach }
    const index = slots.take(owner) & 0xff
    velocity.set(v, index * 6)
    return index
  }
  const sources: NearSources = { slots, velocity, character: null }
  return { slots, velocity, page, sources }
}

const rows = (out: Float32Array, n: number) =>
  Array.from({ length: n }, (_, k) =>
    Array.from(out.subarray(k * NEAR_BODY_FLOATS, (k + 1) * NEAR_BODY_FLOATS)),
  )

test('the dynamic and kinematic bodies within reach, at their velocity; static, soft and far ones not', () => {
  const w = world()
  w.page('dynamic', [1, 0.5, 2], 0.5, [3, -1, 4, 0, 0, 0])
  w.page('kinematic', [-2, 0, 0], 1, [0, 0, -2, 0, 0, 0])
  w.page('static', [0, 0, 0], 2, [0, 0, 0, 0, 0, 0])
  w.page({ type: 'volume' }, [0, 0, 1], 1, [1, 0, 0, 0, 0, 0])
  w.page('dynamic', [30, 0, 0], 0.5, [0, 0, 0, 0, 0, 0])
  // At 10.5 m, reaching 1 m: within 10 m of the point by its reach.
  w.page('dynamic', [10.5, 0, 0], 1, [0, 0, 0, 0, 0, 0])
  const out = new Float32Array(8 * NEAR_BODY_FLOATS)
  const n = bodiesNear(w.sources, nearWalk(), [0, 0, 0], 10, out)
  assert.deepEqual(rows(out, n), [
    [1, 0.5, 2, 0.5, 3, 4],
    [-2, 0, 0, 1, 0, -2],
    [10.5, 0, 0, 1, 0, 0],
  ])
})

/** A compiled model's dynamic body moving `node`, its shape `shape`, its subtree drawing `box` in
 *  its frame, of radius `radius`, at unit scale, as its slot holds it (`nodeMove`): its slot. */
function nested(
  w: ReturnType<typeof world>,
  node: Group,
  shape: ResolvedShape,
  radius: number,
  box?: number[],
) {
  const moves = nodeMove({ node, indices: [0], radius, box }, 1, shape, [1, 1, 1])
  const body = { moves } as CookedMadeBody
  return w.slots.take({ model: {} as Model, body }) & 0xff
}

test("a compiled model's body is read where its node stands, its velocity by its slot", () => {
  const w = world(),
    node = new Group()
  node.position.set(4, 1, -3)
  const ball = { shape: SHAPE.sphere, size: [0.8, 0, 0] as [number, number, number], triangles: 0 }
  const index = nested(w, node, ball, 0.8)
  w.velocity.set([0.5, 0, -0.25], index * 6)
  const out = new Float32Array(4 * NEAR_BODY_FLOATS)
  assert.equal(bodiesNear(w.sources, nearWalk(), [0, 0, 0], 10, out), 1)
  assert.deepEqual(rows(out, 1)[0], [4, 1, -3, 0.8, 0.5, -0.25].map(Math.fround))
})

test("a compiled model's dynamic mast whose origin is at its foot pushes at its foot standing, along its length lying", () => {
  const w = world(),
    node = new Group()
  // A cooked hull 20 m tall, 40 cm wide, its origin at its foot: an imported tree or post, its
  // subtree's drawn radius about its middle, 10 m, its box read off what it draws.
  const hull = { shape: SHAPE.cooked, size: [1, 1, 1] as [number, number, number], triangles: 0 }
  const index = nested(w, node, hull, Math.hypot(0.2, 10, 0.2), [-0.2, 0, -0.2, 0.2, 20, 0.2])
  w.velocity.set([0.5, 0, -0.25], index * 6)
  const out = new Float32Array(4 * NEAR_BODY_FLOATS)
  const near = (x: number, z: number, r: number) =>
    bodiesNear(w.sources, nearWalk(), [x, 0, z], r, out)
  assert.equal(near(0, 0, 5), 1)
  const [x, y, z, radius, vx, vz] = rows(out, 1)[0]
  const wide = Math.hypot(0.2, 0.2)
  assert.ok(Math.abs(radius - wide) < 1e-6, `${radius}: its width, not a 10 m disk`)
  assert.ok(Math.abs(y - wide) < 1e-5, `${y}: its foot's sphere, on the ground`)
  assert.ok(Math.abs(x) < 1e-6 && Math.abs(z) < 1e-6, `${x}, ${z}: over its foot`)
  assert.deepEqual([vx, vz], [0.5, -0.25].map(Math.fround))
  assert.equal(near(5, 0, 1), 0, '5 m from its foot, standing: out of its reach')
  // Laid along -x from its foot: its middle 10 m off its origin, on the ground, as long as it lies.
  node.rotation.set(0, 0, Math.PI / 2)
  assert.equal(near(0, 0, 5), 1)
  const [ax, ay, az, across] = rows(out, 1)[0]
  assert.ok(Math.abs(ax + 10) < 1e-4, `${ax}: its middle, not its foot`)
  assert.ok(Math.abs(ay) < 1e-5 && Math.abs(az) < 1e-6, `${ay}, ${az}`)
  assert.ok(Math.abs(across - Math.hypot(10, 0.2)) < 1e-4, `${across}`)
  // By its tip, 19 m from its foot, past its subtree's radius about its foot: still read.
  assert.equal(near(-19, 0, 0.5), 1, 'its tip reaches')
})

test('the possessed character first, its capsule’s lower sphere where it is drawn; none once let go', () => {
  const w = world()
  w.page('dynamic', [1, 0, 0], 0.5, [0, 0, 0, 0, 0, 0])
  // The session's port, as `world.controls` makes its body on it: `kind = 'character'`, or an
  // avatar possessed (`world.controls.possess`), whose controller drives the same body.
  const port = createCharacterPort(
    () => {},
    () => 1,
    () => -9.8,
    () => {},
    SIZE,
  )
  const settings = { ...HUMAN_BODY, capsuleRadius: 0.4 }
  const body = createPhysicsCharacter(port, settings)
  body.place(2, 3, -1)
  body.velocity.set([1.5, 0, -0.5])
  w.sources.character = port.body
  const out = new Float32Array(4 * NEAR_BODY_FLOATS)
  const walk = nearWalk()
  assert.equal(bodiesNear(w.sources, walk, [0, 0, 0], 10, out), 2)
  assert.deepEqual(rows(out, 1)[0], [2, 3.4, -1, 0.4, 1.5, -0.5].map(Math.fround))
  // Its capsule widened live: the controller's settings are read at each frame.
  settings.capsuleRadius = 0.5
  bodiesNear(w.sources, walk, [0, 0, 0], 10, out)
  assert.equal(out[3], 0.5)
  body.dispose!()
  assert.equal(port.body, null, 'a body let go — the controls changed kind — pushes no more')
})

test('as many as the room given: the rest left out', () => {
  const w = world()
  for (let k = 0; k < 6; k++) w.page('dynamic', [k, 0, 0], 0.5, [0, 0, 0, 0, 0, 0])
  const out = new Float32Array(4 * NEAR_BODY_FLOATS)
  assert.equal(bodiesNear(w.sources, nearWalk(), [0, 0, 0], 20, out), 4)
  assert.deepEqual(
    rows(out, 4).map((r) => r[0]),
    [0, 1, 2, 3],
  )
})

test('a kinematic mesh under a group is read where it stands in the world, not by its local place', () => {
  const w = world()
  const index = w.page('kinematic', [1, 0, 0], 0.5, [0, 0, 0, 0, 0, 0])
  const group = new Group()
  group.position.set(10, 2, -4)
  group.add(w.slots.meshes[index]!)
  const out = new Float32Array(4 * NEAR_BODY_FLOATS)
  assert.equal(bodiesNear(w.sources, nearWalk(), [11, 0, -4], 1, out), 1)
  assert.deepEqual(rows(out, 1)[0].slice(0, 3), [11, 2, -4])
})

test('a mesh whose physics a hook took off this frame is read by the type its body was made with', () => {
  const w = world()
  const index = w.page('dynamic', [1, 0, 0], 0.5, [2, 0, 0, 0, 0, 0])
  w.slots.meshes[index]!.physics = null as never
  const out = new Float32Array(4 * NEAR_BODY_FLOATS)
  assert.equal(bodiesNear(w.sources, nearWalk(), [0, 0, 0], 5, out), 1)
})

test('a tall body pushes at its foot by its own width; lying, by its length', () => {
  const w = world()
  const mast = { shape: SHAPE.box, size: [0.2, 10, 0.2] as [number, number, number], triangles: 0 }
  const index = w.page('kinematic', [0, 10, 0], 10.004, [0, 0, 0, 0, 0, 0])
  const owner = w.slots.at(index) as { extent?: BodyExtent }
  owner.extent = extentOf(mast)
  const out = new Float32Array(4 * NEAR_BODY_FLOATS)
  bodiesNear(w.sources, nearWalk(), [0, 0, 0], 5, out)
  const [, y, , radius] = rows(out, 1)[0]
  const wide = Math.hypot(0.2, 0.2)
  assert.ok(Math.abs(radius - wide) < 1e-6, `${radius}: its width, not 10 m`)
  assert.ok(Math.abs(y - wide) < 1e-5, `${y}: its foot's sphere`)
  // Laid along x: as long as it lies, its centre where it lies.
  w.slots.meshes[index]!.rotation.set(0, 0, Math.PI / 2)
  bodiesNear(w.sources, nearWalk(), [0, 0, 0], 5, out)
  const [, lying, , across] = rows(out, 1)[0]
  assert.ok(Math.abs(across - Math.hypot(10, 0.2)) < 1e-4, `${across}`)
  assert.ok(Math.abs(lying - 10) < 1e-5)
})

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
