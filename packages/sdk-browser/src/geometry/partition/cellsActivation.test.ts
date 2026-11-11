// What a partition's cells draw while some sources only load them (`framePlanning.ts`): a cell only
// loaded keeps its HLOD 0 actor drawn while a source activates that HLOD 0 cell — the same rows —,
// with or without a world DAG; a row that rests is written once, never again while nothing moves;
// and whether the streaming is complete is asked of the frame's own key (`streamingUpdate.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { between, cellUrl, io, noBudget, settled, sizedWhole, world } from './cells.fixture.ts'
import { rowCell } from './rowCells.ts'
import type { PartitionFeed, SourceRecord } from './sourceFeed.ts'

/** A page's source at `(x, 0, 0)` asking the cells `targetState`, streaming every grid. */
function sourceAt(x: number, targetState: SourceRecord['targetState']): SourceRecord {
  const object = new Object3D()
  object.position.set(x, 0, 0)
  return {
    ...{ object, enabled: true, priority: 128, targetState },
    ...{ targetGrids: [], targetBehavior: 'include', shapes: [] },
  }
}
const ORIGIN = [0, 0, 0],
  AHEAD = [0, 0, -1]
const refused = () => false

/** Frames of `cells` till its plan rests: a cell placed after a frame's plan is drawn as the next
 *  plan says. */
async function rested(
  cells: ReturnType<typeof world>['cells'],
  port: ReturnType<typeof io>['port'],
) {
  await settled(cells, ORIGIN, port, noBudget)
  for (let frame = 0; frame < 3; frame++) cells.frame(ORIGIN, port, noBudget)
}

/** A world DAG's cells as a frame tells them, which draws nothing: the cut decides what draws. */
const cutStandIn = () =>
  ({
    ...{ activated() {}, hlodEnabled() {}, solo: () => false },
    ...{ blockingLoad() {}, fileShown: () => false },
  }) as never

/** Whether the far cell's row (cell 1) draws, and whether it draws as its HLOD 0 actor. */
const farRow = ({ links }: ReturnType<typeof world>) => {
  const rows = links[0].placements!
  for (let row = 0; row < rows.capacity; row++)
    if (rowCell(rows, row)?.cell === 1) return [rows.live[row], rowCell(rows, row)!.proxy]
  return undefined
}

test('a cell a source only loads keeps its HLOD 0 actor drawn while a source activates that HLOD 0 cell, with or without a world DAG', async () => {
  for (const cut of [false, true]) {
    // The main grid within 2.8 km, HLOD 0 within 6 km: the camera at the origin activates the far
    // cell's HLOD 0 cell, 5 km off, not its main cell.
    const partition = await sizedWhole(world(0, null, [], [2800, 6000, 12000]))
    const { cells, bytes } = partition
    const { port, held } = io(bytes)
    if (cut) port.world = cutStandIn()
    ;['near.json', 'far.json'].forEach((name) => held.add(cellUrl(name)))
    const feed: PartitionFeed = { revision: 0 }
    port.partition = feed
    await rested(cells, port)
    assert.deepEqual(farRow(partition), [1, true], `${cut}: the camera alone, its HLOD 0 actor`)
    // A source by it that only loads: its main cell loaded, its HLOD 0 actor still drawn.
    feed.sources = [sourceAt(5000, 'loaded')]
    feed.revision++
    await rested(cells, port)
    assert.deepEqual(farRow(partition), [1, true], `${cut}: a source that only loads`)
    // One that activates it: its source meshes.
    feed.sources = [sourceAt(5000, 'activated')]
    feed.revision++
    await rested(cells, port)
    assert.deepEqual(farRow(partition), [1, false], `${cut}: a source that activates`)
  }
})

test('a cell placed for an HLOD 0 cell sources only load rests without a world DAG; with one, the cut decides; one a source activates draws its actor', async () => {
  // The main grid within 100 m, HLOD 0 within 2.8 km: a source at 4 km wishes the far cell's HLOD
  // 0 cell, 5 km off, not its main cell; the camera at the origin neither.
  for (const [state, cut, drawn] of [
    ['loaded', false, 0],
    ['loaded', true, 1],
    ['activated', false, 1],
  ] as const) {
    const partition = await sizedWhole(world(0, null, [], [100, 2800, 5600]))
    const { cells, bytes } = partition
    const { port, held } = io(bytes)
    if (cut) port.world = cutStandIn()
    ;['near.json', 'far.json'].forEach((name) => held.add(cellUrl(name)))
    port.partition = { revision: 0, sources: [sourceAt(4000, state)] }
    await rested(cells, port)
    assert.deepEqual(farRow(partition), [drawn, true], `${state} ${cut}`)
    if (cut || state !== 'loaded') continue
    // Its world DAG packed later: from the next frame on, the cut decides; none rests.
    port.world = cutStandIn()
    cells.frame(ORIGIN, port, noBudget)
    assert.deepEqual(farRow(partition), [1, true], 'the world DAG came')
  }
})

test('no source asks the cells activated: every placed cell is told to the cut not drawn as its main cell, and none holds the images back', async () => {
  // The camera only loads, on the far cell, whose grid blocks; one cell loads at once at most.
  const partition = await sizedWhole(world(0, null, [], [2800, 6000, 12000], [0]))
  const { cells, bytes } = partition
  const { port, held } = io(bytes)
  port.world = cutStandIn()
  ;['near.json', 'far.json'].forEach((name) => held.add(cellUrl(name)))
  port.streaming = resolveWorldStreaming({
    worldStreamingMaxLoadingCells: 1,
    worldStreamingTargetState: 'loaded',
  })
  port.partition = { revision: 0 }
  await settled(cells, [5000, 0, 0], port, noBudget)
  for (let frame = 0; frame < 3; frame++) cells.frame([5000, 0, 0], port, noBudget)
  assert.equal(cells.blocking, false)
  assert.deepEqual(farRow(partition), [1, true], 'its HLOD 0 actor, which the cut draws as it says')
})

test('a row that rests is written once: no row is written again while nothing moves', async () => {
  // Every node drawn from the core node's own meshes, whose rows are read against them each frame.
  const meshes = [0, 1].map(() => object.mesh(geometry.box(1, 1, 1)))
  const partition = await sizedWhole(world(0, 0, [], undefined, [], new Map([[0, meshes]])))
  const { cells, bytes } = partition
  const { port, held, updates } = io(bytes)
  ;['near.json', 'far.json'].forEach((name) => held.add(cellUrl(name)))
  // A source that only loads the far cell, which no source activates: it rests.
  port.partition = { revision: 0, sources: [sourceAt(5000, 'loaded')] }
  await rested(cells, port)
  assert.deepEqual(farRow(partition), [0, true], 'it rests')
  const written = updates.length
  for (let frame = 0; frame < 10; frame++) cells.frame(ORIGIN, port, noBudget)
  assert.equal(updates.length - written, 0, 'ten still frames, no row written')
  // Planned again at every frame, nothing moving: nothing written either.
  port.streaming = resolveWorldStreaming({ worldStreamingForceUpdateFrameCount: 1 })
  cells.frame(ORIGIN, port, noBudget)
  const planned = updates.length
  for (let frame = 0; frame < 10; frame++) cells.frame(ORIGIN, port, noBudget)
  assert.equal(updates.length - planned, 0, 'ten frames planned again, no row written')
  // Let go while it rests, its row taken again — the last freed, the first taken — once the camera
  // reaches it and activates it: drawn.
  port.partition = { revision: 1, sources: [] }
  await rested(cells, port)
  assert.equal(farRow(partition), undefined, 'let go')
  await settled(cells, between, port, noBudget)
  for (let frame = 0; frame < 3; frame++) cells.frame(between, port, noBudget)
  assert.deepEqual(farRow(partition), [1, false], 'its row rests no more')
})

test("the streaming's completion is asked of the frame's own key: a step within its square, a setting or a root written", async () => {
  const { cells, root, bytes } = await sizedWhole(world())
  const { port, held } = io(bytes)
  held.add(cellUrl('near.json'))
  const feed: PartitionFeed = { revision: 0 }
  port.partition = feed
  const view = (x: number) => ({ eye: [x, 0, 0], axis: AHEAD })
  await settled(cells, ORIGIN, port, noBudget, AHEAD)
  assert.equal(cells.streamed(feed.revision, undefined, refused, view(0)), true)
  // A metre off the origin: within the update's dead zone, the plan stands — and so does the answer.
  for (let frame = 0; frame < 20; frame++) cells.frame([-1, 0, 0], port, noBudget, AHEAD)
  assert.equal(cells.streamed(feed.revision, undefined, refused, view(-1)), true, 'a metre')
  // A setting written since the frame: its next frame streams by it.
  const loaded = resolveWorldStreaming({ worldStreamingTargetState: 'loaded' })
  port.streaming = loaded
  await settled(cells, [-1, 0, 0], port, noBudget, AHEAD)
  assert.equal(cells.streamed(feed.revision, undefined, refused, view(-1), loaded), true)
  const activated = resolveWorldStreaming({ worldStreamingTargetState: 'activated' })
  assert.equal(
    cells.streamed(feed.revision, undefined, refused, view(-1), activated),
    false,
    'activated, written since the frame',
  )
  // The model moved since the frame: its cells are not where the frame streamed them.
  root.position.set(0, 0, 100)
  assert.equal(cells.streamed(feed.revision, undefined, refused, view(-1), loaded), false, 'moved')
  cells.frame([-1, 0, 0], port, noBudget, AHEAD)
  assert.equal(cells.streamed(feed.revision, undefined, refused, view(-1), loaded), true)
  // The camera no source: where it stands is none of the answer's.
  const alone = resolveWorldStreaming({ worldStreamingCameraSource: false })
  port.streaming = alone
  await settled(cells, [-1, 0, 0], port, noBudget, AHEAD)
  assert.equal(cells.streamed(feed.revision, undefined, refused, view(4000), alone), true)
})
