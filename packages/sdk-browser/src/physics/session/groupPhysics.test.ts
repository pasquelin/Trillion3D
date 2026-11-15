// A group is one body when its physics declares a shape, as a mesh is (`Group.physics`): made of
// that shape, its children posed with it, its contacts heard, let go once cleared. One that
// declares none — or one read from vertices it does not have, or a soft body — is refused at the
// write, naming it, never inside a frame, where a throw would stop the loop; a declared primitive
// its scale stretches is refused, named, by the frame. The meshes it holds are bodies of their own.
// Realism: a pistol of two pieces, the body a ragdoll's hand holds, is one box that moves as one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { EVENT, MOTION, OP, SHAPE } from '../../../../sdk-core/src/physics/layout.ts'
import { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import type { PhysicsOption } from '../../../../sdk-core/src/physics/options.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group, type Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { roadTile } from '../../../../sdk-core/src/world/spline/spline.fixture.ts'
import { SplineMesh } from '../../../../sdk-core/src/world/spline/splineMesh.ts'
import { Terrain } from '../../modules/terrain/kit.fixture.ts'
import type { ToPhysics } from '../protocol.ts'
import { poseRecord } from '../worker.fixture.ts'
import { liveOptions } from './liveOptions.fixture.ts'

type World = Awaited<ReturnType<typeof liveOptions>>

/** The pistol's body: a box round its slide and grip, as the site's example declares it. */
const BODY = {
  type: 'dynamic',
  mass: 0.9,
  shape: { type: 'box', halfExtents: [0.02, 0.07, 0.1] },
} as const

/** A pistol of two pieces, its slide 0.07 m above its origin, its body `BODY`, at height `y` in
 *  `world`'s scene. */
function pistol(world: World, y: number) {
  const group = new Group()
  group.name = 'pistol'
  const slide = new Mesh(box(0.03, 0.03, 0.19), new Material('meshStandard'))
  slide.position.set(0, 0.07, 0)
  group.add(slide, new Mesh(box(0.03, 0.1, 0.05), new Material('meshStandard')))
  group.position.set(0, y, 0)
  group.physics = BODY
  world.scene.add(group)
  return { group, slide }
}

/** The ADD command of engine id `id` in the last commands `world` sent: its words and floats. */
function addOf(world: World, id: number) {
  const sent = world.sent.filter(({ message }) => message.type === 'commands').at(-1)!
  const { words } = sent.message as Extract<ToPhysics, { type: 'commands' }>
  const at = words.findIndex((word, i) => word === OP.add && words[i + 1] === id)
  assert.ok(at >= 0, `an ADD of ${id}`)
  const floats = new Float32Array(words.buffer, words.byteOffset + at * 4)
  return { words: words.subarray(at), floats }
}

test('a group whose body declares its shape is one body, as a mesh is: made of that box and mass, its pieces posed with it, its contacts heard; cleared, let go; set again in the scene, made again', async () => {
  const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
  try {
    const crate = new Mesh(box(1, 1, 1), new Material('meshStandard'))
    crate.physics = 'static'
    world.scene.add(crate)
    const { group, slide } = pistol(world, 2)
    const heard: string[] = []
    group.physics!.on('enter', ({ other }) => heard.push(`enter ${other === crate}`))
    group.physics!.on('leave', ({ other }) => heard.push(`leave ${other === crate}`))
    world.frame(1 / 60)
    const session = world.physics.session()!
    const id = session.engineIdOf(group)
    const add = addOf(world, id)
    assert.deepEqual([add.words[2], add.words[4]], [MOTION.dynamic, SHAPE.box], 'a dynamic box')
    assert.deepEqual([...add.floats.subarray(13, 17)], [0.02, 0.07, 0.1, 0.9].map(Math.fround))
    assert.equal(add.floats[7], 2, 'made where it stands')
    // Where its body is, the group is drawn, and its pieces with it.
    world.tick([poseRecord(id, [0, 0.5, 0, 0, 0, 0, 1])])
    world.frame(1 / 60)
    slide.updateWorldMatrix(true, false)
    assert.equal(group.position.y, 0.5)
    assert.ok(Math.abs(slide.matrixWorld.elements[13] - 0.57) < 1e-6, 'its slide carried')
    world.tick([], [[EVENT.begin, id, session.engineIdOf(crate)]])
    group.physics = null
    world.frame(1 / 60)
    assert.deepEqual(heard, ['enter true', 'leave true'], 'its handlers hear its contacts')
    assert.equal(world.physics.handle.stats.bodies, 1, 'let go: the crate alone')
    group.physics = BODY
    world.frame(1 / 60)
    const again = session.engineIdOf(group)
    assert.ok(again !== -1 && again !== id, `made again: ${id} → ${again}`)
    assert.equal(world.physics.handle.error, null)
    assert.deepEqual([group.clone().physics, crate.clone().physics], [null, null], 'as a mesh’s')
  } finally {
    world.restore()
  }
})

/** A box mesh, a static body when `body`. */
function piece(body: boolean) {
  const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
  if (body) mesh.physics = 'static'
  return mesh
}

/** What a group holds: meshes — one a body of its own —, nothing, or groups alone. */
const HOLDINGS: Record<string, () => Object3D[]> = {
  meshes: () => [piece(true), piece(false)],
  nothing: () => [],
  groups: () => [new Group(), new Group()],
}

/** Bodies a group cannot stand on: no shape declared, as options or made already; a shape read
 *  from vertices it does not have; a soft body, whose vertices are a geometry's — even one a page
 *  gives a shape its type does not take. */
const SHAPELESS: (PhysicsOption | ObjectPhysics)[] = [
  { type: 'dynamic', mass: 2 },
  'static',
  new ObjectPhysics('kinematic'),
  { type: 'dynamic', shape: { type: 'hull' } },
  { type: 'static', shape: { type: 'triangles' } },
  { type: 'cloth' },
  { type: 'cloth', shape: { type: 'box', halfExtents: [1, 1, 1] } } as PhysicsOption,
]

test('a body of no declared shape set on a group is refused at the write, naming it, whatever it holds; the frames go on, its meshes bodies of their own', async () => {
  for (const [holds, children] of Object.entries(HOLDINGS)) {
    const world = await liveOptions({ budget: { bodies: 8 } })
    try {
      const group = new Group()
      group.name = `crates of ${holds}`
      const held = children()
      for (const child of held) group.add(child)
      world.scene.add(group)
      const refused = (error: unknown) =>
        error instanceof EngineError &&
        error.code === 'PHYSICS_FAILED' &&
        error.message.includes(`"${group.name}"`)
      SHAPELESS.forEach((option, n) =>
        assert.throws(() => (group.physics = option), refused, `${holds}: shapeless ${n}`),
      )
      assert.equal(group.physics, null, `${holds}: no body`)
      group.physics = null
      world.frame(1 / 60)
      world.frame(1 / 60)
      assert.equal(world.physics.handle.error, null, `${holds}: nothing failed in a frame`)
      const bodies = held.filter((child) => child instanceof Mesh && child.physics)
      const session = world.physics.session()!
      for (const body of bodies) assert.notEqual(session.engineIdOf(body), -1, `${holds}: its mesh`)
    } finally {
      world.restore()
    }
  }
})

/** The message `group.physics = option` is refused with. */
function refusal(group: Group, option: PhysicsOption) {
  try {
    group.physics = option
  } catch (error) {
    return (error as Error).message
  }
  return assert.fail(`taken: ${JSON.stringify(option)}`)
}

test('a group’s refusal says why: a soft body, given a shape or not, that a soft body is a mesh’s vertices; a body of no shape, or one read from vertices, every shape a group takes, the height field among them', () => {
  const group = new Group()
  group.name = 'flag'
  const cube = { type: 'box', halfExtents: [1, 1, 1] } as const
  const soft: PhysicsOption[] = [{ type: 'cloth' }, { type: 'cloth', shape: cube } as PhysicsOption]
  for (const option of soft) {
    const said = refusal(group, option)
    assert.ok(said.includes('cannot be a cloth') && said.includes('set it on a mesh'), said)
    assert.ok(!said.includes("declare its body's shape"), `no shape asked of it: ${said}`)
    assert.equal(said.split(':').length, 2, `why, then what it takes: ${said}`)
  }
  const shapeless: PhysicsOption[] = ['dynamic', { type: 'static', shape: { type: 'hull' } }]
  for (const option of shapeless) {
    const said = refusal(group, option)
    assert.ok(said.includes('"flag"') && said.includes('or a height field'), said)
  }
  // A shape it declared, read from vertices it has none of: named, never told it declared none.
  for (const type of ['hull', 'triangles'] as const) {
    const said = refusal(group, { type: 'dynamic', shape: { type } })
    assert.ok(said.includes(`a ${type} shape`) && !said.includes('no geometry'), said)
  }
})

test('a spline mesh or a terrain set a body of no shape is refused as what it is and told of its own collision; any other group, of a mesh', () => {
  const spline = new SplineMesh(roadTile())
  spline.name = 'road'
  const land = new Terrain({ components: [1, 1], grain: 16 }, () => undefined)
  land.name = 'land'
  const crates = new Group()
  crates.name = 'crates'
  const [road, ground, group] = [spline, land, crates].map((node) => refusal(node, 'static'))
  assert.ok(road.startsWith('The spline mesh "road"') && road.includes('own collision'), road)
  assert.ok(ground.startsWith('The terrain "land"') && ground.includes('own collision'), ground)
  assert.ok(group.startsWith('The group "crates"') && group.endsWith('physics on a mesh.'), group)
})

test('a group whose declared sphere its scale stretches is refused, named, by the frame that would make it — never read from a geometry it does not have —, and the frames go on', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const group = new Group()
    group.name = 'buoy'
    group.scale.set(1, 2, 1)
    group.physics = { type: 'dynamic', shape: { type: 'sphere', radius: 0.5 } }
    world.scene.add(group)
    world.frame(1 / 60)
    const error = world.physics.handle.error
    assert.equal(error?.code, 'PHYSICS_FAILED', String(error))
    assert.ok(error?.message.includes('"buoy"'), error?.message)
    world.frame(1 / 60)
    assert.equal(world.physics.session()!.engineIdOf(group), -1)
  } finally {
    world.restore()
  }
})
