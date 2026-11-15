// An HLOD level forced (`hlodForcedLevel`) stands the chain's stand-ins where the finer grids would
// load, the view's reach on each grid set by it (`source.ts`, `reachOf`): only where the cut draws
// this partition's chain, the HLOD actors on. A partition whose chain no cut draws —
// another placed model's chain drawn in its stead, or none —, or a view with its HLOD actors off,
// keeps its objects, as nothing would stand in their place; and so does a file of objects in no
// HLOD layer, which no stand-in covers.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { cellUrl, io, noBudget, settled, sizedWhole, world } from './cells.fixture.ts'
import { createStreamingSource } from './source.ts'
import { createCellBoxes } from './boxes.ts'
import { createCellIndex } from './cellIndex.ts'
import { openAll, paged } from './paged.fixture.ts'
import { createCellPlan } from './plan.ts'

/** The cut's world cells as a drawn chain lends them to its partition's frames. */
const drawnChain = () =>
  ({
    activated() {},
    hlodEnabled() {},
    solo: () => false,
    blockingLoad() {},
    fileShown: () => false,
    fileHeld: () => false,
  }) as never

/** The cells placed at x = `x` (2 000 by default) with HLOD level `forced` forced, the chain drawn
 *  or not, the HLOD actors on unless `hlod` says: the main grid reaches 1 000, the HLOD 0 grid
 *  3 500, so at 2 000 both cells lie in the HLOD 0 grid's range alone, at 500 the near one in the
 *  main grid's too. */
async function placedAt(forced: number, drawn: boolean, hlod = true, x = 2000) {
  const { cells, bytes } = await sizedWhole(world(0, null, [], [1000, 3500, 7000]))
  const { port, held } = io(bytes)
  if (drawn) port.world = drawnChain()
  port.streaming = resolveWorldStreaming({ hlodForcedLevel: forced, hlodEnabled: hlod })
  ;['near.json', 'far.json'].forEach((name) => held.add(cellUrl(name)))
  const at = [x, 0, 0],
    ahead = [0, 0, -1]
  await settled(cells, at, port, noBudget, ahead)
  for (let frame = 0; frame < 2; frame++) cells.frame(at, port, noBudget, ahead)
  return cells.stats().held
}

test('a level forced where the chain is drawn stands its actors in place of the objects', async () => {
  assert.equal(await placedAt(-1, true), 2, 'the distance rule places both cells')
  assert.equal(await placedAt(1, true), 0, 'HLOD 1 forced: no cell file is placed')
})

test('a level forced on a partition whose chain no cut draws keeps its objects', async () => {
  assert.equal(await placedAt(1, false), 2, 'nothing stands in their place: both cells placed')
})

test('a level forced with the HLOD actors off keeps the objects where the main grid reaches', async () => {
  // Off, the cells stream on their main grid alone: within 1 000 m, the near cell.
  assert.equal(await placedAt(-1, true, false, 500), 1, 'the distance rule')
  assert.equal(await placedAt(1, true, false, 500), 1, 'no stand-in drawn: the level forces none')
})

test('a level forced keeps the files of no HLOD layer within their own main grid’s range', () => {
  const boxes = createCellBoxes([], new Object3D(), [])
  boxes.refresh()
  // A main grid of 100 m, cells of 50, its HLOD 0 grid's 100 m too: a file of the HLOD layer at
  // 5 m, its own HLOD 0 cell's, and one of no layer at 90 m, past every grid's reach but its own's
  // once the forced level leaves the main grid reaching nowhere.
  const file = (x: number, layered: boolean) => ({
    ...{ url: `${x}.json`, sha256: '', bytes: 1, meshes: [[0, 1] as const], meshPages: [] },
    ...{ parents: [[null, [x, 0, 0, x + 1, 1, 1]] as const], ...(!layered && { hlod: null }) },
  })
  const { partition, files } = paged(
    [file(5, true), file(90, false)],
    1,
    undefined,
    undefined,
    [100, 100, 1000],
  )
  const index = createCellIndex(partition.pages, 'https://cache.test/', boxes)
  openAll(index, files)
  const streaming = resolveWorldStreaming({ hlodForcedLevel: 1 })
  const source = createStreamingSource(streaming, partition)
  const eye = [0, 0.5, 0.5]
  source.set(eye, [0, 0, 0])
  const plan = createCellPlan(index, source)
  const { alone, leaves } = plan.plan(eye, partition.hlod.grids, new Map())
  assert.deepEqual([...alone.keys()], [1], 'the file of no layer: nothing stands in its place')
  assert.ok(![...leaves.values()].some((leaf) => leaf.wished), 'the layer’s cell: its stand-in')
})

test('an HLOD level forced keeps the finer grids out, its own standing where they would', () => {
  // A main grid of 50 m, an HLOD 0 grid of 200 m, an HLOD 1 grid of 400 m, all flat.
  const grids = [
    { range: 50, level: 0, main: true, flat: true },
    { range: 200, level: 0, main: false, flat: true },
    { range: 400, level: 1, main: false, flat: true },
  ]
  const [main, leaf, upper] = grids
  const streaming = resolveWorldStreaming({})
  const source = createStreamingSource(streaming, { scheme: 'hashSet', hlod: { grids } })
  source.set([0, 0, 0], [0, 0, -1])
  const near = [10, 0, 10, 20, 1, 20]
  const reaches = () => grids.map((grid) => source.radius(grid))
  assert.deepEqual(reaches(), [50, 200, 400], 'each level where its distance puts it')
  // Level 1 forced, live: the objects and HLOD 0 wished nowhere, level 1 as far as it reaches.
  streaming.forcedLevel = 1
  assert.deepEqual(reaches(), [0, 0, 400])
  assert.equal(source.meets(near, 0, main), false)
  assert.equal(source.meets(near, 0, upper), true)
  // The objects forced: no stand-in above HLOD 0, the main grid as far as HLOD 0 reaches.
  streaming.forcedLevel = 0
  assert.deepEqual(reaches(), [200, 200, 0])
  assert.equal(source.meets([150, 0, 0, 160, 1, 10], 0, main), true)
  assert.equal(source.meets(near, 0, upper), false)
  assert.equal(source.meets(near, 0, leaf), true, 'HLOD 0 still loads its objects')
  streaming.forcedLevel = -1
  assert.deepEqual(reaches(), [50, 200, 400], 'the distance rule again')
})
