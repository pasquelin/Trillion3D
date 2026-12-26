// A placed cell's world bundles are pages of the session's one read queue: those queued end to end
// in the binary are one ranged request, a bundle on its way is shared, one no hold waits on is
// dropped unread, one whose server asked a wait waits its turn, and one that failed past its tries
// is never asked again.
// The bundles the held cells need are told to who follows them — each once when its first cell
// holds it and once when its last lets it go, those held already first.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { eventually } from '../streaming/eventually.fixture.ts'
import { worldRootsDag, worldRootsFixture } from './worldRootsPages.fixture.ts'
import { encodeWorldRoots } from '../../../../sdk-core/src/manifest/worldRootsRecords.fixture.ts'
import { readWorldRoots } from '../../../../sdk-core/src/manifest/worldRootsTable.ts'
import {
  bundleOf,
  heldBy,
  modelOpened,
  opened,
  rangeOf,
  served,
  sha,
} from './worldRoots.fixture.ts'
import { createPageStreamer } from '../streaming/pageStreamer.ts'
import { createPageCache } from '../streaming/pageCache.ts'
import { createWorldBundles, type BundleMove } from './worldBundles.ts'
import type { PageQueue } from '../streaming/types.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

type Dag = ReturnType<typeof worldRootsDag>

/** A world, its DAG `dag`, whose run from bundle `first` is answered once `land` runs, opened on
 *  a queue of `transfers`: its roots, the ranges asked, its table, and `land`. */
async function heldAt(t: TestContext, first: number, transfers?: number, dag?: Dag) {
  let land = () => {}
  const landing = new Promise<void>((resolve) => (land = resolve))
  const world = served(t, {
    dag,
    answer: async (from, _to, respond) => {
      if (from === world.table.bundles[first].offset) await landing
      return respond()
    },
  })
  const { roots, queue } = await opened(t, world.manifest, { transfers })
  t.after(land)
  return { roots, queue, ranges: world.ranges, table: world.table, land }
}

/** Cell 1's HLOD 1 root, the page of bundle 2. */
const rootPage = (roots: Awaited<ReturnType<typeof heldAt>>['roots']) =>
  roots.dag!.pagesOf(roots.dag!.actors[1].hlod).find((page) => page.holder === 2)!

test("a cell's bundles contiguous in the binary are one ranged read", async (t) => {
  const { manifest, ranges, table } = served(t)
  const { roots } = await opened(t, manifest)
  await roots.hold(1) // bundles 2 and 3, side by side in the binary
  assert.deepEqual(ranges, [rangeOf(table, 2, 4)])
  assert.deepEqual(heldBy(roots), [2, 3])
})

test('a hold let go while its bundle waits in the queue drops it, its cell still placed; a shared one is read once', async (t) => {
  // Bundle 1 holds the queue's one transfer until `land`.
  const { roots, queue, ranges, table, land } = await heldAt(t, 1, 1)
  const placed = roots.hold(0) // bundles 1 and 3: two ranges apart
  await eventually(() => ranges.length === 1) // bundle 1 transfers
  const leaving = new AbortController()
  const left = roots.hold(1, { signal: leaving.signal }) // bundle 3 on its way, bundle 2 queued
  await eventually(() => queue.loading(bundleOf(table, 2)))
  assert.deepEqual(ranges, [rangeOf(table, 1, 2)], 'one transfer, the rest wait')
  leaving.abort() // the hold lets go: its cell is not released yet
  await assert.rejects(left, { name: 'AbortError' })
  land()
  await placed
  assert.deepEqual(ranges, [rangeOf(table, 1, 2), rangeOf(table, 3, 4)], 'bundle 2 unread')
  roots.release(1)
  assert.deepEqual(heldBy(roots), [1, 3])
})

/** A world `served` whose server answers the range of bundle `bundle` with `status`, the others
 *  whole. */
function refusing(
  t: TestContext,
  bundle: number,
  status: number,
  serving: Omit<NonNullable<Parameters<typeof served>[1]>, 'answer'> = {},
) {
  const world = served(t, {
    ...serving,
    answer: async (from, _to, respond) =>
      from === world.table.bundles[bundle].offset ? new Response('', { status }) : respond(),
  })
  return world
}

test('a bundle the server refuses (404) is asked again at once, its tries, then given up: never asked again', async (t) => {
  const world = refusing(t, 2, 404)
  const { roots, queue } = await opened(t, world.manifest)
  await assert.rejects(roots.hold(1), /PAGE_STREAM_FAILED.*after 4 attempts/)
  await assert.rejects(roots.hold(1), /PAGE_STREAM_FAILED/)
  assert.deepEqual(
    world.ranges,
    Array(4).fill(rangeOf(world.table, 2, 4)),
    'asked and asked again three times, then never',
  )
  assert.equal(queue.failed(bundleOf(world.table, 2)), true)
  roots.release(1)
  roots.release(1)
  assert.deepEqual(heldBy(roots), [], 'let go: refused at once while the session reads')
})

test('a bundle whose server fails (503) keeps its hold waiting, never refused; let go, it is dropped', async (t) => {
  t.mock.method(Math, 'random', () => 0) // no wait between the loader's quick tries
  const world = refusing(t, 1, 503)
  const { roots, queue } = await opened(t, world.manifest)
  const bundle = bundleOf(world.table, 1)
  const leaving = new AbortController()
  let settled = false
  const held = roots.hold(0, { signal: leaving.signal }).finally(() => (settled = true))
  await eventually(() => queue.stats().failed === 1)
  assert.deepEqual([settled, queue.loading(bundle), queue.failed(bundle)], [false, true, false])
  leaving.abort()
  await assert.rejects(held, { name: 'AbortError' })
  roots.release(0)
  assert.deepEqual([heldBy(roots), queue.loading(bundle)], [[], false], 'dropped while it waited')
})

test('a bundle read for one page request alone, refused for good, is refused at once again', async (t) => {
  const { clusters, groups, culling } = worldRootsDag()
  const world = refusing(t, 2, 404, { dag: { clusters, groups, culling } })
  const { roots, queue } = await opened(t, world.manifest)
  const far = rootPage(roots) // cell 1's HLOD 1 root
  await assert.rejects(queue.readBytes(far.url, queue.signal), /PAGE_STREAM_FAILED/)
  const asked = world.ranges.length
  await assert.rejects(queue.readBytes(far.url, queue.signal), /PAGE_STREAM_FAILED/)
  assert.equal(world.ranges.length, asked, 'refused at once, never asked every frame')
  assert.deepEqual(heldBy(roots), [], 'let go')
})

test('a cell let go while its bundles transfer and held again joins that read: read once', async (t) => {
  const { roots, ranges, table, land } = await heldAt(t, 2)
  const leaving = new AbortController()
  const left = roots.hold(1, { signal: leaving.signal }) // bundles 2 and 3, one read
  await eventually(() => ranges.length === 1) // under way
  leaving.abort()
  await assert.rejects(left, { name: 'AbortError' })
  roots.release(1)
  const back = roots.hold(1)
  land()
  await back
  assert.deepEqual(ranges, [rangeOf(table, 2, 4)], 'read once')
  assert.deepEqual(heldBy(roots), [2, 3])
})

test('a table whose bundle holds pages it does not name is refused at open, naming the bundle', async (t) => {
  const fixture = worldRootsFixture(sha)
  const spec = { ...fixture.spec, bundles: fixture.spec.bundles.map((b) => ({ ...b })) }
  // Its bytes hold a page its table does not name: a bundle of no page holds an actor's rows
  // (`bundlePageRanges`), so it names fewer, not none.
  spec.bundles[3].count = 2
  const bytes = encodeWorldRoots(spec)
  const world = served(t, { world: { bytes, bin: fixture.bin, table: readWorldRoots(bytes) } })
  await assert.rejects(opened(t, world.manifest), /bundle 3/)
  assert.deepEqual(world.ranges, [], 'no bundle read from a table that misnames one')
})

test('a page asked while its bundle transfers holds the bundle: its cell leaving stops nothing', async (t) => {
  const { roots, queue, ranges, land } = await heldAt(t, 2, undefined, worldRootsDag())
  const far = rootPage(roots) // cell 1's HLOD 1 root
  const leaving = new AbortController()
  const left = roots.hold(1, { signal: leaving.signal }) // bundle 2, then its level 0 page’s
  await eventually(() => ranges.length > 0) // under way
  const page = queue.readBytes(far.url, queue.signal)
  leaving.abort()
  await assert.rejects(left, { name: 'AbortError' })
  roots.release(1) // the cell left
  land()
  assert.ok((await page).byteLength > 0, 'the page lands')
  assert.deepEqual([ranges.length, heldBy(roots)], [2, []], 'each bundle read once, then let go')
})

test('a cell held before its world is bound waits for the bind, then reads', async (t) => {
  const { manifest, ranges, table } = served(t)
  const roots = (await modelOpened(manifest))!
  const queue = createPageStreamer([], 'http://world/', { cache: createPageCache() })
  t.after(() => queue.dispose())
  const held = roots.hold(1)
  await turns(1)
  roots.bind(queue)
  await held
  assert.deepEqual(ranges, [rangeOf(table, 2, 4)])
})

test("a hold under way as its session's queue closes reads in the next session's queue: never lost", async (t) => {
  const { roots, queue, ranges, table, land } = await heldAt(t, 2)
  const held = roots.hold(1) // bundles 2 and 3, one read, under way
  await eventually(() => ranges.length === 1)
  const next = createPageStreamer([], 'http://world/', { cache: createPageCache() })
  queue.dispose() // the device is lost: its session closes
  land()
  roots.bind(next) // the next session
  t.after(() => next.dispose())
  await held
  const run = rangeOf(table, 2, 4)
  assert.deepEqual(ranges, [run, run], 'read again there')
})

/** The fixture's bundles, no session bound: a hold counts its bundles at once and waits for a
 *  queue, let go with the test. */
function bundlesOf() {
  const bundles = createWorldBundles(worldRootsFixture().table, 'world-roots.bin')
  const stop = new AbortController()
  const hold = (cell: number) => void bundles.hold(cell, { signal: stop.signal }).catch(() => {})
  return { bundles, hold, stop }
}

test('a watcher is told each bundle as the cells start or stop holding it', () => {
  // Cell 0 holds bundles 1 and 3, cell 1 bundles 2 and 3 (`worldRootsFixture`).
  const { bundles, hold, stop } = bundlesOf()
  hold(0)
  const told: [number, BundleMove][] = []
  const unwatch = bundles.watch((bundle, move) => void told.push([bundle, move]))
  assert.deepEqual(
    told,
    [
      [1, 'held'],
      [3, 'held'],
    ],
    'what is held already, first',
  )
  hold(1)
  bundles.release(0)
  bundles.release(1)
  assert.deepEqual(told.slice(2), [
    [2, 'held'],
    [1, 'released'],
    [2, 'released'],
    [3, 'released'],
  ])
  unwatch()
  hold(0)
  assert.equal(told.length, 6, 'a watcher that stopped is told nothing')
  stop.abort()
})

/** A session's queue whose reads are refused for good while `refusing.now`, and land after. */
function refusingQueue() {
  const refusing = { now: true }
  const queue = {
    signal: new AbortController().signal,
    admit: () => {},
    pin: () => {},
    unpin: () => {},
    readBytes: async () => {
      if (refusing.now) throw new Error('PAGE_STREAM_FAILED: refused for good')
      return new Uint8Array(4)
    },
  } as unknown as PageQueue
  return { queue, refusing }
}

/** The bundles `told` names as `move`, ascending. */
const toldAs = (told: [number, BundleMove][], move: BundleMove) =>
  told
    .filter(([, was]) => was === move)
    .map(([bundle]) => bundle)
    .sort()

test("a hold refused for good gives its bundles' roots up at once — told failed, never released —, its cell still held", async () => {
  const { bundles } = bundlesOf()
  bundles.bind(refusingQueue().queue)
  const told: [number, BundleMove][] = []
  bundles.watch((bundle, move) => void told.push([bundle, move]))
  await assert.rejects(bundles.hold(0), /PAGE_STREAM_FAILED/)
  assert.deepEqual(toldAs(told, 'failed'), [1, 3])
  assert.deepEqual(toldAs(told, 'released'), [], 'a failure is no release')
  assert.deepEqual(bundles.held(), [], 'no root that can never load stays followed')
  const late: [number, BundleMove][] = []
  bundles.watch((bundle, move) => void late.push([bundle, move]))
  assert.deepEqual(toldAs(late, 'failed'), [1, 3], 'a watcher come later hears it failed')
  bundles.release(0)
  assert.equal(told.length, 4, 'its leave tells nothing more')
})

test('a bundle refused for good, held anew by a cell, is told held again: its read, landing now, is waited for', async () => {
  const { bundles } = bundlesOf()
  const { queue, refusing } = refusingQueue()
  bundles.bind(queue)
  const told: [number, BundleMove][] = []
  bundles.watch((bundle, move) => void told.push([bundle, move]))
  await assert.rejects(bundles.hold(0), /PAGE_STREAM_FAILED/)
  bundles.release(0)
  refusing.now = false
  await bundles.hold(0)
  assert.deepEqual(told.slice(4), [
    [1, 'held'],
    [3, 'held'],
  ])
  assert.deepEqual(bundles.held(), [1, 3], 'followed again, its roots loading')
})
