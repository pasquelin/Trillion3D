// The settings and damping a body keeps (`objectPhysics.ts`); its requests of a host are in
// `objectPhysicsHost.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { box } from '../world/geometry/basic.ts'
import { Material } from '../world/material/material.ts'
import { Mesh } from '../world/object/mesh.ts'
import { Group } from '../world/object/object3d.ts'
import { ANGULAR_DAMPING, LINEAR_DAMPING } from './layout.ts'
import { ObjectPhysics } from './objectPhysics.ts'
import { PHYSICS_STEP, type PhysicsPrimitive, type PhysicsShape } from './options.ts'
import { SOFT_DAMPING } from './soft/soft.ts'
import { checkedShape } from './shapeTypes.ts'

test('a body keeps the settings it declares, and a type or word alone takes the defaults', () => {
  const shape = { type: 'box', halfExtents: [1, 2, 3] } as const
  const body = new ObjectPhysics({
    ...{ type: 'static', shape, sensor: true, ccd: true, decorative: true, mass: 7 },
    ...{ gravityScale: 2, friction: 0.3, restitution: 0.4, damping: { linear: 0, angular: 0.2 } },
  })
  assert.deepEqual(
    [body.type, body.shape, body.soft, body.sensor, body.ccd, body.decorative],
    ['static', shape, null, true, true, true],
  )
  assert.deepEqual(body.damping, { linear: 0, angular: 0.2 })
  assert.deepEqual(
    [body.mass, body.gravityScale, body.friction, body.restitution],
    [7, 2, 0.3, 0.4],
  )
  for (const plain of [new ObjectPhysics({}), new ObjectPhysics('dynamic')]) {
    assert.equal(plain.type, 'dynamic')
    assert.deepEqual([plain.sensor, plain.ccd, plain.decorative], [false, false, false])
    assert.deepEqual(
      [plain.mass, plain.gravityScale, plain.friction, plain.restitution],
      [undefined, 1, undefined, undefined],
      'the material’s matter and the world’s gravity',
    )
    assert.deepEqual(plain.damping, { linear: LINEAR_DAMPING, angular: ANGULAR_DAMPING })
  }
  assert.equal(new ObjectPhysics('kinematic').type, 'kinematic')
  assert.deepEqual([body._host, body._state, body._index], [null, null, -1], 'in no simulation')
})

test('a body keeps the damping it declares, the simulation’s own left unset, and refuses a negative one', () => {
  assert.deepEqual(new ObjectPhysics({ damping: { linear: 0 } }).damping, {
    linear: 0,
    angular: ANGULAR_DAMPING,
  })
  assert.deepEqual(new ObjectPhysics({ damping: { angular: 0.3 } }).damping, {
    linear: LINEAR_DAMPING,
    angular: 0.3,
  })
  for (const damping of [{ angular: -2 }, { linear: -0.1 }, { linear: Number.NaN }])
    assert.throws(
      () => new ObjectPhysics({ damping }),
      (error: unknown) =>
        error instanceof RangeError && error.message.includes(String(Object.values(damping)[0])),
    )
})

test('a shape of a type the engine makes none of is refused by name at the write — a mesh’s never made the hull of its vertices unsaid, a group’s never blamed on its scale, a compound’s part never read inside the frame —, and every shape it makes is taken', () => {
  const cube = { type: 'cube', halfExtents: [1, 1, 1] } as unknown as PhysicsPrimitive
  const named = (type: string) => (error: unknown) =>
    error instanceof TypeError && error.message.includes(`"${type}"`)
  const mesh = new Mesh(box(), new Material('meshStandard'))
  assert.throws(() => (mesh.physics = { type: 'dynamic', shape: cube }), named('cube'))
  assert.equal(mesh.physics, null, 'the mesh holds no body')
  const group = new Group()
  assert.throws(() => (group.physics = { type: 'dynamic', shape: cube }), named('cube'))
  const parts = [{ type: 'box', halfExtents: [1, 1, 1] }, cube] as const
  const compound = { type: 'compound', parts } as const
  assert.throws(() => new ObjectPhysics({ shape: compound }), named('cube'))
  const heights = new Array(9).fill(0)
  const made: PhysicsShape[] = [
    { type: 'box', halfExtents: [1, 1, 1] },
    { type: 'sphere', radius: 1 },
    { type: 'capsule', halfHeight: 1, radius: 0.5 },
    { type: 'cylinder', halfHeight: 1, radius: 0.5, radiusBottom: 0.2 },
    { type: 'compound', parts: [{ type: 'sphere', radius: 1, position: [0, 1, 0] }] },
    { type: 'heightField', sampleCount: 3, quad: 1, heights },
    { type: 'hull' },
    { type: 'triangles' },
  ]
  for (const shape of made) assert.equal(new ObjectPhysics({ shape }).shape, shape, shape.type)
})

test('a shape or a compound’s part given as no { type } object, or a compound of no parts, is refused by name at the write, never told "undefined" nor left to the runtime’s own error', () => {
  const told = (pattern: RegExp) => (error: unknown) =>
    error instanceof TypeError && pattern.test(error.message)
  const word = 'box' as unknown as PhysicsShape
  assert.throws(
    () => new ObjectPhysics({ shape: word }),
    told(/^A body's shape is .*: not "box"\.$/),
  )
  const bare = { type: 'compound' } as unknown as PhysicsShape
  assert.throws(() => new ObjectPhysics({ shape: bare }), told(/^A compound's parts are a list/))
  const empty: PhysicsShape = { type: 'compound', parts: [] }
  assert.throws(() => new ObjectPhysics({ shape: empty }), told(/parts are a list of one or more/))
  const parts = ['sphere'] as unknown as PhysicsPrimitive[]
  const listed = { type: 'compound', parts } as const
  assert.throws(() => new ObjectPhysics({ shape: listed }), told(/part is .*: not "sphere"\.$/))
})

test('a shape taken writes out no list of the types it is checked against: only a refusal does', () => {
  const shape: PhysicsShape = {
    type: 'compound',
    parts: [
      { type: 'box', halfExtents: [1, 1, 1] },
      { type: 'sphere', radius: 1 },
    ],
  }
  const join = Array.prototype.join
  let joins = 0
  Array.prototype.join = function (this: unknown[], separator?: string): string {
    joins += 1
    return join.call(this, separator)
  }
  let taken: unknown
  try {
    taken = checkedShape(shape)
  } finally {
    Array.prototype.join = join
  }
  assert.equal(taken, shape)
  assert.equal(joins, 0)
})

test('a soft body that declares no damping loses a hundredth of its speed a step, whatever its type; one declaring its own keeps it', () => {
  // The rate of 0.99 a step of 60 Hz: 0.603 per second.
  assert.ok(Math.abs(Math.exp(-SOFT_DAMPING * PHYSICS_STEP) - 0.99) < 1e-12)
  assert.equal(Math.round(SOFT_DAMPING * 1000) / 1000, 0.603)
  // The module damps each of its 5 substeps by 1 − c·h: 0.99 a step to within 2e-5.
  assert.ok(Math.abs((1 - (SOFT_DAMPING * PHYSICS_STEP) / 5) ** 5 - 0.99) < 2e-5)
  for (const type of ['cloth', 'rope', 'volume'] as const) {
    assert.equal(new ObjectPhysics({ type }).damping.linear, SOFT_DAMPING, `${type}: the default`)
    for (const linear of [0, 0.05, 7])
      assert.equal(
        new ObjectPhysics({ type, damping: { linear } }).damping.linear,
        linear,
        `${type}: its own ${linear}`,
      )
  }
  assert.equal(
    new ObjectPhysics('dynamic').damping.linear,
    LINEAR_DAMPING,
    'a rigid body keeps the simulation’s own',
  )
})
