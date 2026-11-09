// An HLOD level forced (`hlodForcedLevel`) stands the chain's stand-ins where the finer grids would
// load, the view's reach on each grid set by it (`source.ts`, `reachOf`): only where the cut draws
// this partition's chain. A partition whose chain no cut draws —
// another placed model's chain drawn in its stead, or none — keeps its objects, as nothing would
// stand in their place.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { cellUrl, io, noBudget, settled, sizedWhole, world } from './cells.fixture.ts'
import { createStreamingSource } from './source.ts'

/** The cut's world cells as a drawn chain lends them to its partition's frames. */
const drawnChain = () =>
  ({
    activated() {},
    hlodEnabled() {},
    solo: () => false,
    blockingLoad() {},
    fileShown: () => false,
  }) as never

/** The cells placed at x = 2 000 with HLOD level `forced` forced, the chain drawn or not: the main
 *  grid reaches 1 000, the HLOD 0 grid 3 500, so both cells lie in the HLOD 0 grid's range alone. */
async function placedAt(forced: number, drawn: boolean) {
  const { cells, bytes } = await sizedWhole(world(0, null, [], [1000, 3500, 7000]))
  const { port, held } = io(bytes)
  if (drawn) port.world = drawnChain()
  port.streaming = resolveWorldStreaming({ hlodForcedLevel: forced })
  ;['near.json', 'far.json'].forEach((name) => held.add(cellUrl(name)))
  const at = [2000, 0, 0],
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
