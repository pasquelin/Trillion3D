// A compiled model's surface (`model.surface()`): its cook's every collider at each node placing it,
// in the model's frame, read once a model; and the queries made of it at once — a ray
// (`raycastNow`, the reference's trace against complex collision a foliage brush places by) and a
// box (`overlapNow`, `OverlapBlockingTestByChannel`) —, at each world a model stands at: a placement
// moved and scaled, each copy of a model's instances up to its count; a hidden model, one `skip` names and one
// whose surface was not read pass by.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { Ray } from '../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import { JOLT_COMMIT } from '../../../sdk-core/src/contracts/writtenFormats.ts'
import type { Model } from '../physics/tiles/tilePlace.ts'
import { modelSurface } from './modelSurface.ts'
import { raycastNow } from './surfaceQueries.ts'
import { overlapNow } from './surfaceOverlap.ts'
import { surfaceBytes } from './surface.fixture.ts'
import { markHelper } from '../session/world/helperMark.ts'

/** A 2 × 2 m floor at y 0, over x and z from -1 to 1. */
const FLOOR = [-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]
const FLOOR_TRIANGLES = [0, 1, 2, 0, 2, 3]

/** The cook of a model whose one floor collider node 3 places 2 up, node 4 4 up and twice as wide;
 *  the files served, those fetched counted. */
function served(t: TestContext, surface = true) {
  const tile = {
    ...{ url: 'objects/floor.bin', sha256: 'a'.repeat(64), bytes: 64, triangles: 2 },
    bounds: [-1, 0, -1, 1, 0, 1],
    ...(surface && {
      surface: { url: 'objects/floor-surface.bin', sha256: 'b'.repeat(64), bytes: 88 },
    }),
  }
  const at = (node: number, y: number, scale: number) => ({
    ...{ node, collider: 0, position: [0, y, 0] },
    ...{ rotation: [0, 0, 0, 1], scale: [scale, 1, scale] },
  })
  const physics = {
    ...{ formatVersion: 2, jolt: JOLT_COMMIT },
    colliders: [
      {
        kind: 'mesh',
        primitive: 0,
        material: 7,
        tolerance: 0,
        hausdorff: 0,
        triangles: 2,
        tiles: [tile],
      },
    ],
    instances: [at(3, 2, 1), at(4, 4, 2)],
  }
  const fetched: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    fetched.push(url.split('/').pop()!)
    if (url.endsWith('physics.json')) return new Response(JSON.stringify(physics))
    return new Response(surfaceBytes(FLOOR, FLOOR_TRIANGLES).slice())
  })
  return fetched
}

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
  assert.equal(raycastNow([rock, fern], down), null, 'no surface read yet')
  await modelSurface(rock)
  const hit = raycastNow([rock, fern], down)!
  assert.ok(hit.object === rock)
  // Taken through the inverse of a scale of 3, within a few roundings of a double.
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9
  assert.ok(near(hit.distance, 50 - 12), 'node 4’s floor, 4 up, three times: 12 up')
  assert.ok(near(hit.point.x, 10.5) && near(hit.point.y, 12) && near(hit.point.z, 0))
  assert.deepEqual([hit.normal.x, Math.abs(hit.normal.y), hit.normal.z], [0, 1, 0])
  assert.deepEqual([hit.node, hit.material, hit.triangle >= 2], [4, 7, true])
  assert.equal(raycastNow([rock], down, { reach: 30 }), null, 'past its reach')
  assert.equal(raycastNow([rock], down, { skip: [scene] }), null)
  assert.equal(raycastNow([rock], down, { objects: [fern] }), null)
  // Node 4's floor reaches 2 × 3 = 6 m either side of the model, node 3's 3: 17 along x is past both.
  const beside = new Ray(new Vector3(10 + 7, 50, 0), new Vector3(0, -1, 0))
  assert.equal(raycastNow([rock], beside), null, 'past both floors')
  rock.visible = false
  assert.equal(raycastNow([rock], down), null, 'a hidden model passes by')
  assert.throws(() => raycastNow([rock], down, { reach: 0 }), { code: 'INVALID_RAYCAST_REACH' })
})

test('a model’s instances are met at each copy up to their count, the copy named', async (t) => {
  served(t)
  const scene = new Object3D()
  const record = { base: 'https://models.test/grass/' }
  const copies = Object.assign(model(scene, record), {
    isModelInstances: true as const,
    count: 2,
    instanceMatrix: { array: new Float32Array(48) },
  })
  const matrices = copies.instanceMatrix.array
  for (let k = 0; k < 3; k++)
    matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 20 * k, 0, 0, 1], 16 * k)
  scene.updateMatrixWorld(true)
  await modelSurface(copies)
  const at = (x: number) =>
    raycastNow([copies], new Ray(new Vector3(x, 10, 0), new Vector3(0, -1, 0)))
  assert.deepEqual([at(20)?.instanceId, at(20)?.distance], [1, 6], 'copy 1, 20 along x')
  assert.equal(at(40), null, 'copy 2, past the count')
  copies.count = 3
  assert.equal(at(40)?.instanceId, 2)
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
  assert.deepEqual(overlapNow([rock], box(3.1)), {
    object: rock,
    triangle: 0,
    node: 3,
    material: 7,
  })
  assert.equal(overlapNow([rock], box(4)), null, 'between the floors, 3 and 5 up')
  assert.equal(overlapNow([rock], box(5.2))?.node, 4)
  // Turned 45° about x, its corner reaches down 0.35 to the floor 3 up.
  const turned = {
    ...box(3.3),
    rotation: { x: Math.sin(Math.PI / 8), y: 0, z: 0, w: Math.cos(Math.PI / 8) },
  }
  assert.equal(overlapNow([rock], turned)?.node, 3)
  assert.equal(overlapNow([rock], { ...box(3.3), rotation: { x: 0, y: 0, z: 0, w: 1 } }), null)
  assert.throws(() => overlapNow([rock], box(3, -1)), { code: 'INVALID_OVERLAP' })
})

test('a model cooked before its tiles held surfaces is refused, named, and read again when asked', async (t) => {
  served(t, false)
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
  assert.equal(raycastNow(models, down)?.node, 4, 'unmarked, met')
  markHelper(rock)
  assert.equal(raycastNow(models, down), null, 'a helper passed by')
  assert.equal(raycastNow(models, down, { helpers: true })?.node, 4)
  const box = { center: { x: 0.5, y: 4, z: 0 }, halfExtents: { x: 0.25, y: 0.25, z: 0.25 } }
  assert.equal(overlapNow(models, box), null)
  assert.equal(overlapNow(models, box, { helpers: true })?.node, 4)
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
  assert.deepEqual([raycastNow([rock], down)?.node, overlapNow([rock], box)?.node], [4, 4])
  aside.add(4)
  assert.equal(raycastNow([rock], down)?.node, 3, 'node 4 passed by: the floor under it')
  assert.equal(overlapNow([rock], box), null)
  aside.delete(4)
  assert.deepEqual([raycastNow([rock], down)?.node, overlapNow([rock], box)?.node], [4, 4])
  rock.collision = false
  assert.equal(raycastNow([rock], down), null, 'a model that collides with nothing, none of it')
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
