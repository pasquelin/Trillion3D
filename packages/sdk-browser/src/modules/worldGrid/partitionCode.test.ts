// A world's partition (`partitionCode.ts`): a source added is checked by the rules its handle's
// members are written by — the same refusal —, fills the world's feed, moves its revision and asks
// a frame; a grid's loading range is read and written at run time, refused as the compile's is,
// given back to the compiled one by `null`, and written by name through the same member; a listener
// fills the feed's teller while it hears, each event naming its model, and hears first what was told
// before it; the streaming's completion is the session's word while it lives, a source that
// streams nothing waiting for nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PartitionGrid } from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import { loadedModel } from '../../session/world/models/models.fixture.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import type { StreamingCellEvent } from '../../geometry/partition/cellEvents.ts'
import { fields } from '../../api/fieldsCode.ts'
import { node, refusalOf, worldOf } from './partitionCode.fixture.ts'

test('a source added fills the feed, moves its revision and asks a frame; one removed too', () => {
  const { partition, feed, counted } = worldOf()
  const avatar = node()
  avatar.name = 'avatar'
  const source = partition.addSource({ object: avatar })
  assert.deepEqual(
    [source.name, source.enabled, source.priority, source.targetState, source.targetBehavior],
    ['avatar', true, 128, 'activated', 'include'],
    "the reference's defaults, named after its node",
  )
  assert.deepEqual([source.targetGrids, source.shapes], [[], []])
  assert.equal(feed.sources, partition.sources)
  assert.deepEqual(partition.sources, [source])
  assert.deepEqual([feed.revision, counted.asked], [1, 1])
  source.priority = 10
  assert.deepEqual([source.priority, feed.revision, counted.asked], [10, 2, 2])
  source.priority = null
  assert.equal(source.priority, 128, 'null gives it back its default')
  source.shapes = [{ useGridRange: false, radius: 50 }]
  assert.deepEqual(source.shapes[0], {
    ...{ useGridRange: false, rangeScale: 1, radius: 50, sector: false, sectorAngle: 360 },
    ...{ location: [0, 0, 0], axis: [0, 0, -1] },
  })
  assert.equal(partition.removeSource(source), true)
  assert.equal(partition.removeSource(source), false, 'once')
  assert.deepEqual(partition.sources, [])
  assert.equal(feed.revision, 5)
})

test("a source's options and its members are refused by one rule, in the same words", () => {
  const { partition, feed } = worldOf()
  const source = partition.addSource({ object: node() })
  const before = feed.revision
  const cases: [string, unknown][] = [
    ['priority', 256],
    ['priority', 1.5],
    ['enabled', 'yes'],
    ['targetState', 'drawn'],
    ['targetBehavior', 'only'],
    ['targetGrids', [-1]],
    ['targetGrids', 2],
    ['targetGrids', ['']],
    ['shapes', [{ radius: -1 }]],
    ['shapes', [{ sectorAngle: 400 }]],
    ['shapes', [{ location: [0, 0] }]],
    ['shapes', [{ size: 3 }]],
    ['shapes', [7]],
  ]
  for (const [field, value] of cases) {
    const asOption = refusalOf(() =>
      partition.addSource({ object: node(), [field]: value } as never),
    )
    const asMember = refusalOf(
      () => ((source as unknown as Record<string, unknown>)[field] = value),
    )
    assert.equal(asMember, asOption, `${field} ${JSON.stringify(value)}`)
  }
  assert.equal(feed.revision, before, 'nothing refused was written')
  assert.equal(partition.sources.length, 1)
  assert.match(
    refusalOf(() => partition.addSource({ object: {} } as never)),
    /^object:/,
  )
  assert.match(
    refusalOf(() => partition.addSource({ object: node(), prio: 1 } as never)),
    /no option prio/,
  )
})

test("a grid's loading range: read and written at run time, refused as the compile's, null gives the compiled one back", () => {
  const grids: PartitionGrid[] = [
    {
      cell: 64,
      range: 192,
      priority: 0,
      level: 0,
      blocks: false,
      files: true,
      main: true,
      flat: true,
      name: 'MainPartition',
    },
    {
      cell: 128,
      range: 384,
      priority: 0,
      level: 1,
      blocks: false,
      files: false,
      main: false,
      flat: true,
    },
  ]
  const model = loadedModel([], { partitions: [{ grids }] }).loaded
  const { partition, feed, counted } = worldOf([model])
  const [main, upper] = partition.grids(model)
  assert.deepEqual(
    [main.rank, main.main, main.level, main.cellSize, main.priority, main.loadingRange],
    [0, true, 0, 64, 0, 192],
  )
  assert.equal(upper.level, 1)
  assert.deepEqual([main.name, upper.name], ['MainPartition', null], 'a root of no names: none')
  assert.equal(partition.grids(model)[0], main, 'one handle a grid')
  // The range it holds written again: nothing moves.
  const [revision, asked] = [feed.revision, counted.asked]
  main.loadingRange = 192
  main.loadingRange = null
  assert.deepEqual([feed.revision, counted.asked], [revision, asked], 'the same range')
  main.loadingRange = 400
  assert.deepEqual(
    [grids[0].range, feed.revision, counted.asked],
    [400, 1, 1],
    'what the frames read',
  )
  for (const range of [0, -5, Number.NaN, Infinity, '300'])
    assert.equal(
      refusalOf(() => (main.loadingRange = range as number)),
      `loadingRange: must be a number of metres above 0, got ${range}`,
    )
  assert.equal(main.loadingRange, 400)
  main.loadingRange = null
  assert.equal(main.loadingRange, 192, 'the compiled one')
  // By name, through the same member: the same refusal, the same write.
  upper.loadingRange = 500
  assert.equal(fields.partitionGrid.get(upper, 'loadingRange'), 500)
  fields.partitionGrid.set(upper, 'loadingRange', 600)
  assert.equal(grids[1].range, 600)
  assert.equal(
    refusalOf(() => fields.partitionGrid.set(upper, 'loadingRange', -1)),
    refusalOf(() => (upper.loadingRange = -1)),
  )
  fields.partitionGrid.set(upper, 'loadingRange', null)
  assert.equal(upper.loadingRange, 384)
  assert.match(
    refusalOf(() => fields.partitionGrid.set(upper, 'cellSize' as never, 1 as never)),
    /no field cellSize/,
  )
  assert.match(
    refusalOf(() => fields.partitionGrid.get({} as never, 'loadingRange')),
    /^partitionGrid:/,
  )
  assert.deepEqual(
    partition.grids(loadedModel([]).loaded),
    [],
    'a model with no partition has none',
  )
  assert.match(
    refusalOf(() => partition.grids({} as never)),
    /^grids:/,
  )
})

test('a listener fills the teller while it hears, each event naming its model; none after', () => {
  const placement = { grids: [] }
  const model = loadedModel([], { partitions: [placement] }).loaded
  const { partition, feed, counted } = worldOf([model])
  const heard: StreamingCellEvent<LoadedModel>[] = []
  assert.equal(feed.tell, undefined)
  const stop = partition.onCell((event) => heard.push(event))
  assert.equal(counted.asked, 1, 'a frame tells it what is placed')
  const event = {
    ...{ state: 'loaded' as const, kind: 'cell' as const, cell: 3, grid: 0, level: 0 },
    ...{ coordinates: [0, 1, 2], bounds: [0, 0, 0, 1, 1, 1] },
  }
  feed.tell!(event, placement)
  feed.tell!(event, {})
  assert.deepEqual(heard, [{ ...event, model }], 'a placement of no model names none')
  stop()
  assert.equal(feed.tell, undefined, 'no listener: nothing is compared')
})

test('a listener added hears first, alone, the cells told before it', () => {
  const placement = { grids: [] }
  const model = loadedModel([], { partitions: [placement] }).loaded
  const { partition, feed } = worldOf([model])
  const event = {
    ...{ state: 'loaded' as const, kind: 'cell' as const, cell: 3, grid: 0, level: 0 },
    ...{ coordinates: [0, 1, 2], bounds: [0, 0, 0, 1, 1, 1] },
  }
  // The session says again what it told: the cell loaded, then shown.
  feed.replay = (tell) => {
    tell(event, placement)
    tell({ ...event, state: 'shown' }, placement)
  }
  const first: string[] = [],
    second: string[] = []
  partition.onCell(({ state, model: of }) => first.push(`${state} ${of === model}`))
  assert.deepEqual(first, ['loaded true', 'shown true'])
  partition.onCell(({ state }) => second.push(state))
  assert.deepEqual(second, ['loaded', 'shown'], 'the second hears them too')
  assert.equal(first.length, 2, 'the first not again')
})

test('the streaming is complete as the session says, a source that streams nothing waiting for nothing', () => {
  const model = loadedModel([], { partitions: [{ grids: [] }] }).loaded
  const { partition, feed, runtime } = worldOf([model])
  const source = partition.addSource({ object: node() })
  assert.equal(partition.isStreamingComplete(), false, 'no session: its cells wait for one')
  runtime.explorer = {}
  const asked: unknown[] = []
  feed.complete = (records) => (asked.push(records), false)
  assert.equal(partition.isStreamingComplete(), false)
  assert.equal(partition.isStreamingComplete([source]), false)
  assert.deepEqual(asked, [undefined, [source]])
  // The session gone, its word none: its cells wait for one.
  const gone = worldOf([model])
  gone.runtime.explorer = {}
  gone.feed.complete = () => undefined
  assert.equal(gone.partition.isStreamingComplete(), false)
  source.enabled = false
  assert.equal(partition.isStreamingComplete([source]), true, 'disabled, it waits for nothing')
  partition.removeSource(source)
  source.enabled = true
  assert.equal(partition.isStreamingComplete([source]), true, "not this world's either")
  assert.equal(
    worldOf().partition.isStreamingComplete(),
    true,
    'nothing partitioned, nothing waits',
  )
})
