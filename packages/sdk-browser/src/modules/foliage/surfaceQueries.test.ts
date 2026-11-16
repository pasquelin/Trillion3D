// A compiled model's surface (`model.surface()`): its cook's every collider at each node placing it,
// in the model's frame, read once a model; and the queries made of it at once — a ray
// (`raycastNow`, the reference's trace against complex collision a foliage brush places by) and a
// box (`overlapNow`, `OverlapBlockingTestByChannel`) —, at each world a model stands at: a placement
// moved, scaled, mirrored (a model's instances at their copies: `surfaceCopies.test.ts`); a hidden
// model, one `skip` names and one whose surface was not read pass by.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { JOLT_COMMIT } from '../../../../sdk-core/src/contracts/writtenFormats.ts'
import type { Model } from '../../physics/tiles/engine.ts'
import { modelSurface } from './modelSurface.ts'
import { raycastNow, type OverlapBox, type SurfaceQueryOptions } from './surfaceQueries.ts'
import { overlapNow } from './surfaceOverlap.ts'
import { boxQuery, rayQuery } from './surfaceInputs.ts'
import { FLOOR, FLOOR_TRIANGLES, served, surfaceBytes } from './surface.fixture.ts'
import { walk } from './surfaceCopies.fixture.ts'
import { markHelper } from '../../session/world/helperMark.ts'

/** The queries as a world asks them, each input through its door (`surfaceInputs.ts`), of its one
 *  record (`walk`). */
const cast = (models: Model[], ray: Ray, options?: SurfaceQueryOptions) =>
  raycastNow(models, rayQuery(ray, options), walk)
const meet = (models: Model[], box: OverlapBox, options?: SurfaceQueryOptions) =>
  overlapNow(models, boxQuery(box, options), walk)

/** A compiled model of the record `record`, in `scene`. */
function model(scene: Object3D, record: { base: string }) {
  const node = Object.assign(new Object3D(), { isLoadedModel: true as const, record }) as Model
  scene.add(node)
  return node
}

test('a model’s surface is its every collider at each node, in its frame, read once a record', async (t) => {
  const fetched = served(t)
  const scene = new Object3D(),
    record = { base: 'https://models.test/rock/' }
  const rock = model(scene, record)
  const surface = await modelSurface(rock)
  assert.equal(surface.indices.length / 3, 4, 'the floor twice')
  assert.deepEqual([...surface.positions.subarray(0, 3)], [-1, 2, -1], 'node 3 places it 2 up')
  assert.deepEqual(
    [...surface.positions.subarray(12, 15)],
    [-2, 4, -2],
    'node 4, 4 up, twice as wide',
  )
  assert.deepEqual([...surface.nodes], [3, 3, 4, 4])
  assert.deepEqual([...surface.materials], [7, 7, 7, 7])
  assert.deepEqual(
    [...surface.indices.subarray(6, 9)],
    [4, 5, 6],
    'the second floor’s own vertices',
  )
  await modelSurface(model(scene, record))
  assert.deepEqual(fetched, ['physics.json', 'floor-surface.bin'], 'one file a tile, once a record')
})

test('a ray meets the nearest surface held, at each world a model stands at, and names it', async (t) => {
  served(t)
  const scene = new Object3D()
  const rock = model(scene, { base: 'https://models.test/a/' })
  const fern = model(scene, { base: 'https://models.test/b/' })
  rock.position.set(10, 0, 0)
  rock.scale.setScalar(3)
  scene.updateMatrixWorld(true)
  const down = new Ray(new Vector3(10.5, 50, 0), new Vector3(0, -2, 0))
  assert.equal(cast([rock, fern], down), null, 'no surface read yet')
  await modelSurface(rock)
  const hit = cast([rock, fern], down)!
  assert.ok(hit.object === rock)
  // Taken through the inverse of a scale of 3, within a few roundings of a double.
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9
  assert.ok(near(hit.distance, 50 - 12), 'node 4’s floor, 4 up, three times: 12 up')
  assert.ok(near(hit.point.x, 10.5) && near(hit.point.y, 12) && near(hit.point.z, 0))
  assert.deepEqual([hit.normal.x, Math.abs(hit.normal.y), hit.normal.z], [0, 1, 0])
  assert.deepEqual([hit.node, hit.material, hit.triangle >= 2], [4, 7, true])
  assert.equal(cast([rock], down, { reach: 30 }), null, 'past its reach')
  assert.equal(cast([rock], down, { skip: [scene] }), null)
  assert.equal(cast([rock], down, { objects: [fern] }), null)
  // Node 4's floor reaches 2 × 3 = 6 m either side of the model, node 3's 3: 17 along x is past both.
  const beside = new Ray(new Vector3(10 + 7, 50, 0), new Vector3(0, -1, 0))
  assert.equal(cast([rock], beside), null, 'past both floors')
  rock.visible = false
  assert.equal(cast([rock], down), null, 'a hidden model passes by')
  assert.equal(cast([rock], down, { reach: 0 }), null, 'a reach of 0, as `world.raycast` takes it')
})

test('a mirrored model’s normal faces as its triangle’s winding does in the world, as an unmirrored one’s', async (t) => {
  served(t)
  const scene = new Object3D()
  const plain = model(scene, { base: 'https://models.test/plain/' })
  const mirrored = model(scene, { base: 'https://models.test/mirrored/' })
  mirrored.position.set(20, 0, 0)
  mirrored.scale.set(1, -1, 1)
  scene.updateMatrixWorld(true)
  await Promise.all([modelSurface(plain), modelSurface(mirrored)])
  // The floor's corners turn about -y; mirrored in y, they turn the other way round in the model,
  // and about -y again in the world.
  const down = new Ray(new Vector3(0.5, 10, 0), new Vector3(0, -1, 0))
  assert.equal(cast([plain], down)?.normal.y, -1)
  const hit = cast([mirrored], new Ray(new Vector3(20.5, -10, 0), new Vector3(0, 1, 0)))!
  assert.ok(Math.abs(hit.point.y + 4) < 1e-9, 'node 4’s floor, mirrored 4 down')
  assert.equal(hit.normal.y, -1)
})

test('a box meets the first surface held it overlaps, at each world, as the ray does', async (t) => {
  served(t)
  const scene = new Object3D()
  const rock = model(scene, { base: 'https://models.test/c/' })
  rock.position.set(0, 1, 0)
  scene.updateMatrixWorld(true)
  await modelSurface(rock)
  const box = (y: number, half = 0.25) => ({
    center: { x: 0.5, y, z: 0 },
    halfExtents: { x: half, y: half, z: half },
  })
  assert.deepEqual(meet([rock], box(3.1)), {
    object: rock,
    triangle: 0,
    node: 3,
    material: 7,
  })
  assert.equal(meet([rock], box(4)), null, 'between the floors, 3 and 5 up')
  assert.equal(meet([rock], box(5.2))?.node, 4)
  // Turned 45° about x, its corner reaches down 0.35 to the floor 3 up.
  const turned = {
    ...box(3.3),
    rotation: { x: Math.sin(Math.PI / 8), y: 0, z: 0, w: Math.cos(Math.PI / 8) },
  }
  assert.equal(meet([rock], turned)?.node, 3)
  assert.equal(meet([rock], { ...box(3.3), rotation: { x: 0, y: 0, z: 0, w: 1 } }), null)
  assert.throws(() => meet([rock], box(3, -1)), { code: 'INVALID_OVERLAP' })
})

test('a model cooked before its tiles held surfaces is refused, named, and read again when asked', async (t) => {
  served(t, { surface: null })
  const scene = new Object3D()
  const old = model(scene, { base: 'https://models.test/old/' })
  await assert.rejects(modelSurface(old), { code: 'MODEL_SURFACE' })
  await assert.rejects(modelSurface(old), { code: 'MODEL_SURFACE' }, 'asked again, read again')
})

test('a world’s queries pass a helper mark by, as its pick does, unless asked', async (t) => {
  served(t)
  const scene = new Object3D()
  const rock = model(scene, { base: 'https://models.test/marked/' })
  scene.updateMatrixWorld(true)
  await modelSurface(rock)
  const models = [rock]
  const down = new Ray(new Vector3(0.5, 10, 0), new Vector3(0, -1, 0))
  assert.equal(cast(models, down)?.node, 4, 'unmarked, met')
  markHelper(rock)
  assert.equal(cast(models, down), null, 'a helper passed by')
  assert.equal(cast(models, down, { helpers: true })?.node, 4)
  const box = { center: { x: 0.5, y: 4, z: 0 }, halfExtents: { x: 0.25, y: 0.25, z: 0.25 } }
  assert.equal(meet(models, box), null)
  assert.equal(meet(models, box, { helpers: true })?.node, 4)
})

test('a node set to collide with nothing is passed by, as the physics passes it, and met again once set back', async (t) => {
  served(t)
  const scene = new Object3D()
  const rock = model(scene, { base: 'https://models.test/aside/' })
  scene.updateMatrixWorld(true)
  await modelSurface(rock)
  // What of it collides as a loaded model says it (`_collides`): the nodes `setNodeCollision` left.
  const aside = new Set<number>()
  rock._collides = () => ({ changes: aside.size, holds: (node) => !aside.has(node) })
  const down = new Ray(new Vector3(0.5, 10, 0), new Vector3(0, -1, 0))
  const box = { center: { x: 0.5, y: 4, z: 0 }, halfExtents: { x: 0.25, y: 0.25, z: 0.25 } }
  assert.deepEqual([cast([rock], down)?.node, meet([rock], box)?.node], [4, 4])
  aside.add(4)
  assert.equal(cast([rock], down)?.node, 3, 'node 4 passed by: the floor under it')
  assert.equal(meet([rock], box), null)
  aside.delete(4)
  assert.deepEqual([cast([rock], down)?.node, meet([rock], box)?.node], [4, 4])
  rock.collision = false
  assert.equal(cast([rock], down), null, 'a model that collides with nothing, none of it')
})

test('a query a model throws in holds no model past it, the one it hit before included', async (t) => {
  served(t)
  const scene = new Object3D()
  const rock = model(scene, { base: 'https://models.test/before/' })
  const broken = model(scene, { base: 'https://models.test/broken/' })
  scene.updateMatrixWorld(true)
  await Promise.all([modelSurface(rock), modelSurface(broken)])
  // A page's model whose read of what collides throws, tested after the one the ray hits.
  broken._collides = () => {
    throw new Error('a page defect')
  }
  const down = new Ray(new Vector3(0.5, 10, 0), new Vector3(0, -1, 0))
  const box = { center: { x: 0.5, y: 4, z: 0 }, halfExtents: { x: 0.25, y: 0.25, z: 0.25 } }
  // Compared, never inspected: a model's graph printed whole is no failure message.
  assert.throws(() => cast([rock, broken], down), /a page defect/)
  assert.ok(walk.tested.model === undefined, 'the ray’s model tested let go')
  assert.ok(walk.best.model === undefined, 'and the model it hit')
  assert.throws(() => meet([broken, rock], box), /a page defect/)
  assert.ok(walk.tested.model === undefined, 'the box’s')
  assert.equal(cast([rock], down)?.node, 4, 'the next query answers')
})

test('every tile’s file is asked at once, before the first arrives; a refused one rejects the surface', async (t) => {
  const tile = (name: string, x: number) => ({
    ...{ url: `objects/${name}.bin`, sha256: 'a'.repeat(64), bytes: 64, triangles: 2 },
    bounds: [x - 1, 0, -1, x + 1, 0, 1],
    surface: { url: `objects/${name}-surface.bin`, sha256: 'b'.repeat(64), bytes: 88 },
  })
  const physics = {
    ...{ formatVersion: 2, jolt: JOLT_COMMIT },
    colliders: [
      {
        ...{ kind: 'mesh', primitive: 0, material: 0, tolerance: 0, hausdorff: 0, triangles: 6 },
        tiles: [tile('west', -1), tile('east', 1), tile('far', 3)],
      },
    ],
    instances: [
      { node: 0, collider: 0, position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
    ],
  }
  let asked = 0,
    askedAtFirst = -1
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('physics.json')) return new Response(JSON.stringify(physics))
    asked++
    // Each file arrives a few turns later: the files asked meanwhile are counted.
    await new Promise((done) => setTimeout(done, 5))
    if (askedAtFirst < 0) askedAtFirst = asked
    if (url.includes('far')) return new Response('refused', { status: 404 })
    return new Response(surfaceBytes(FLOOR, FLOOR_TRIANGLES).slice())
  })
  const scene = new Object3D()
  await assert.rejects(modelSurface(model(scene, { base: 'https://models.test/strip/' })))
  assert.equal(askedAtFirst, 3, 'the three asked before the first arrived')
})
