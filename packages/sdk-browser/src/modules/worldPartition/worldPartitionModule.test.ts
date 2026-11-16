// The world partition is a module, on by default: a world that says nothing asks its partition as
// it always did. Off, `world.partition()` is refused (`MODULE_OFF`) before its family is fetched,
// naming how to switch it on, and again where the family arrives after the stop; the stop lets the
// page's sources, its grids' ranges and its cells' listeners go, and the handle kept from before
// refuses what would stream; on again, nothing comes back by itself: the page asks again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { WORLD_PARTITION_MODULE } from '../../../../sdk-core/src/modules/worldPartition/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import type { PartitionGrid } from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import { worldPartition } from '../../api/partitionFamily.ts'
import { families } from '../../session/host/families.ts'
import { loadedModel } from '../../session/world/models/models.fixture.ts'
import { node } from './partitionCode.fixture.ts'
import { partitionWorld } from './worldPartitionModule.fixture.ts'

/** A model whose partition holds one main grid of a compiled range of 192 m. */
function gridModel() {
  const grids: PartitionGrid[] = [
    {
      ...{ cell: 64, range: 192, priority: 0, level: 0, blocks: false, files: true },
      ...{ main: true, flat: true, name: 'MainPartition' },
    },
  ]
  return { grids, model: loadedModel([], { partitions: [{ grids }] }).loaded }
}

test('the world partition module is on by default, with its part hlod and no settings family', () => {
  const { name, enabledByDefault, requires, parts } = WORLD_PARTITION_MODULE
  assert.deepEqual(
    [name, enabledByDefault, requires, parts],
    ['worldPartition', true, [], ['hlod']],
  )
  const owned = Object.values(MODULE_SETTING_FAMILIES).filter((owner) => owner === 'worldPartition')
  assert.deepEqual(owned, [])
})

test('off, world.partition() is refused before its family is fetched', async (t) => {
  const { parts, modules } = partitionWorld(t)
  modules.set('worldPartition', false)
  await assert.rejects(worldPartition(parts), (error: unknown) => {
    const { code, message } = error as { code: string; message: string }
    assert.equal(code, 'MODULE_OFF')
    assert.match(message, /world\.partition\(\)/)
    assert.match(message, /world\.modules\.set\('worldPartition', true\)/)
    return true
  })
  assert.equal(families.partition.arrived, false, 'the family never fetched')
})

test('a partition whose family arrives after the stop is refused; on again, it is made', async (t) => {
  const { parts, feed, modules } = partitionWorld(t)
  const asking = worldPartition(parts)
  modules.set('worldPartition', false)
  await assert.rejects(asking, { code: 'MODULE_OFF' })
  assert.equal(feed.sources, undefined, 'no partition made for the page')
  modules.set('worldPartition', true)
  const partition = await worldPartition(parts)
  assert.equal(feed.sources, partition.sources, 'made once it runs')
})

test("the stop lets the page's sources, ranges and listeners go; the handle kept refuses what streams", async (t) => {
  const { grids, model } = gridModel()
  const { parts, feed, asked, modules } = partitionWorld(t, [model])
  const partition = await worldPartition(parts)
  const source = partition.addSource({ object: node() })
  const [grid] = partition.grids(model)
  grid.loadingRange = 400
  const stopHearing = partition.onCell(() => {})
  assert.ok(feed.tell, 'a listener hears')
  const [revision, frames] = [feed.revision, asked.frames]
  modules.set('worldPartition', false)
  assert.equal(partition.sources.length, 0, 'its sources let go')
  assert.equal(feed.sources!.length, 0, 'the frames stream around the camera alone')
  assert.equal(feed.tell, undefined, 'no listener hears')
  assert.equal(grids[0].range, 192, 'the compiled range back')
  assert.ok(feed.revision > revision, 'every partition wishes again')
  assert.ok(asked.frames > frames, 'a frame asked')
  assert.equal(partition.removeSource(source), false, 'none held')
  stopHearing() // a remover kept from before the stop is harmless
  const streams = [
    () => partition.addSource({ object: node() }),
    () => partition.grids(model),
    () => partition.onCell(() => {}),
    () => partition.isStreamingComplete(),
    () => {
      grid.loadingRange = 300
    },
  ]
  for (const call of streams) assert.throws(call, { code: 'MODULE_OFF' })
  assert.equal(grids[0].range, 192, 'a write refused moves nothing')
  modules.set('worldPartition', true)
  assert.notEqual(feed.running, false, 'its own word runs again: a call asks no manager')
  assert.equal(await worldPartition(parts), partition, 'the same handle')
  assert.equal(partition.sources.length, 0, 'nothing comes back by itself')
  assert.equal(grid.loadingRange, 192)
  partition.addSource({ object: node() })
  assert.equal(feed.sources!.length, 1, 'the page asks again')
})

test("a world whose page never asked its partition: the stop has nothing of the page's to let go", (t) => {
  const { feed, modules } = partitionWorld(t)
  modules.set('worldPartition', false)
  assert.deepEqual([feed.sources, feed.tell], [undefined, undefined])
  modules.set('worldPartition', true)
  assert.equal(feed.sources, undefined, 'its start takes nothing')
})

test('a source removed, or let go at the stop, keeps its writes and moves nothing', async (t) => {
  const { parts, feed, asked, modules } = partitionWorld(t)
  const partition = await worldPartition(parts)
  const removed = partition.addSource({ object: node() })
  const kept = partition.addSource({ object: node() })
  partition.removeSource(removed)
  const still = () => [feed.revision, asked.frames]
  let before = still()
  removed.priority = 10
  removed.targetGrids = ['MainPartition']
  removed.shapes = [{ useGridRange: false, radius: 50 }]
  assert.deepEqual(still(), before, 'a removed source moves nothing')
  assert.equal(removed.priority, 10, 'its write kept')
  modules.set('worldPartition', false)
  before = still()
  kept.enabled = false
  kept.targetGrids = ['MainPartition']
  kept.shapes = [{ useGridRange: false, radius: 50 }]
  assert.deepEqual(still(), before, 'one let go at the stop neither')
  assert.equal(kept.enabled, false, 'its write kept')
})

test('a range the page moved is given back at the stop though its model left the scene', async (t) => {
  const { grids, model } = gridModel()
  const { parts, modules, models } = partitionWorld(t, [model])
  const partition = await worldPartition(parts)
  partition.grids(model)[0].loadingRange = 400
  models.clear() // the model removed from the scene, to be added again later
  modules.set('worldPartition', false)
  assert.equal(grids[0].range, 192, 'its compiled range back: added again, it streams by it')
})

test('a world disposed refuses its partition, its module on: nothing bound to a world gone', async (t) => {
  const { parts, dispose } = partitionWorld(t)
  const partition = await worldPartition(parts)
  dispose()
  const gone = { code: 'MODULE_OFF', message: /worldPartition module of a world disposed/ }
  await assert.rejects(worldPartition(parts), gone)
  assert.throws(() => partition.addSource({ object: node() }), gone)
  assert.throws(() => partition.isStreamingComplete(), gone)
})

test('a world disposed while the partition family arrives: refused as it arrives', async (t) => {
  const { parts, dispose } = partitionWorld(t)
  let arrive = () => {}
  const code = families.partition.load()
  const late = () => new Promise((wake) => (arrive = () => wake(code)))
  t.mock.method(families.partition, 'load', late as never)
  const asked = worldPartition(parts)
  dispose()
  arrive()
  await assert.rejects(asked, { code: 'MODULE_OFF', message: /of a world disposed/ })
})
