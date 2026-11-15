// A partition streamed by the world's sources (`sourceSet.ts`, `cells.ts`): a page's source places
// the cells around its node beside the camera's, the camera off leaves its own, rows grow for each
// source's eye, a grid's loading range written at run time is wished again under a still camera,
// each cell's state change is told while a listener hears, a cell its sources only load is placed
// and drawn by none, and the streaming says when it is complete for every source or for a page's
// own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import { cellUrl, io, noBudget, opened, settled, sizedWhole, world } from './cells.fixture.ts'
import type { PartitionFeed, SourceRecord } from './sourceFeed.ts'
import { createStreamingSource } from './source.ts'
import { createSlowStreaming } from './slowStreaming.ts'

/** A page's source at `(x, 0, 0)`, streaming every grid by their ranges. */
function sourceAt(x: number): SourceRecord {
  const object = new Object3D()
  object.position.set(x, 0, 0)
  return {
    ...{ object, enabled: true, priority: 128, targetState: 'activated' },
    ...{ targetGrids: [], targetBehavior: 'include', shapes: [] },
  }
}
const ORIGIN = [0, 0, 0]
/** The source nodes the placed cells draw: the near cell's two, the far cell's one. */
const drawn = (cells: ReturnType<typeof world>['cells']) => [1, 3, 5000].map(cells.draws.drawn)

test("a page's source places the cells around its node beside the camera's, alone once the camera is none", async () => {
  const { cells, bytes } = await sizedWhole(world())
  const { port, held } = io(bytes)
  ;['near.json', 'far.json'].forEach((name) => held.add(cellUrl(name)))
  const feed: PartitionFeed = { revision: 0 }
  port.partition = feed
  await settled(cells, ORIGIN, port, noBudget)
  assert.deepEqual(drawn(cells), [true, true, false], "the camera's near cell")
  // A source 5 km off, by the far cell: both.
  feed.sources = [sourceAt(5000)]
  feed.revision++
  await settled(cells, ORIGIN, port, noBudget)
  assert.deepEqual(drawn(cells), [true, true, true])
  // The camera a source no more: the source's alone.
  port.streaming = resolveWorldStreaming({ worldStreamingCameraSource: false })
  await settled(cells, ORIGIN, port, noBudget)
  assert.deepEqual(drawn(cells), [false, false, true])
  // The source removed: nothing streams.
  feed.sources = []
  feed.revision++
  await settled(cells, ORIGIN, port, noBudget)
  assert.deepEqual(drawn(cells), [false, false, false])
})

test('a still camera wishes again once a source moved past a quantum, or a grid range was written', async () => {
  const { cells, bytes } = await sizedWhole(world())
  const { port, held } = io(bytes)
  ;['near.json', 'far.json'].forEach((name) => held.add(cellUrl(name)))
  const source = sourceAt(-5000)
  const feed: PartitionFeed = { revision: 0, sources: [source] }
  port.partition = feed
  // The camera 20 m short of the near cell, which spans 0 to 10 m.
  const eye = [-20, 0, 0]
  /** Frames until the plan rests, then still ones: the update keeps its key, and is skipped. */
  const rest = async () => {
    await settled(cells, eye, port, noBudget)
    for (let frame = 0; frame < 3; frame++) cells.frame(eye, port, noBudget)
  }
  await rest()
  assert.deepEqual(drawn(cells), [true, true, false])
  // The source walks to 20 m short of the far cell; the camera stands: the plan follows the source.
  source.object.position.set(4980, 0, 0)
  await rest()
  assert.deepEqual(drawn(cells), [true, true, true], 'the source moved past its square')
  // Every grid's range shortened to 10 m at run time, the world's feed moved: neither the camera
  // nor the source, each 20 m off, reaches a cell.
  for (const grid of cells.grids) grid.range = 10
  feed.revision++
  await rest()
  assert.deepEqual(drawn(cells), [false, false, false], '10 m reaches none of them')
  for (const grid of cells.grids) grid.range = 30
  feed.revision++
  await rest()
  assert.deepEqual(drawn(cells), [true, true, true], '30 m reaches both')
})

test("rows grow for each source's eye, not the camera's alone", async () => {
  // Grids of 100 m: the rows a view's cube asks hold the near cell's two nodes; the far cell's
  // one, which a source places beside them, asks a second cube.
  const { cells, bytes } = world(null, null, [], [100, 100, 100])
  const { port, held, outgrown, rebind } = io(bytes)
  const grown: [PlacementRows, PlacementRows][] = []
  port.grow = {
    growsInPlace: () => true,
    growPlacements: (from, to) => (grown.push([from, to]), rebind(from, to)),
  }
  ;['near.json', 'far.json'].forEach((name) => held.add(cellUrl(name)))
  await opened(cells, bytes)
  assert.deepEqual([cells.stats().held, cells.stats().rows], [1, 2])
  port.partition = { revision: 1, sources: [sourceAt(5000)] }
  await settled(cells, ORIGIN, port, noBudget)
  assert.deepEqual([cells.stats().held, cells.stats().waiting, outgrown.count], [2, 0, 0])
  assert.ok(cells.stats().rows >= 3, 'two cubes of two rows: every node, three')
  assert.ok(grown.length > 0, 'grown in place')
})

test('each cell loaded, shown, hidden and let go is told while a listener hears, none after', async () => {
  const { cells, bytes } = await sizedWhole(world())
  const { port, held } = io(bytes)
  ;['near.json', 'far.json'].forEach((name) => held.add(cellUrl(name)))
  const told: string[] = []
  const tell: NonNullable<PartitionFeed['tell']> = (event, placement) => {
    assert.equal(placement, cells, 'the placement whose cell it is')
    told.push(`${event.state} ${event.kind} ${event.cell} grid ${event.grid}`)
    assert.deepEqual(event.coordinates, [0, 0, 0])
    assert.equal(event.level, 0)
    assert.equal(event.bounds.length, 6)
  }
  const feed: PartitionFeed = { revision: 0, tell }
  port.partition = feed
  await settled(cells, ORIGIN, port, noBudget)
  assert.deepEqual(told, ['loaded cell 0 grid 0', 'shown cell 0 grid 0'])
  told.length = 0
  // The camera walks to the far cell: the near one leaves, the far one comes.
  await settled(cells, [5000, 0, 0], port, noBudget)
  assert.deepEqual(told.toSorted(), [
    'hidden cell 0 grid 0',
    'loaded cell 1 grid 0',
    'shown cell 1 grid 0',
    'unloaded cell 0 grid 0',
  ])
  // Hidden while it stays placed: the placement hidden.
  told.length = 0
  cells.show(false)
  cells.frame([5000, 0, 0], port, noBudget)
  assert.deepEqual(told, ['hidden cell 1 grid 0'])
  cells.show(true)
  // No listener: nothing compared, nothing told; one coming hears what is placed now.
  told.length = 0
  feed.tell = undefined
  await settled(cells, ORIGIN, port, noBudget)
  assert.deepEqual(told, [])
  feed.tell = tell
  cells.frame(ORIGIN, port, noBudget)
  assert.deepEqual(told, ['loaded cell 0 grid 0', 'shown cell 0 grid 0'])
  // The placement closed: each of its cells hidden then let go.
  told.length = 0
  cells.close(port)
  assert.deepEqual(told, ['hidden cell 0 grid 0', 'unloaded cell 0 grid 0'])
})

test("the streaming is complete once every source's cells are in place, a page's own alone if asked", async () => {
  const { cells, bytes } = await sizedWhole(world())
  const { port, held } = io(bytes)
  held.add(cellUrl('near.json'))
  const source = sourceAt(5000)
  const feed: PartitionFeed = { revision: 0, sources: [source] }
  port.partition = feed
  const refused = () => false
  assert.equal(cells.streamed(feed.revision, undefined, refused), false, 'no frame yet')
  await settled(cells, ORIGIN, port, noBudget)
  // The far cell's file is not read: the source's cells wait, the camera's are in place.
  assert.equal(cells.streamed(feed.revision, undefined, refused), false)
  assert.equal(cells.streamed(feed.revision, [source], refused), false)
  const camera = { ...sourceAt(0) }
  assert.equal(
    cells.streamed(feed.revision, [camera], refused),
    true,
    'a source not read waits for nothing',
  )
  // A refusal the query hears of reaches a file of no layer alone: one of a layer waits on its
  // HLOD 0 cell, which its frame found not lost.
  assert.equal(
    cells.streamed(feed.revision, [source], () => true),
    false,
  )
  held.add(cellUrl('far.json'))
  await settled(cells, ORIGIN, port, noBudget)
  assert.equal(cells.streamed(feed.revision, undefined, refused), true)
  assert.equal(cells.streamed(feed.revision, [source], refused), true)
  // A source written since the last frame waits for one.
  feed.revision++
  assert.equal(cells.streamed(feed.revision, [source], refused), false)
  cells.frame(ORIGIN, port, noBudget)
  assert.equal(cells.streamed(feed.revision, [source], refused), true)
  // Moved off since the frame, onto cells not read: not what the frame streamed for.
  source.object.position.set(-5000, 0, 0)
  assert.equal(cells.streamed(feed.revision, [source], refused), false, 'moved since')
  assert.equal(cells.streamed(feed.revision, undefined, refused), false, 'every source')
  source.object.position.set(5000, 0, 0)
  // The camera, asked with every source, moved since the frame: the same.
  const view = (x: number) => ({ eye: [x, 0, 0], axis: [0, 0, -1] })
  cells.frame(ORIGIN, port, noBudget, [0, 0, -1])
  assert.equal(cells.streamed(feed.revision, undefined, refused, view(0)), true)
  assert.equal(cells.streamed(feed.revision, undefined, refused, view(-5000)), false)
})

test('a cell its sources only load is placed and draws nothing; one a source activates draws', async () => {
  const { cells, links, bytes } = await sizedWhole(world())
  const { port, held } = io(bytes)
  ;['near.json', 'far.json'].forEach((name) => held.add(cellUrl(name)))
  // The near cell's two rows, then the far cell's one.
  const live = () => [...links[0].placements!.live.subarray(0, 3)].toSorted()
  const source = { ...sourceAt(5000), targetState: 'loaded' as const }
  const feed: PartitionFeed = { revision: 0, sources: [source] }
  port.partition = feed
  const told: string[] = []
  feed.tell = ({ state, cell }) => told.push(`${state} ${cell}`)
  await settled(cells, ORIGIN, port, noBudget)
  assert.equal(cells.stats().held, 2, 'both placed')
  assert.deepEqual(live(), [0, 1, 1], "the camera's two drawn, the far one loaded alone")
  assert.deepEqual(told.toSorted(), ['loaded 0', 'loaded 1', 'shown 0'], 'the far one never shown')
  assert.equal(
    cells.streamed(feed.revision, [source], () => false),
    true,
    'loaded: as it asks',
  )
  // The source asks them activated: the far cell draws.
  feed.sources = [{ ...source, targetState: 'activated' }]
  feed.revision++
  await settled(cells, ORIGIN, port, noBudget)
  assert.deepEqual(live(), [1, 1, 1])
  // The camera only loads, the source activates: the reverse of the first.
  port.streaming = resolveWorldStreaming({ worldStreamingTargetState: 'loaded' })
  await settled(cells, ORIGIN, port, noBudget)
  assert.deepEqual(live(), [0, 0, 1], "the source's one drawn, the camera's loaded alone")
  assert.equal(cells.stats().held, 2)
  // No source activates: the camera's cells loaded, none drawn, the streaming complete as asked.
  feed.sources = []
  feed.revision++
  await settled(cells, ORIGIN, port, noBudget)
  assert.deepEqual(live(), [0, 0, 0])
  assert.equal(
    cells.streamed(feed.revision, undefined, () => false),
    true,
  )
})

test('a cell its sources only load holds no image back: the cells a source activates block alone', async () => {
  // The eye on the far cell, whose grid blocks; one cell loads at once at most, unless a load blocks.
  const { cells, bytes } = await sizedWhole(world(0, null, [], [6000, 6000, 12000], [0]))
  const { port, asked } = io(bytes)
  port.world = {
    ...{ activated() {}, hlodEnabled() {}, solo: () => false },
    ...{ blockingLoad() {}, fileShown: () => false, fileHeld: () => false },
  } as never
  // The camera only loads; a source activates, far from every cell.
  port.streaming = resolveWorldStreaming({
    worldStreamingMaxLoadingCells: 1,
    worldStreamingTargetState: 'loaded',
  })
  port.partition = { revision: 0, sources: [sourceAt(-1e6)] }
  await settled(cells, [5000, 0, 0], port, noBudget)
  const files = [...new Set(asked.map((url) => url.split('/').at(-1)))]
  assert.deepEqual(files, ['far.json'], 'no load blocks: the cap holds')
  assert.equal(cells.blocking, false)
})

test('only the camera blocks on slow streaming: none blocks once it is no source', () => {
  const grids = [...[{ cell: 128, range: 400, priority: 0, level: 0, blocks: true }]].map(
    (grid) => ({ ...grid, files: true, main: true, flat: true }),
  )
  const weigh = (options: Parameters<typeof resolveWorldStreaming>[0]) => {
    const streaming = resolveWorldStreaming(options)
    const camera = createStreamingSource(streaming, { scheme: 'hashSet', hlod: { grids } })
    const slow = createSlowStreaming(streaming, 'hashSet', grids, camera, {
      shown: () => false,
      mainOf: () => 0,
    })
    // 50 m from the eye on a grid of 400 m: a ratio of 0.125, under 0.25.
    return [...slow.weigh(ORIGIN, new Map([[3, [50, 0, 0, 60, 10, 10]]]), false)]
  }
  assert.deepEqual(weigh({}), [3])
  assert.deepEqual(weigh({ worldStreamingCameraSource: false }), [])
})
