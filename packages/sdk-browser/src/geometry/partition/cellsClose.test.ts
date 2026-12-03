// A partition let go — the model it hung from left the scene — gives every row back, parked, and
// drops what its plan decoded; followed again, its cells place again (`PartitionCells.close`).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  between,
  cellUrl,
  io,
  noBudget,
  opened,
  settled,
  sizedWhole,
  world,
} from './cells.fixture.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

test('a partition let go gives every row back, parked, and places again once followed', async () => {
  const { cells, links, bytes } = await sizedWhole(world())
  const { port, held, updates } = io(bytes)
  ;['near.json', 'far.json'].forEach((name) => held.add(cellUrl(name)))
  await settled(cells, between, port, noBudget)
  assert.equal(cells.stats().held, 2)
  updates.length = 0
  cells.close(port)
  assert.equal(cells.stats().held, 0, 'no cell placed')
  for (const link of links)
    assert.equal(
      link.placements!.live.reduce((sum, flag) => sum + flag, 0),
      0,
      'every row parked',
    )
  assert.ok(updates.length, 'the parked rows are sent')
  // Followed again, the cells place again: the rows were given back, not lost.
  await settled(cells, between, port, noBudget)
  assert.equal(cells.stats().held, 2)
  // And let go again, as often as followed.
  cells.close(port)
  assert.equal(cells.stats().held, 0, 'closed again')
})

/** A frame's io lent to `cells` and given back by `giveBack`, held by the test through a weak
 *  reference alone: what the cells keep of it is all that could keep it. */
async function lentTo(
  { cells, bytes }: Awaited<ReturnType<typeof sizedWhole>>,
  giveBack: (port: ReturnType<typeof io>['port']) => void,
) {
  const { port, held } = io(bytes)
  held.add(cellUrl('near.json'))
  await settled(cells, between, port, noBudget)
  giveBack(port)
  return new WeakRef(port)
}

test('a partition let go keeps nothing of the frame that stepped it: its io is collected', async () => {
  const closed = await sizedWhole(world())
  const left = await lentTo(closed, (port) => closed.cells.close(port))
  assert.ok(await collectUntil(() => left.deref() === undefined), 'a closed partition holds no io')
})
test('a partition closed lets the files its pages listed go of the catalogue, and takes them again once followed', async () => {
  const { cells, bytes } = await sizedWhole(world())
  const { port, held, admitted, forgotten } = io(bytes)
  held.add(cellUrl('near.json'))
  await settled(cells, between, port, noBudget)
  cells.close(port)
  const gone = [...new Set(forgotten)].sort()
  assert.ok(gone.includes(cellUrl('near.json')), 'its cell files let go')
  // Closed twice, nothing more is held, nothing more forgotten.
  const before = forgotten.length
  cells.close(port)
  assert.equal(forgotten.length, before, 'a close again lets nothing go')
  admitted.length = 0
  await settled(cells, between, port, noBudget)
  assert.deepEqual([...new Set(admitted.map((file) => file.url))].sort(), gone, 'taken again')
  assert.equal(cells.stats().held, 1, 'and placed again')
})

test('a placement closed lets go of no file another placement of its partition still lists', async () => {
  const { cells, bytes } = await sizedWhole(world())
  const other = cells.placement()
  const { port, held, forgotten } = io(bytes)
  held.add(cellUrl('near.json'))
  await settled(cells, between, port, noBudget)
  await settled(other, between, port, noBudget)
  forgotten.length = 0
  cells.close(port)
  assert.equal(forgotten.length, 0, `the other holds them all: ${forgotten}`)
  other.close(port)
  assert.ok(forgotten.includes(cellUrl('near.json')), 'the last one closed lets them go')
})

test('a partition closed in a running session gives its slots back to the composition, made anew once followed', async () => {
  const { cells, bytes } = await sizedWhole(world())
  const { port, held } = io(bytes)
  held.add(cellUrl('near.json'))
  const made: object[] = [],
    freed: object[] = []
  const compose = port.compose!
  port.compose = (slot, world, links, whole) => {
    if (whole) (links.length ? made : freed).push(slot)
    compose(slot, world, links, whole)
  }
  await settled(cells, between, port, noBudget)
  const first = [...made]
  cells.close(port)
  assert.deepEqual(freed, first, 'each slot it made, freed')
  await settled(cells, between, port, noBudget)
  assert.ok(made.length > first.length, 'followed anew: its slots made again')
})

test('a partition primed then closed lets the files it listed go of the session it closes in', async () => {
  const { cells, bytes } = world()
  await opened(cells, bytes, true, between)
  const { port, forgotten } = io(bytes)
  cells.close(port)
  assert.ok(forgotten.length > 0, `the files its prime opened: ${forgotten.length}`)
})
