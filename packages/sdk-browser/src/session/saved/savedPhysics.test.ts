import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from '../world/scene.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Object3D, type Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { ObjectPhysics, type PhysicsOption } from '../../../../sdk-core/src/physics/index.ts'
import { ANGULAR_DAMPING, LINEAR_DAMPING } from '../../../../sdk-core/src/physics/kit.fixture.ts'
import { savedPhysics } from './physics.ts'

const noModel = () => new Scene(() => Promise.reject(new Error('no model here')))

/** A scene of one mesh per declaration, saved as plain JSON and read into another scene. */
async function savedAndRead(declarations: PhysicsOption[]) {
  const scene = noModel()
  for (const declared of declarations) {
    const mesh = object.mesh(geometry.box(1, 1, 1))
    mesh.physics = declared
    scene.add(mesh)
  }
  const again = noModel()
  await again.fromJSON(JSON.parse(JSON.stringify(scene.toJSON())))
  return { before: scene.children as Mesh[], after: again.children as Mesh[] }
}

test("a saved scene keeps each mesh's body as it was declared, and a mesh without one gets none", async () => {
  const { before, after } = await savedAndRead([
    'static',
    { type: 'dynamic', mass: 20, friction: 0.2, damping: { linear: 0 }, ccd: true },
    { type: 'kinematic', shape: { type: 'sphere', radius: 0.5 }, gravityScale: 0 },
    { type: 'cloth', pins: [0, 1], stretch: 0.01 },
    { type: 'static', sensor: true },
    { type: 'dynamic', decorative: true, restitution: 0.5 },
    { type: 'volume', pressure: 40, bend: 0.1 },
    { type: 'static', rubber: 0.3, print: 0.6 },
  ])
  assert.equal(after.length, before.length)
  const read = [
    'type',
    'mass',
    'shape',
    'friction',
    'restitution',
    'rubber',
    'print',
    'gravityScale',
    'ccd',
    'sensor',
    'decorative',
    'damping',
    'soft',
  ] as const
  for (const [k, mesh] of after.entries()) {
    const was = before[k].physics!,
      is = mesh.physics!
    for (const name of read) assert.deepEqual(is[name], was[name], `${k}: ${name}`)
  }
  assert.equal(after[3].physics?.soft?.bend, Infinity, 'a free bend comes back free')
  const bare = noModel()
  bare.add(object.mesh(geometry.box(1, 1, 1)))
  assert.equal(bare.toJSON().children[0].physics, undefined)
})

// Realism: the pistol a ragdoll holds, two pieces under one declared box, and a raft of two
// pontoons, saved with the scene a page keeps and read back into another.
test("a saved scene keeps a group's body as it was declared — a box, a compound —, its pieces with it, and a group without one gets none", async () => {
  const scene = noModel()
  const pistol = object.group()
  const [slide, grip] = [geometry.box(0.03, 0.03, 0.19), geometry.box(0.03, 0.1, 0.05)]
  pistol.add(object.mesh(slide), object.mesh(grip))
  const held = { type: 'box', halfExtents: [0.02, 0.07, 0.1] } as const
  pistol.physics = { type: 'dynamic', mass: 0.9, shape: held }
  const pontoon = { type: 'box', halfExtents: [0.4, 0.2, 2] } as const
  const parts = [-1, 1].map((x) => ({ ...pontoon, position: [x, 0, 0] as const }))
  const raft = object.group()
  raft.physics = { type: 'dynamic', friction: 0.4, shape: { type: 'compound', parts } }
  scene.add(pistol, raft, object.group())
  const json = JSON.parse(JSON.stringify(scene.toJSON()))
  assert.equal(json.children[2].physics, undefined, 'a group of no body saves none')
  const again = noModel()
  await again.fromJSON(json)
  const read = again.children as Group[]
  for (const [k, was] of [pistol, raft].entries()) {
    const is = read[k].physics
    assert.ok(is, `${k}: its body read back`)
    for (const name of ['type', 'mass', 'shape', 'friction', 'damping'] as const)
      assert.deepEqual(is[name], was.physics![name], `${k}: ${name}`)
  }
  assert.equal(read[0].children.length, 2, 'its pieces with it')
  assert.equal(read[2].physics, null)
})

test('a page’s own data under `physics` on a node that holds no body — a light, a bare node — saves as no body, and the scene saves', () => {
  const scene = noModel()
  const [lamp, bare] = [light.point({ intensity: 2 }), new Object3D()]
  for (const node of [lamp, bare]) Object.assign(node, { physics: { mass: 3 } })
  scene.add(lamp, bare)
  const json = scene.toJSON()
  assert.deepEqual(
    json.children.map((node) => node.physics),
    [undefined, undefined],
  )
})

/** A body's saved declaration as the file holds it: JSON, what is unset left out. */
const saved = (body: ObjectPhysics) => JSON.parse(JSON.stringify(savedPhysics(body)))

test("a saved body leaves out what the engine's own defaults give, and keeps what differs", () => {
  // A body declaring only its type saves only its type, rigid or soft: the writer compares with
  // what the engine makes of that, holding no default of its own.
  for (const type of ['static', 'dynamic', 'kinematic', 'cloth', 'rope', 'volume'] as const)
    assert.deepEqual(saved(new ObjectPhysics({ type } as PhysicsOption)), { type }, type)
  // Every default spelled out is still a default; one step off it is kept.
  const spelled = { sensor: false, ccd: false, decorative: false, gravityScale: 1 }
  const damping = { linear: LINEAR_DAMPING, angular: ANGULAR_DAMPING }
  const plain = new ObjectPhysics({ type: 'dynamic', ...spelled, damping })
  assert.deepEqual(saved(plain), { type: 'dynamic' })
  const off = { sensor: true, ccd: true, decorative: true, gravityScale: 0.5 }
  const moved = saved(new ObjectPhysics({ type: 'dynamic', ...off, damping: { linear: 0 } }))
  assert.deepEqual(moved, {
    type: 'dynamic',
    ...off,
    damping: { linear: 0, angular: ANGULAR_DAMPING },
  })
  const cloth = { type: 'cloth', stretch: 0.01, bend: 0.2, damping: { linear: 0.1 } } as const
  assert.deepEqual(saved(new ObjectPhysics({ ...cloth, stretch: 0, bend: Infinity })), {
    type: 'cloth',
    damping: { linear: 0.1 },
  })
  assert.deepEqual(saved(new ObjectPhysics(cloth)), cloth)
})

test('a body number JSON cannot hold is refused by name, never saved as another body', () => {
  const refused = { code: 'SCENE_NOT_SAVABLE' }
  assert.throws(
    () => savedPhysics(new ObjectPhysics({ type: 'cloth', stretch: Infinity })),
    refused,
  )
  const endless = new ObjectPhysics({ type: 'dynamic', damping: { linear: Infinity } })
  assert.throws(() => savedPhysics(endless), refused)
})

// Realism: a scene saved by a page that declared a hull it called `convex` — which the engine once
// made a hull unsaid —, and a group's body written by hand with no shape.
test('a saved body its node refuses — a shape of a type the engine makes none of, a group’s body of no shape — is said naming the node and left out: the scene opens, those nodes bodiless, the rest as saved', async (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const scene = noModel()
  for (const name of ['crate', 'ball']) {
    const mesh = object.mesh(geometry.box(1, 1, 1))
    mesh.name = name
    mesh.physics = 'dynamic'
    scene.add(mesh)
  }
  const raft = object.group()
  raft.name = 'raft'
  scene.add(raft)
  const json = JSON.parse(JSON.stringify(scene.toJSON()))
  json.children[0].physics = { type: 'dynamic', shape: { type: 'convex' } }
  json.children[2].physics = { type: 'dynamic' }
  const again = noModel()
  await again.fromJSON(json)
  const names = again.children.map((node) => node.name)
  assert.deepEqual(names, ['crate', 'ball', 'raft'], 'every node read')
  const [crate, ball] = again.children as Mesh[]
  assert.equal(crate.physics, null, 'the shape of no type left out')
  assert.equal(ball.physics?.type, 'dynamic', 'the rest as saved')
  assert.equal((again.children[2] as Group).physics, null, 'the group’s body of no shape left out')
  type Said = { node: string; physics: unknown }
  const said = warned.mock.calls
    .filter((call) => String(call.arguments[0]).includes('body does not read'))
    .map((call) => call.arguments[1] as Said)
  assert.deepEqual(
    said.map(({ node }) => node),
    ['crate', 'raft'],
    'each said once, naming its node',
  )
  assert.deepEqual(said[0].physics, json.children[0].physics, 'and what it declared')
})
