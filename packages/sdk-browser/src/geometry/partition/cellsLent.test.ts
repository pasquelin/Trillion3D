// A partition outlives the sessions that frame it — its model's, in its world —: what a session
// lends it is lent for a call alone, and what outlives the call is held weakly, so a session gone
// leaves nothing of itself in the partition, with nothing to call (`cells.ts`, `lend`, #1286).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  between,
  cellUrl,
  io,
  noBudget,
  opened,
  primeIo,
  settled,
  sizedWhole,
  world,
} from './cells.fixture.ts'
import { gridWorld } from './cellReads.fixture.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import type { WorldCells } from '../dag/worlds/worldCells.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'

test('a partition framed keeps nothing of the frame once it is over: its io is collected', async () => {
  const { cells, bytes } = await sizedWhole(world())
  const framed = async () => {
    const { port, held } = io(bytes)
    held.add(cellUrl('near.json'))
    await settled(cells, between, port, noBudget)
    return new WeakRef(port)
  }
  const gone = await framed()
  assert.equal(cells.stats().held, 1, 'its cell placed')
  assert.ok(await collectUntil(() => gone.deref() === undefined), 'its session is gone')
})

test('a partition framed keeps nothing of the cut its HLOD cells were told', async (t) => {
  const world = await gridWorld(t, 2, 4, async (_from, _to, respond) => respond())
  await opened(world.cells, world.bytes, false, [1e9, 0, 0])
  const told = () => {
    const cut = recordingCut().cut
    world.cells.frame([0, 0, 0], { ...world.port, world: cut }, noBudget)
    return new WeakRef(cut)
  }
  const gone = told()
  assert.ok(
    await collectUntil(() => gone.deref() === undefined),
    'the cut is gone with its session',
  )
})

test('a partition primed keeps nothing of its prime, finished or cut short', async () => {
  for (const cutShort of [false, true]) {
    const { cells, bytes } = world()
    const primed = async () => {
      const port = primeIo((url) =>
        cutShort && !url.includes('/scene-page-') ? Promise.reject(new Error('cut')) : bytes(url),
      )
      const prime = cells.prime([0, 0, 0], port, true)
      await (cutShort ? assert.rejects(prime, /cut/) : prime)
      return new WeakRef(port)
    }
    const gone = await primed()
    assert.ok(await collectUntil(() => gone.deref() === undefined), `its port is gone: ${cutShort}`)
  }
})

test('a partition framed by a session gone makes its slots in the next composition, with every row it holds', async () => {
  const { cells, bytes } = await sizedWhole(world())
  const first = io(bytes)
  first.held.add(cellUrl('near.json'))
  await settled(cells, between, first.port, noBudget)
  // The next session composes anew: what it is asked of is all the rows are linked by.
  const next = io(bytes)
  next.held.add(cellUrl('near.json'))
  const linked: number[] = []
  const compose = next.port.compose!
  next.port.compose = (parent, world, links, whole) => (
    whole && linked.push(links.length),
    compose(parent, world, links, whole)
  )
  await settled(cells, between, next.port, noBudget)
  assert.ok(linked.length > 0 && linked.every((count) => count > 0), `slots made: ${linked}`)
})

test('a growth a session refused keeps the next session from growing for no wait', async () => {
  // Shrunk a thousand times, the core node brings the far cell within reach: three nodes on rows
  // sized for two (`cells.test.ts`). The first session's device refuses that growth.
  const { cells, core, bytes } = world(0, 0, [], [100, 100, 100])
  const growing = (grows: boolean) => {
    const own = io(bytes),
      grown: PlacementRows[] = []
    ;['near.json', 'far.json'].forEach((name) => own.held.add(cellUrl(name)))
    own.port.grow = {
      growsInPlace: () => grows,
      growPlacements: (from, to) => (grown.push(to), own.rebind(from, to)),
    }
    return { ...own, grown }
  }
  await opened(cells, bytes)
  core.scale.set(1e-3, 1e-3, 1e-3)
  const refusedBy = await (async () => {
    const refused = growing(false)
    await settled(cells, [0, 0, 0], refused.port, noBudget)
    assert.equal(refused.outgrown.count, 1, 'refused: its owner asked to open the session again')
    return new WeakRef(refused.port.grow!)
  })()
  assert.ok(await collectUntil(() => refusedBy.deref() === undefined), 'its growth gone with it')
  const next = growing(true)
  await settled(cells, [0, 0, 0], next.port, noBudget)
  assert.deepEqual([next.grown.length > 0, cells.stats().held], [true, 2], 'grown at once')
})

/** A cut that records the words each instance's cells are told, and whether its loads block. */
function recordingCut() {
  const shown = new Map<string, number>(),
    blocking: number[] = []
  const own = {
    show: (at: number, cell: number, word: number) => (shown.set(`${at}:${cell}`, word), true),
    blockingLoad: (at: number) => void blocking.push(at),
  }
  const cut = new Proxy(own, {
    get: (it, key) =>
      key in it ? it[key as keyof typeof own] : key === 'slotRevision' ? 0 : () => false,
  }) as unknown as WorldCells
  return { cut, shown, blocking, words: () => [...shown.values()] }
}

/** A grid world's partition at placement `placed` of its model, opened far from its cells. */
async function gridAt(t: TestContext, placed: number) {
  const world = await gridWorld(t, 2, 4, async (_from, _to, respond) => respond())
  world.cells.pose(() => IDENTITY, placed)
  await opened(world.cells, world.bytes, false, [1e9, 0, 0])
  return world
}
const IDENTITY = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])

test('a partition closed clears what it told the cut, at its instance, whatever its close lends', async (t) => {
  const world = await gridAt(t, 1)
  const told = recordingCut()
  await settled(world.cells, [0, 0, 0], { ...world.port, world: told.cut }, noBudget)
  assert.ok(
    told.words().some((word) => word !== 0),
    'its cells told words',
  )
  told.blocking.length = 0
  // Closed by an io whose cut packs the world DAG no more.
  world.cells.close({ ...world.port, world: undefined })
  assert.ok(
    [...told.shown].every(([key, word]) => key.startsWith('1:') && word === 0),
    'cleared',
  )
  assert.deepEqual(told.blocking, [1], 'its load blocks no more, in the cut told')
})

test('a cut lent again after a frame that lent none hears every word anew', async (t) => {
  const world = await gridAt(t, 0)
  const told = recordingCut()
  await settled(world.cells, [0, 0, 0], { ...world.port, world: told.cut }, noBudget)
  assert.ok(
    told.words().some((word) => word !== 0),
    'its cells told words',
  )
  // The view leaves while no cut is lent: its cells are wished no more, the cut is not told.
  await settled(world.cells, [1e9, 0, 0], { ...world.port, world: undefined }, noBudget)
  world.cells.frame([1e9, 0, 0], { ...world.port, world: told.cut }, noBudget)
  assert.ok(
    told.words().every((word) => word === 0),
    `told again: ${told.words()}`,
  )
})

test('a partition lent another cut clears what it told the one before, and its blocking', async (t) => {
  const world = await gridAt(t, 0)
  const [before, after] = [recordingCut(), recordingCut()]
  await settled(world.cells, [0, 0, 0], { ...world.port, world: before.cut }, noBudget)
  assert.ok(
    before.words().some((word) => word !== 0),
    'its cells told words',
  )
  const blocked = before.blocking.length
  world.cells.frame([0, 0, 0], { ...world.port, world: after.cut }, noBudget)
  assert.ok(
    before.words().every((word) => word === 0),
    'the cut before hears nothing of them',
  )
  assert.equal(before.blocking.length, blocked + 1, 'nor that its load blocks')
})
