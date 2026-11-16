// The world partition module's part `hlod`, a switch over the `hlodEnabled` setting: off — or the
// module off —, the world's feed says so (`PartitionFeed.hlod`), an image is asked, and the
// session's streaming settings read the HLOD actors off whatever the setting says
// (`partitionStreaming`): a partition's frame holds no file for an HLOD cell, every cell file
// streaming on its main grid alone, from its first frame; on again, the setting decides — off, it
// still turns them off. A world that says nothing leaves its feed untouched.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PartitionFeed } from '../../geometry/partition/sourceFeed.ts'
import { cellUrl, io, noBudget, settled, sizedWhole, world } from '../../geometry/partition/cells.fixture.ts'
import { partitionStreaming } from './world/engine.ts'
import { partitionWorld } from './worldPartitionModule.fixture.ts'

test('the part hlod off holds the HLOD actors off whatever hlodEnabled says; on, the setting decides', (t) => {
  const { feed, asked, modules } = partitionWorld(t)
  assert.equal(feed.hlod, undefined, 'a world that says nothing: its feed untouched')
  assert.equal(asked.frames, 0, 'and no image asked')
  assert.equal(partitionStreaming({}, feed).hlod, true)
  modules.set('worldPartition', { hlod: false })
  assert.equal(feed.hlod, false)
  assert.equal(asked.frames, 1, 'an image asked: its frame lets the HLOD cells go')
  assert.equal(partitionStreaming({}, feed).hlod, false)
  assert.equal(partitionStreaming({ hlodEnabled: true }, feed).hlod, false, 'whatever it says')
  modules.set('worldPartition', true)
  assert.deepEqual([feed.hlod, asked.frames], [true, 2], 'on again: an image asked')
  assert.equal(partitionStreaming({}, feed).hlod, true, 'the setting decides')
  assert.equal(partitionStreaming({ hlodEnabled: false }, feed).hlod, false, 'off, it still does')
  modules.set('worldPartition', { hlod: true })
  assert.equal(asked.frames, 2, 'a word that changes nothing asks nothing')
  modules.set('worldPartition', false)
  assert.equal(feed.hlod, false, 'the module off, its part with it')
  modules.set('worldPartition', true)
  assert.equal(feed.hlod, true)
})

test('the settings are read into the object a frame reuses, the part folded in at each read', () => {
  const into = partitionStreaming({}, undefined)
  const feed: PartitionFeed = { revision: 0, hlod: false }
  assert.equal(partitionStreaming({ hlodEnabled: true }, feed, into), into, 'no object made')
  assert.equal(into.hlod, false)
  feed.hlod = true
  assert.equal(partitionStreaming({ hlodEnabled: true }, feed, into).hlod, true)
  assert.equal(partitionStreaming({}, undefined).hlod, true, 'no world opened the session: as is')
})

test('the part off, a partition holds no file for an HLOD cell from its first frame; on, it holds them', async () => {
  // The main grid reaches 1 000, the HLOD 0 grid 3 500: from x = 2 000 both cells, 1 997 and 3 000
  // away, lie in the HLOD 0 grid's range and in no main range.
  const { cells, bytes } = await sizedWhole(world(0, null, [], [1000, 3500, 7000]))
  const { port, held } = io(bytes)
  ;['near.json', 'far.json'].forEach((name) => held.add(cellUrl(name)))
  const at = [2000, 0, 0],
    ahead = [0, 0, -1]
  const feed: PartitionFeed = { revision: 0, hlod: false }
  const streams = async () => {
    port.streaming = partitionStreaming({}, feed)
    await settled(cells, at, port, noBudget, ahead)
    cells.frame(at, port, noBudget, ahead)
    cells.frame(at, port, noBudget, ahead)
    return cells.stats().held
  }
  assert.equal(await streams(), 0, 'off: the files stream on the main grid alone, out of reach')
  feed.hlod = true
  assert.equal(await streams(), 2, 'on: both placed for their HLOD 0 cells')
  feed.hlod = false
  assert.equal(await streams(), 0, 'off again: let go')
})
