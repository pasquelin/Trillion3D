// An image after which no root was written reads none of them, through the frame's own wiring; a write through any home of what
// they say is read at the next image, the record written as a poll of every image would have written it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { settleRoot } from '../../placement/hidden.ts'
import { markCasting, SHADOWLESS_ROOT } from '../../visibility/shader/castingMark.ts'
import { disposeDistanceFields } from './frame.ts'
import { rig } from './frameRig.fixture.ts'

/** The images until the scene's pipelines are made and the first placements written, nothing left to read. */
async function settled(count: number) {
  const seen = rig(count)
  for (let k = 0; k < 4; k++) await seen.image()
  seen.asked.now = 0
  return seen
}

/** How many placements the next image asks about. */
async function next(seen: Awaited<ReturnType<typeof settled>>) {
  seen.asked.now = 0
  await seen.image()
  return seen.asked.now
}

test('a still image asks nothing of the placements, and each write brings one image that does', async (t) => {
  const seen = await settled(3)
  t.after(() => disposeDistanceFields(seen.rt))
  const [root] = seen.roots
  assert.ok(seen.rt.distanceFields?.scene.meshes.count === 3, 'placed')
  assert.equal(await next(seen), 0, 'still')
  assert.equal(await next(seen), 0, 'still again')
  worldMoved(root)
  assert.equal(await next(seen), 3, 'a world moved')
  assert.equal(await next(seen), 0)
  markCasting(root, SHADOWLESS_ROOT)
  assert.equal(await next(seen), 3, 'a mark')
  assert.equal(await next(seen), 0)
  root.hidden = true
  settleRoot(root, 0)
  assert.equal(await next(seen), 1, 'parked')
  assert.equal(await next(seen), 0)
  seen.mobility.move(1, seen.roots[1].world.elements, true)
  assert.equal(await next(seen), 1, 'one begins to move')
  assert.equal(await next(seen), 0)
})

test('a placement written in a still run is the one a poll would have left: the world read at its version alone', async (t) => {
  const seen = await settled(2)
  t.after(() => disposeDistanceFields(seen.rt))
  const placed = seen.rt.distanceFields!.scene.meshes.placements[0]
  const before = placed.box[0]
  const elements = placed.root.world.elements as Float64Array
  elements[12] += 7
  await seen.image()
  assert.equal(placed.box[0], before, 'written with no new version: unread, as before')
  worldMoved(placed.root as { worldAt?: number })
  await seen.image()
  assert.equal(placed.box[0], before + 700, 'its version moved')
})

test('a write among many brings an image that asks of the placement it names alone', async (t) => {
  const seen = await settled(16)
  t.after(() => disposeDistanceFields(seen.rt))
  worldMoved(seen.roots[3], 3)
  assert.equal(await next(seen), 1)
  assert.equal(await next(seen), 0)
  worldMoved(seen.roots[3])
  assert.equal(await next(seen), 16, 'one that names no rank asks of them all')
})

test('another share of a voxel the surfaces are told off by is in the records of still meshes at the very next image', async (t) => {
  const seen = await settled(3)
  t.after(() => disposeDistanceFields(seen.rt))
  const written = async () => {
    const from = seen.gpu.writes.length
    await seen.image()
    return seen.gpu.writes.slice(from).filter(({ buffer }) => buffer.label?.includes('object data'))
      .length
  }
  assert.equal(await written(), 0, 'still')
  Object.assign(seen.rt.context, { meshFieldSurfaceBiasExpand: 1 })
  assert.ok((await written()) > 0)
  assert.equal(seen.rt.distanceFields!.settings.meshFieldSurfaceBiasExpand, 1)
  assert.equal(await written(), 0, 'once')
})
