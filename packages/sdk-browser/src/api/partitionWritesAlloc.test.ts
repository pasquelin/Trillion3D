// A page that writes its source's settings and a grid's range at every frame, each the value it
// holds, creates nothing (`partitionCode.ts`): no member made again, no frame asked — measured as
// the optimiser compiles it, escape analysis off, on a process of its own
// (`scaleControlAlloc.fixture.ts`, imported first).
import { grown, SAMPLES } from '../frame/scale/scaleControlAlloc.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PartitionGrid } from '../../../sdk-core/src/scene/core/tablePartition.ts'
import { loadedModel } from '../session/world/models/models.fixture.ts'
import { node, worldOf } from './partitionCode.fixture.ts'

test('a write of the value a member holds, at every frame, creates nothing and moves nothing', () => {
  const grid: PartitionGrid = {
    ...{ cell: 64, range: 192, priority: 0, level: 0 },
    ...{ blocks: false, files: true, main: true, flat: true },
  }
  const model = loadedModel([], { partitions: [{ grids: [grid] }] }).loaded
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
