// A page that writes its source's settings and a grid's range at every frame, each the value it
// holds, creates nothing (`partitionCode.ts`): no member made again, no frame asked — measured as
// the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadedModel } from '../../session/world/models/models.fixture.ts'
import { mainGrid, node, worldOf } from './partitionCode.fixture.ts'

test('a write of the value a member holds, at every frame, creates nothing and moves nothing', () => {
  const model = loadedModel([], { partitions: [{ grids: [mainGrid()] }] }).loaded
  const { partition, feed, counted } = worldOf([model])
  const source = partition.addSource({ object: node(), priority: 64 })
  const [range] = partition.grids(model)
  const [revision, asked] = [feed.revision, counted.asked]
  const write = (i: number) => {
    source.enabled = true
    source.priority = 64
    source.targetState = 'activated'
    source.targetBehavior = i < 0 ? 'exclude' : 'include'
    range.loadingRange = 192
  }
  const bytes = grown(write, [write]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes a frame`)
  assert.deepEqual([feed.revision, counted.asked], [revision, asked], 'nothing moved')
})
