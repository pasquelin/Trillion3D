// What a page's source writes (`partitionCode.ts`): a write that changes nothing moves nothing — no
// revision, no frame asked, no member made again —, and a source's settings by name are written
// through its members, by their rules, refused by name. A grid's range written is held while its
// model stands: one destroyed holds none of the page's writes.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PartitionGrid } from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import { fields } from '../../api/fieldsCode.ts'
import { loadedModel } from '../../session/world/models/models.fixture.ts'
import { node, refusalOf, worldOf } from './partitionCode.fixture.ts'
import { releasePartition } from './partitionCode.ts'

test('a write that changes nothing moves nothing: no revision, no frame asked', () => {
  const { partition, feed, counted } = worldOf()
  const source = partition.addSource({ object: node(), shapes: [{ radius: 10 }] })
  const [revision, asked] = [feed.revision, counted.asked]
  source.enabled = true
  source.priority = 128
  source.priority = null
  source.targetState = 'activated'
  source.targetBehavior = 'include'
  source.targetGrids = []
  source.targetGrids = null
  source.shapes = [{ radius: 10 }]
  source.shapes = [{ radius: 10, useGridRange: true, location: [0, 0, 0] }]
  assert.deepEqual([feed.revision, counted.asked], [revision, asked])
  source.shapes = [{ radius: 11 }]
  source.targetGrids = ['far']
  source.targetGrids = ['far']
  assert.deepEqual([feed.revision, counted.asked], [revision + 2, asked + 2], 'each change once')
})

test("a source's name: its node's unless one is given, given back by null", () => {
  const { partition } = worldOf()
  const avatar = node()
  avatar.name = 'avatar'
  const source = partition.addSource({ object: avatar, name: 'player' })
  assert.equal(source.name, 'player')
  source.name = null
  assert.equal(source.name, 'avatar')
})

test("a source's settings by name: through its members, by their rules, refused by name", () => {
  const { partition, feed } = worldOf()
  const source = partition.addSource({ object: node() })
  assert.equal(fields.partitionSource.get(source, 'priority'), 128)
  fields.partitionSource.set(source, 'targetState', 'loaded')
  assert.equal(source.targetState, 'loaded')
  const revision = feed.revision
  fields.partitionSource.set(source, 'priority', null)
  assert.equal(feed.revision, revision, 'its default again: nothing moved')
  assert.equal(
    refusalOf(() => fields.partitionSource.set(source, 'priority', 300)),
    refusalOf(() => (source.priority = 300)),
    "the member's refusal",
  )
  assert.match(
    refusalOf(() => fields.partitionSource.get({} as never, 'priority')),
    /^partitionSource:/,
  )
  assert.match(
    refusalOf(() => fields.partitionSource.get(source, 'shapes' as never)),
    /shapes/,
  )
})

test("a grid's range written is let go with its model destroyed: the module's stop gives back the standing models' alone", () => {
  /** A model of one grid of a compiled range of 192 metres, its cells hidden as a destroy asks. */
  const modelOf = () => {
    const grid: PartitionGrid = {
      ...{ cell: 64, range: 192, priority: 0, level: 0 },
      ...{ blocks: false, files: true, main: true, flat: true },
    }
    const partitions = [{ grids: [grid], show: () => {} }]
    return { grid, model: loadedModel([], { partitions }).loaded }
  }
  const kept = modelOf(),
    gone = modelOf()
  const { partition, feed } = worldOf([kept.model, gone.model])
  partition.grids(kept.model)[0].loadingRange = 400
  partition.grids(gone.model)[0].loadingRange = 400
  gone.model.destroy()
  releasePartition(feed)
  assert.equal(kept.grid.range, 192, "a standing model's grid: its compiled range given back")
  assert.equal(gone.grid.range, 400, "a destroyed model's: held no more, nothing given back")
})
