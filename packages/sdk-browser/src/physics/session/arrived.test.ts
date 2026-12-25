import test from 'node:test'
import assert from 'node:assert/strict'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group, type Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { compiledModel, cooked, landed, stubFetch } from '../tiles/tiles.fixture.ts'
import { fakePhysicsWorld } from '../worker.fixture.ts'

/** A box mesh, a body of `type` where one is given. */
function crate(type?: 'static' | 'dynamic') {
  const mesh = new Mesh(box(), new Material('meshStandard'))
  if (type) mesh.physics = type
  return mesh
}

/** Counts the walks of `scene` from its root, what reads every node of it, from now on. */
function countWalks(scene: Object3D) {
  const walks = { count: 0 }
  const walk = scene.traverse.bind(scene)
  scene.traverse = (fn) => {
    walks.count++
    walk(fn)
  }
  return walks
}

/** Runs `act`, and says how many errors were logged meanwhile. */
function errorsOf(act: () => void) {
  const said = console.error
  let count = 0
  console.error = () => void count++
  try {
    act()
  } finally {
    console.error = said
  }
  return count
}

/** A running world over a scene of 50 meshes that ask no body and one static body, its first
 *  frame run: the one that reads the whole scene, and makes the body it held before. */
async function runningWorld() {
  const world = await fakePhysicsWorld()
  const props = new Group(),
    floor = crate('static')
  for (let k = 0; k < 50; k++) props.add(crate())
  world.scene.add(floor, props)
  world.physics.frame()
  assert.ok(floor.physics!._index >= 0, 'the body the scene held made at the first frame')
  return { ...world, props }
}

test('a running world makes and lets go of the bodies of the meshes that come and go, reading them alone: never a walk of its scene', async () => {
  const { scene, physics, props, restore } = await runningWorld()
  try {
    const walks = countWalks(scene)
    const nested = crate('static'),
      loose = crate('dynamic'),
      shelf = new Group()
    shelf.add(nested)
    scene.add(shelf, loose)
    // A level of a terrain switched: a mesh that asks no body comes, another leaves.
    props.add(crate())
    props.remove(props.children[0])
    // A body that came and left within the frame.
    const passing = crate('static')
    scene.add(passing)
    scene.remove(passing)
    physics.frame()
    assert.ok(nested.physics!._index >= 0, 'the nested static body made')
    assert.ok(loose.physics!._index >= 0, 'the dynamic body made')
    assert.equal(passing.physics!._index, -1, 'none for one gone before the frame')
    const bodies = physics.handle.stats.bodies
    // A body set on a mesh the scene holds; one cleared.
    ;(props.children[0] as Mesh).physics = 'static'
    nested.physics = null
    physics.frame()
    assert.ok((props.children[0] as Mesh).physics!._index >= 0, 'a body set: made')
    assert.equal(physics.handle.stats.bodies, bodies, 'one made, one let go')
    scene.remove(loose)
    physics.frame()
    assert.equal(loose.physics!._index, -1, 'gone with its mesh')
    assert.equal(physics.handle.stats.bodies, bodies - 1)
    assert.equal(walks.count, 0, 'no walk of the scene')
    physics.dispose()
  } finally {
    restore()
  }
})

test('a body refused where it stands is tried again at each change, and made once it stands where it may, with no walk of the scene', async () => {
  const { scene, physics, restore } = await runningWorld()
  try {
    const walks = countWalks(scene)
    const shelf = new Group(),
      loose = crate('dynamic')
    shelf.add(loose)
    scene.add(shelf)
    physics.frame()
    assert.equal(physics.handle.error?.code, 'PHYSICS_NESTED')
    assert.equal(loose.physics!._index, -1, 'refused under a group')
    // Out of the world and back under another group within a frame: refused once more, once.
    const crib = new Group()
    scene.add(crib)
    shelf.remove(loose)
    crib.add(loose)
    assert.equal(
      errorsOf(() => physics.frame()),
      1,
      'refused once at a reconcile',
    )
    // Moved within the world: no node comes into it, the refused one is tried again.
    scene.add(loose)
    physics.frame()
    assert.ok(loose.physics!._index >= 0, 'made at the root')
    assert.equal(walks.count, 0, 'no walk of the scene')
    physics.dispose()
  } finally {
    restore()
  }
})

test('a compiled model that comes into a running world has its collision read, and none that stopped colliding or left, with no walk of the scene', async () => {
  const fetched = stubFetch(cooked([], []), new Uint8Array(4))
  const { scene, physics, restore } = await runningWorld()
  try {
    const walks = countWalks(scene)
    const model = compiledModel(),
      shelf = new Group()
    shelf.add(model)
    scene.add(shelf)
    physics.frame()
    await landed()
    assert.deepEqual(fetched, ['physics.json'], 'read as it came')
    const passing = compiledModel()
    scene.add(passing)
    scene.remove(passing)
    physics.frame()
    await landed()
    assert.equal(fetched.length, 1, 'none read for one gone before the frame')
    // As a loaded model's `collision` tells its world (`loadedModel.ts`).
    const collide = (on: boolean) => {
      Object.assign(model, { collision: on })
      model._link?.collision?.(model)
    }
    collide(false)
    physics.frame()
    collide(true)
    physics.frame()
    await landed()
    assert.equal(fetched.length, 2, 'let go of, then read again')
    scene.remove(shelf)
    scene.add(shelf)
    physics.frame()
    await landed()
    assert.equal(fetched.length, 2, 'out and back within a frame: held')
    scene.remove(shelf)
    physics.frame()
    scene.add(shelf)
    physics.frame()
    await landed()
    assert.equal(fetched.length, 3, 'gone a frame: let go of, then read again')
    assert.equal(walks.count, 0, 'no walk of the scene')
    physics.dispose()
  } finally {
    restore()
  }
})

// Mutants: `reconcileBodies` keeps a misplaced body, red at both scales; the follower makes one
// again, red under the scaled group: refused twice.
for (const scale of [1, 2])
  test(`a dynamic body given to a group at scale ${scale} leaves the simulation, refused once, and is made again at the root`, async () => {
    const { scene, physics, restore } = await runningWorld()
    try {
      const shelf = new Group(),
        loose = crate('dynamic')
      shelf.position.x = 5
      shelf.scale.setScalar(scale)
      loose.position.x = 1
      scene.add(shelf, loose)
      physics.frame()
      const { bodies } = physics.handle.stats
      assert.ok(loose.physics!._index >= 0)
      const refusals = errorsOf(() => {
        shelf.add(loose)
        physics.frame()
        shelf.position.x = 6
        physics.frame()
      })
      assert.equal(refusals, 1)
      assert.equal(physics.handle.error?.code, 'PHYSICS_NESTED')
      assert.equal(loose.physics!._index, -1)
      assert.equal(physics.handle.stats.bodies, bodies - 1)
      assert.equal(loose.position.x, 1, 'its own place, the offset of the group counted once')
      scene.add(loose)
      physics.frame()
      assert.ok(loose.physics!._index >= 0)
      physics.dispose()
    } finally {
      restore()
    }
  })
