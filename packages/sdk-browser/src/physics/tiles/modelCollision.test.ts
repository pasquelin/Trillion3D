// A compiled model that does not collide (`LoadedModel.collision`): its cook neither read nor made.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { loadedModel } from '../../session/world/models/models.fixture.ts'
import { Scene } from '../../session/world/scene.ts'
import { readScene } from '../../session/saved/read.ts'
import { castDown, startModule } from '../module.fixture.ts'
import { worldPhysicsAlone } from '../worldPhysics.fixture.ts'
import { fakeWorkers, loaded } from '../worker.fixture.ts'
import {
  cooked,
  declared,
  fixture,
  landed,
  modelStreamer,
  place,
  stubFetch,
} from './tiles.fixture.ts'

/** A model placing the cook's golden ramp (rising from 0 to 1 along x over 2 m), its files
 *  served, beside a started module: the streamer, the module and the files fetched. */
async function rampModel() {
  const bytes = new Uint8Array(await fixture('ramp-tile.bin'))
  const tile = { url: 'ramp.bin', sha256: 'a'.repeat(64), bytes: bytes.length, triangles: 2 }
  const collider = { kind: 'mesh', tiles: [{ ...tile, bounds: [0, 0, -1, 2, 1, 1] }] }
  const fetched = stubFetch(cooked([collider], [place(0)]), bytes)
  return { ...modelStreamer({ bodies: 16 }), fetched, jolt: await startModule() }
}

/** The height a ray down at x = 1 meets after the streamer looked at its scene and stepped, or
 *  `null`. */
async function groundAfterScan(rig: Awaited<ReturnType<typeof rampModel>>) {
  rig.tiles.scan(rig.scene)
  await landed()
  rig.tiles.update([1, 5, 0], 100)
  await landed()
  rig.jolt.step(rig.writer.length ? rig.writer.take() : null, 0)
  const hit = castDown(rig.jolt, 1)
  return hit[0] === 0xffffffff ? null : Math.round(new Float32Array(hit.buffer)[3] * 100) / 100
}

test('a model that does not collide reads no cook and makes no ground; set back, its ground is made', async () => {
  const rig = await rampModel()
  Object.assign(rig.model, { collision: false })
  assert.equal(await groundAfterScan(rig), null, 'a ray down passes through')
  assert.deepEqual(rig.fetched, [], 'not even its physics.json')
  Object.assign(rig.model, { collision: true })
  assert.equal(await groundAfterScan(rig), 0.5, 'collides again')
  assert.deepEqual(rig.fetched, ['physics.json', 'ramp.bin'])
  Object.assign(rig.model, { collision: false })
  assert.equal(await groundAfterScan(rig), null, 'its ground let go of')
  assert.deepEqual(rig.errors, [])
})

test('model.collision, written live, reaches the physics: its cook let go of, then read again', async () => {
  const { workers, restore } = fakeWorkers()
  const fetched = stubFetch(cooked([], []), new Uint8Array(0))
  try {
    const scene = new Group()
    const runtime = { invalidate() {}, explorer: null }
    const physics = worldPhysicsAlone(runtime, scene, () => new Camera('perspective'), true)
    await loaded()
    workers[0].onmessage({ data: { type: 'ready' } })
    const model = loadedModel([]).loaded
    scene.add(model)
    physics.frame()
    assert.deepEqual(fetched, ['physics.json'], 'opened with the scene')
    model.collision = false
    physics.frame()
    model.collision = false
    model.collision = true
    physics.frame()
    assert.deepEqual(fetched, ['physics.json', 'physics.json'], 'let go of, then opened again')
    physics.dispose()
  } finally {
    restore()
  }
})

test('model.collision written in a resting world asks the frame that lets its cook go', async () => {
  const { workers, restore } = fakeWorkers()
  stubFetch(cooked([], []), new Uint8Array(0))
  try {
    const scene = new Group()
    let asked = 0
    const runtime = { invalidate: () => void asked++, explorer: null }
    const physics = worldPhysicsAlone(runtime, scene, () => new Camera('perspective'), true)
    await loaded()
    workers[0].onmessage({ data: { type: 'ready' } })
    const model = loadedModel([]).loaded
    scene.add(model)
    physics.frame()
    const resting = asked
    model.collision = false
    assert.equal(asked, resting + 1, 'a frame asked: nothing else redraws a resting world')
    model.collision = true
    assert.equal(asked, resting + 2)
    physics.dispose()
  } finally {
    restore()
  }
})

test('scene.load(url, { collision: false }) adds a model that does not collide; a saved scene keeps it', async () => {
  const scene = new Scene(async () => loadedModel([]).loaded)
  const decoration = await scene.load('file:///cache/manifest.json', { collision: false })
  const ground = await scene.load('file:///cache/manifest.json')
  assert.deepEqual([decoration.collision, ground.collision], [false, true])
  const saved = scene.toJSON()
  const url = 'file:///cache/manifest.json'
  assert.deepEqual(
    saved.children.map((node) => node.model),
    [{ url, collision: false }, { url }],
  )
  const again = new Scene(async () => loadedModel([]).loaded)
  await readScene(again, saved)
  assert.deepEqual(
    again.children.map((model) => (model as typeof decoration).collision),
    [false, true],
  )
})

/** A loaded model placing the golden ramp twice — node 0's from x = 0 to 2, node 1's from x = 10
 *  to 12 — and declaring a kinematic box on node 2 at x = 20, beside a started module: the
 *  streamer over it, the model in its place. */
async function rampsAndBox() {
  const bytes = new Uint8Array(await fixture('ramp-tile.bin'))
  const tile = { url: 'ramp.bin', sha256: 'a'.repeat(64), bytes: bytes.length, triangles: 2 }
  const collider = { kind: 'mesh', tiles: [{ ...tile, bounds: [0, 0, -1, 2, 1, 1] }] }
  const box = declared(
    2,
    [20, 1, 0],
    { isKinematic: true },
    { type: 'box', box: { size: [1, 1, 1] } },
  )
  stubFetch({ ...cooked([collider, collider], [place(0), place(1)]), bodies: [box] }, bytes)
  const rig = { ...modelStreamer({ bodies: 16 }), jolt: await startModule() }
  const model = loadedModel([]).loaded
  rig.scene.remove(rig.model)
  rig.scene.add(model)
  return { ...rig, model }
}

/** What a ray down meets at x = 1, 11 and 20 once the streamer looked at its scene and stepped:
 *  whether each hits. */
async function hitsAfterUpdate(rig: Awaited<ReturnType<typeof rampsAndBox>>) {
  rig.tiles.scan(rig.scene)
  for (let look = 0; look < 3; look++) {
    await landed()
    rig.tiles.update([10, 5, 0], 100)
  }
  await landed()
  rig.jolt.step(rig.writer.length ? rig.writer.take() : null, 0)
  return [1, 11, 20].map((x) => castDown(rig.jolt, x)[0] !== 0xffffffff)
}

test('a node set to collide with nothing lets go of its ground and of the body its file declares on it, the others kept; set back, they are made again', async () => {
  const rig = await rampsAndBox()
  assert.deepEqual(await hitsAfterUpdate(rig), [true, true, true], 'two grounds and a box')
  rig.model.setNodeCollision(1, false).setNodeCollision(2, false)
  assert.deepEqual(await hitsAfterUpdate(rig), [true, false, false], 'node 0 alone collides')
  rig.model.setNodeCollision(1, true).setNodeCollision(2, true)
  assert.deepEqual(await hitsAfterUpdate(rig), [true, true, true], 'made again')
  assert.deepEqual(rig.errors, [])
})

test('a saved scene keeps the nodes a model set aside, and reads them back', async () => {
  const url = 'file:///cache/manifest.json'
  const scene = new Scene(async () => loadedModel([]).loaded)
  const model = await scene.load(url)
  model.setNodeCollision(3, false).setNodeCollision(1, false)
  const saved = scene.toJSON()
  const unnamed = [3, 1].map((rank) => ({ rank, name: '' }))
  assert.deepEqual(saved.children[0]!.model, { url, noCollision: unnamed }, 'by rank and name')
  model.setNodeCollision(3, true).setNodeCollision(1, true)
  assert.deepEqual(scene.toJSON().children[0]!.model, { url }, 'none set aside, none written')
  const again = new Scene(async () => loadedModel([]).loaded)
  await readScene(again, saved)
  const read = again.children[0] as typeof model
  assert.deepEqual(
    [0, 1, 2, 3].map((node) => read.nodeCollision(node)),
    [true, false, true, false],
  )
})
