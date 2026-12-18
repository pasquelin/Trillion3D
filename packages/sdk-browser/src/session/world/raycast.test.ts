import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { canvasRay, createWorldRaycast } from './raycast.ts'
import { recordedRaycast } from './raycast.fixture.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { markHelper } from './helperMark.ts'
import type { Engine } from '../engine/types.ts'
import type { EngineHit } from '../../api/query/types.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import type { WorldView } from './views.ts'
import { loadedModel } from './models/models.fixture.ts'
import { placeModel, type LoadedModel } from './models/loadedModel.ts'
import { ModelInstances } from './models/modelInstances.ts'
import { placedRowOf } from './models/placedRows.ts'
import { rootedUnder } from '../../scene/host/world/rooted.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'

test('a canvas point aims at the shape the frame is drawn at, not the CSS box', () => {
  const camera = new Camera('perspective', { fov: 50 })
  // A square CSS box whose drawing buffer is twice as wide: the frame is drawn at 2 : 1.
  const canvas = { clientWidth: 400, clientHeight: 400, width: 800, height: 400 }
  const ray = canvasRay(camera, canvas as HTMLCanvasElement, { x: 400, y: 200 })
  const edge = camera.rayThrough(1, 0, 2)
  assert.ok(ray.direction.distanceTo(edge.direction) < 1e-12)
})

test('a point of a view over a rectangle of the canvas is read in that rectangle, at its shape', () => {
  const camera = new Camera('perspective', { fov: 50 })
  // The right half of a 400 × 200 box drawn at twice its CSS size: a square view of 400 pixels.
  const canvas = {
    clientWidth: 400,
    clientHeight: 200,
    width: 800,
    height: 400,
  } as HTMLCanvasElement
  const right = { x: 200, y: 0, width: 200, height: 200 }
  const centre = canvasRay(camera, canvas, { x: 300, y: 100 }, undefined, right)
  assert.ok(centre.direction.distanceTo(camera.rayThrough(0, 0, 1).direction) < 1e-12, 'its centre')
  const edge = canvasRay(camera, canvas, { x: 400, y: 50 }, undefined, right)
  const expected = camera.rayThrough(1, 0.5, 1)
  assert.ok(edge.direction.distanceTo(expected.direction) < 1e-12, 'its right edge, at its shape')
})

test('a canvas point is read in the rectangle the main view is drawn over', () => {
  const { raycast, asked } = recordedRaycast({
    viewport: { x: 200, y: 200, width: 200, height: 200 },
  })
  void raycast({ x: 300, y: 300 })
  const ahead = new Camera('perspective', { fov: 50 }).rayThrough(0, 0, 1)
  assert.ok(
    asked[0].ray.direction.distanceTo(ahead.direction) < 1e-12,
    'its centre, straight ahead',
  )
})

test('world.raycast always answers a promise, from the engine, its direction a unit vector', async () => {
  const { raycast, asked } = recordedRaycast()
  const answer = raycast(new Ray(new Vector3(0, 0, 5), new Vector3(0, 0, -3)))
  assert.ok(answer instanceof Promise, 'a promise, never a hit at once')
  assert.equal(await answer, null)
  assert.equal(asked.length, 1, 'one ray to the engine')
  assert.ok(Math.abs(asked[0].ray.direction.length() - 1) < 1e-12)
  assert.ok(raycast({ x: 200, y: 200 }) instanceof Promise, 'a canvas point too')
  const closed = recordedRaycast({ engine: false }).raycast({ x: 200, y: 200 })
  assert.equal(await closed, null, 'a world with no session answers none')
})

test('the helper marks are passed by unless asked, and the objects are handed on', () => {
  const { raycast, asked } = recordedRaycast()
  const mark = markHelper(new Group()),
    picked = new Group()
  raycast({ x: 200, y: 200 })
  assert.ok(asked[0].filter?.skip?.includes(mark), 'a helper is passed by')
  raycast({ x: 200, y: 200 }, { helpers: true, objects: [picked] })
  assert.deepEqual(asked[1].filter, { objects: [picked], skip: [] })
})

test('a line is hit within one world unit by default, or as asked; a hit as far as asked', () => {
  const { raycast, asked } = recordedRaycast()
  raycast({ x: 200, y: 200 })
  raycast({ x: 200, y: 200 }, { lineThreshold: 0.25, reach: 12 })
  assert.deepEqual(
    asked.map(({ bounds }) => ({ ...bounds, facing: undefined })),
    [
      { reach: undefined, lineReach: 1, lineSlope: 0, facing: undefined },
      { reach: 12, lineReach: 0.25, lineSlope: 0, facing: undefined },
    ],
  )
})

test('a ray meets the sprites as the view it is cast through draws them: its camera’s view-projection', () => {
  const { raycast, asked } = recordedRaycast()
  const seen = new Camera('perspective', { fov: 30 })
  seen.position.set(1, 2, 3)
  seen.lookAt(0, 0, 0)
  const canvas = { clientWidth: 400, clientHeight: 400, width: 400, height: 400 }
  raycast(new Ray(new Vector3(0, 0, 5), new Vector3(0, 0, -1)))
  raycast({ x: 200, y: 200 }, { view: { camera: seen, canvas } as unknown as WorldView })
  const viewProj = (c: Camera) =>
    Array.from(new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).elements)
  const main = new Camera('perspective', { fov: 50 })
  assert.deepEqual(Array.from(asked[0]!.bounds!.facing!), viewProj(main), 'the main view’s')
  assert.deepEqual(Array.from(asked[1]!.bounds!.facing!), viewProj(seen), 'the view asked')
})

test('a line is hit within pixels of the view, at every distance: a slope in perspective, a reach in orthographic', () => {
  const { raycast, asked } = recordedRaycast()
  raycast({ x: 200, y: 200 }, { lineThreshold: 0, linePixels: 4 })
  // Four of 400 pixels of a 50° view: a hundredth of the view's height a unit ahead.
  const slope = (4 * 2 * Math.tan((25 * Math.PI) / 180)) / 400
  assert.ok(
    Math.abs(asked[0]!.bounds!.lineSlope! - slope) < 1e-12,
    `${asked[0]!.bounds!.lineSlope}`,
  )
  assert.equal(asked[0]!.bounds!.lineReach, 0)
  const flat = recordedRaycast({ orthographic: true })
  flat.raycast({ x: 200, y: 200 }, { lineThreshold: 0.5, linePixels: 4 })
  // A box 4 units high over 400 pixels: four pixels are 0.04 units, at every distance.
  assert.ok(Math.abs(flat.asked[0]!.bounds!.lineReach! - 0.54) < 1e-12)
  assert.equal(flat.asked[0]!.bounds!.lineSlope, 0)
})

test('an overscanned view’s pixels are read in the picture it draws, wider than its field or box', () => {
  const { raycast, asked } = recordedRaycast({ overscan: 0.3 })
  raycast({ x: 200, y: 200 }, { lineThreshold: 0, linePixels: 4 })
  const slope = (4 * 2 * Math.tan((25 * Math.PI) / 180) * 1.3) / 400
  assert.ok(Math.abs(asked[0]!.bounds!.lineSlope! - slope) < 1e-12)
  const flat = recordedRaycast({ orthographic: true, overscan: 0.3 })
  flat.raycast({ x: 200, y: 200 }, { lineThreshold: 0.5, linePixels: 4 })
  assert.ok(Math.abs(flat.asked[0]!.bounds!.lineReach! - 0.552) < 1e-12)
})

test('a reach that is no distance is refused by name, nothing cast, a text as `raycastNow` refuses it', async () => {
  const { raycast, asked } = recordedRaycast()
  const text = (value: string) => value as unknown as number
  for (const reach of [Number.NaN, -1, text('5')])
    await assert.rejects(raycast({ x: 200, y: 200 }, { reach }), { code: 'INVALID_RAYCAST_REACH' })
  for (const linePixels of [Number.NaN, -2, text('2')])
    await assert.rejects(raycast({ x: 200, y: 200 }, { linePixels }), {
      code: 'INVALID_RAYCAST_REACH',
    })
  assert.equal(asked.length, 0)
  await raycast({ x: 200, y: 200 }, { reach: 0 })
  assert.equal(asked.length, 1, 'a reach of 0 is one')
})

const down = new Ray(new Vector3(0, 0, 5), new Vector3(0, 0, -1))

/** What a world's raycast answers of an engine hit on `object`, drawn at `placement` — by a
 *  partition's cell placing source node `source`, if given —, its scene holding `models`. */
function answerOf(object: Object3D, placement: number, models: LoadedModel[], source?: number) {
  const answer: EngineHit = {
    object,
    point: new Vector3(0, 0, -3),
    normal: new Vector3(0, 0, 1),
    distance: 8,
    face: 1,
    placement,
    source,
  }
  return recordedRaycast({ answer, models }).raycast(down)
}

test('a hit on a loaded model names the node of the placement that drew it, under that placed model', async () => {
  // Two placements of one model: its mesh is drawn at one row each, from the graph they share.
  const { loaded, drawn } = loadedModel([{ meshes: 0 }])
  drawn[0]!.name = 'Sphere033'
  const again = placeModel(loaded),
    both = [loaded, again]
  const hit = await answerOf(drawn[0]!, 1, both)
  assert.ok(hit)
  assert.notEqual(hit.object, drawn[0], 'not the graph the placements share')
  assert.ok(rootedUnder(hit.object, again), 'under the second placement, the actor the row draws')
  assert.equal(again.getObjectByName('Sphere033'), hit.object, 'the node a page looks up')
  assert.equal('placement' in hit, false, 'the engine’s rank stays the engine’s')
  const first = await answerOf(drawn[0]!, 0, both)
  assert.equal(first?.object, loaded.getObjectByName('Sphere033'), 'the first placement its own')
  // A placement the scene holds no more: no node a page knows, no hit.
  assert.equal(await answerOf(drawn[0]!, 1, [loaded]), null)
  assert.equal(await answerOf(drawn[0]!, 7, both), null)
})

test('a hit on a row drawing a placement’s own object of a mesh names that placement’s node', async () => {
  const { loaded, drawn } = loadedModel([{ meshes: 0 }])
  drawn[0]!.name = 'Sphere033'
  const again = placeModel(loaded),
    node = again.getObjectByName('Sphere033')!
  // The placement holds a node of its own: its row draws its own object of the mesh.
  const own = placedRowOf(again, drawn[0]!)
  assert.notEqual(own, drawn[0])
  const hit = await answerOf(own as unknown as Object3D, 1, [loaded, again])
  assert.equal(hit?.object, node, 'the node a page looks up')
})

test('a hit on a node of no loaded model names that node', async () => {
  const mesh = new Object3D()
  const { loaded } = loadedModel([{ meshes: 0 }])
  assert.equal((await answerOf(mesh, 0, [loaded]))?.object, mesh)
})

test('a hit on an instanced mesh names the mesh and the placement hit, its rank among the matrices', async () => {
  const trees = object.instanced(geometry.box(1, 1, 1), undefined, 8)
  const hit = await answerOf(trees, 5, [])
  assert.equal(hit?.object, trees)
  assert.equal(hit?.instanceId, 5)
  assert.equal('instanceId' in (await answerOf(new Object3D(), 5, []))!, false, 'a node none')
})

test('a hit on a model’s copies names the object and the copy hit, its rank in their run', async () => {
  // A model, its copies at ranks 1 to 4, and a placement of it past them at rank 5.
  const { loaded, drawn } = loadedModel([{ meshes: 0 }])
  const grass = new ModelInstances(loaded, 4),
    again = placeModel(loaded),
    all = [loaded, grass, again]
  const hit = await answerOf(drawn[0]!, 3, all)
  // Compared, never inspected: a model's graph printed whole is no failure message.
  assert.ok(hit?.object === grass, 'the copies themselves')
  assert.equal(hit?.instanceId, 2)
  assert.equal(
    (await answerOf(drawn[0]!, 1, all))?.instanceId,
    0,
    'the first copy at its run’s start',
  )
  const past = await answerOf(drawn[0]!, 5, all)
  assert.ok(past && rootedUnder(past.object, again), 'past the run, the next placement')
  assert.equal('instanceId' in past, false)
  assert.equal(
    await answerOf(drawn[0]!, 2, [loaded, again]),
    null,
    'copies the scene holds no more',
  )
})

test('a hit on a row a cell placed names the source node the cell places, or the placed model', async () => {
  // A partitioned model: the cells draw through host meshes hung on its graph's root, each row
  // knowing the source node it places (`RowCell.source`); source node 0 is a core node.
  const { loaded, drawn, source } = loadedModel([{ meshes: 0 }])
  drawn[0]!.name = 'Sphere033'
  const host = new Object3D()
  source.add(host)
  Object.assign(loaded.record.scene, { nodes: [drawn[0]] })
  const again = placeModel(loaded),
    both = [loaded, again]
  const at = (rank: number) => answerOf(host, 1, both, rank)
  assert.equal((await at(0))?.object, again.getObjectByName('Sphere033'), 'its core node, placed')
  assert.equal((await at(4))?.object, again, 'a node only a cell holds: the placed model')
  assert.equal((await at(-1))?.object, again, 'an HLOD actor’s row: the placed model')
  assert.equal(again.children.length, 1, 'no node made for the host mesh the rows draw')
})

test('the objects and the skip are handed on as the page names them: the engine names its models', async () => {
  // A loaded model among them is named by the world's lending (`EngineContext.placedTargets`).
  const { loaded } = loadedModel([{ meshes: 0 }])
  const again = placeModel(loaded),
    actor = new Group(),
    wall = new Object3D()
  actor.add(again)
  const { raycast, asked } = recordedRaycast({ models: [loaded, again] })
  await raycast(down, { objects: [actor], skip: [wall], helpers: true })
  assert.deepEqual(asked[0].filter, { objects: [actor], skip: [wall] })
})

test('a ray cast before the world holds a session waits for its opening: cast once open, none else', async () => {
  const asked: Ray[] = []
  let open = false,
    waits = 0
  const castRay = (ray: Ray) => (asked.push(ray), Promise.resolve(null))
  const canvas = { clientWidth: 400, clientHeight: 400, width: 400, height: 400 }
  const raycast = (opens: boolean) =>
    createWorldRaycast(
      () => new Camera('perspective', { fov: 50 }),
      canvas as HTMLCanvasElement,
      () => null,
      () => (open ? ({ castRay } as unknown as Engine) : undefined),
      () => [],
      async () => (waits++, (open = opens)),
    )
  // The opening ends with no session: none answered, nothing cast.
  assert.equal(await raycast(false)(down), null)
  assert.equal(asked.length, 0)
  // It ends open: the ray is cast at the session it opened.
  await raycast(true)(down)
  assert.equal(asked.length, 1)
  // A world holding its session casts at once, nothing waited for.
  await raycast(true)(down)
  assert.deepEqual([asked.length, waits], [2, 2])
})

test('a ray meets nothing its world draws still though its scene lost it, as none meets a primitive pending its delete', async () => {
  const left = { graph: new Group(), placement: 1 }
  const { raycast, asked } = recordedRaycast({ leftBehind: [left] })
  await raycast({ x: 200, y: 200 })
  assert.ok(asked[0]!.filter!.skip!.includes(left), 'skipped')
})
