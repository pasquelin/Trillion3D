import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../selection/types.ts'
import type { GpuCut } from '../../gpu/core/selection.ts'
import type { GpuPageCache } from '../pages/pool/pages.ts'
import { createCutDelta } from '../cut/adoption/delta.ts'
import { createGroupClosure } from '../cut/groupClosure.ts'
import { createReadFailures } from '../streaming/failures.ts'
import { REQUEST_PRIORITY_MAX } from '../dag/request/request.ts'
import { createPageRequests } from './pageRequests.ts'
import { paceFrame, pumpOn } from './queueInstalls.ts'
import { start } from './queueStarts.ts'
import { createQueueState, freshCuts, limitsOf, type QueueOptions } from './queueState.ts'
import { frame, keysOf, rec, scene, world } from './sets.fixture.ts'

test('what the image draws is held even when the cut never asked for it', () => {
  const world = scene()
  const { sets, tracking, packed } = world
  const at = (id: number) => tracking.keyOf(packed[id])
  const drawn = createCutDelta(packed, [] as PageRec[])
  // The cut asks for two fine clusters whose pages have not arrived, so the image draws a coarse
  // ancestor the cut never named. Nothing else holds it: without this hold the cache is free to
  // reclaim, under the image, the surface that image is showing.
  frame(world, [4, 6])
  drawn.apply([12])
  sets.applyDrawn(drawn)
  assert.equal(tracking.keep.has(at(12)), true, 'drawn ancestor kept')
  assert.equal(tracking.wanted.has(at(12)), false, 'drawn ancestor not requested')
  // The fine clusters arrive and take the image: the ancestor leaves it, and the hold leaves with it.
  drawn.apply([4, 6])
  sets.applyDrawn(drawn)
  assert.equal(
    tracking.keep.has(at(12)),
    false,
    'ancestor released as soon as it is no longer drawn',
  )
  assert.equal(tracking.keep.has(at(4)), true)
  // A drawable cut that does not move touches nothing at all.
  drawn.apply([4, 6])
  assert.equal(drawn.enteredCount + drawn.exitedCount, 0)
  const before = keysOf(tracking.keep)
  sets.applyDrawn(drawn)
  assert.deepEqual(keysOf(tracking.keep), before)
})

/** What the requests close over without a placement: each page alone, and its own counted
 *  closure (`./requestedUnits.ts`). */
const unplaced = (packed: PageRec[]) => {
  const placement = { baseOfRoot: new Int32Array(0), packedCount: 0 }
  return {
    closure: createGroupClosure([], placement, packed),
    roots: [],
    placement,
    rankOf: () => -1,
  }
}

/** A queue over the pages `urls`, a streaming page each, started in that order: their reads settle
 *  when the test says (`settle`), the page `a/…` are one object, each other page its own. */
function startedOver(urls: string[], rooted = (_url: string) => false) {
  const w = world(urls.map((url) => rec(url, 0)))
  const failures = createReadFailures({
    retries: () => 0,
    objectOf: (url) => (url.startsWith('a/') ? 0 : urls.indexOf(url) + 1),
  })
  const settle = new Map<string, { done(): void; fail(error: Error): void }>()
  const installed: string[] = [],
    unloaded: string[] = [],
    held = new Set<string>()
  const cache = {
    ...{ room: () => urls.length, rootRoom: () => urls.length },
    holds: (address: string) => held.has(address),
    rooted: (address: string) => rooted(address),
    unload: (address: string) => void unloaded.push(address),
    load: async (address: string) => void installed.push(address),
  } as unknown as GpuPageCache
  const s = createQueueState({
    ...{ tracking: w.tracking, sets: w.sets, packedPages: w.packed, settings: {} },
    ...{ ...unplaced(w.packed), parentsOf: () => [], hasBytes: () => false },
    read: (page: PageRec) =>
      new Promise<void>((done, fail) => settle.set(page.url, { done, fail })),
    // As the page streamer says it (`failed`): given up, or its object invalid.
    invalid: (page: PageRec) => failures.blocked(page.url)?.state === 'refused',
    ...{ markLost() {}, diagnosticFailure() {} },
  } as unknown as QueueOptions)
  s.cache = cache
  // The first page asked the most: the pages start, and install, in the order of `urls`.
  const pages = Int32Array.from(urls, (_, at) => at),
    priorities = Uint32Array.from(urls, (_, at) => urls.length - at)
  const requests = {
    ...{ pages, counts: new Int32Array(urls.length).fill(1), priorities },
    count: urls.length,
  }
  s.requests.take([{ result: { requests } }] as unknown as GpuCut[])
  start(s, cache, () => undefined)
  pumpOn(s)
  const unit = (url: string) => w.tracking.units.of(w.tracking.keyOf(rec(url, 0)))
  return { s, w, failures, settle, installed, unloaded, held, unit }
}

test('a page on its way for an object given up is dropped when it arrives, not installed', async () => {
  const { s, w, failures, settle, installed, unit } = startedOver(['a/p1', 'a/p2', 'b/p3'])
  // `a/p1` fails for good, its object invalid; `a/p2` and `b/p3` were on their way and arrive.
  const error = new Error('404')
  failures.record('a/p1', error)
  settle.get('a/p1')!.fail(error)
  settle.get('a/p2')!.done()
  settle.get('b/p3')!.done()
  await s.pump
  assert.deepEqual(installed, ['b/p3'], 'only the page of the object still valid is installed')
  const { streamed } = w.sets
  assert.deepEqual(
    ['a/p1', 'a/p2', 'b/p3'].map((url) => streamed.has(unit(url))),
    [false, false, true],
    'the dropped pages are let go as a page that failed is',
  )
  assert.deepEqual(
    [...s.refused].sort(),
    [unit('a/p1'), unit('a/p2')].sort(),
    'never started again',
  )
})

test('a prefetch asks its pages ahead of the views’, the nearer its deadline the higher, and lets go once spent', () => {
  const w = world(['p0', 'p1', 'p2'].map((url) => rec(url, 0)))
  const requests = createPageRequests({
    ...{ packedPages: w.packed, keyOf: w.tracking.keyOf, units: w.tracking.units },
    ...{ parents: () => [], covers: w.sets.covers, coverHolders: w.sets.coverHolders },
    keyCount: () => w.tracking.keyCount,
    ...{ followCover: w.sets.followCover, ...unplaced(w.packed) },
  })
  requests.prefetch([0], 2)
  requests.prefetch([1], 99) // more updates than a prefetch asks for at most: brought back to 30
  const priority = (at: number) =>
    requests.priorityOf(w.tracking.units.of(w.tracking.keyOf(w.packed[at])))
  const take = () => {
    requests.take([])
    requests.prioritize(() => true)
  }
  take()
  assert.deepEqual([0, 1, 2].map(priority), [
    REQUEST_PRIORITY_MAX - 2,
    REQUEST_PRIORITY_MAX - 30,
    0,
  ])
  take()
  assert.deepEqual([0, 1].map(priority), [REQUEST_PRIORITY_MAX - 1, REQUEST_PRIORITY_MAX - 29])
  take()
  assert.deepEqual(
    [0, 1].map(priority),
    [0, REQUEST_PRIORITY_MAX - 28],
    'its updates spent: let go',
  )
})

/** Microtask turns: the install loop's awaits settle on them, never on a task. */
const turns = async (count = 12) => {
  for (let turn = 0; turn < count; turn++) await Promise.resolve()
}

/** The queue over pages of `bytes` each, 1 MB a second the simulated bandwidth, the CPU clock in
 *  the test's hands (`clock`, ms; `pace(ms)` moves it and paces the frame); `arrive()` brings every
 *  page's bytes in. The install loop ends with the test, whatever it waits for. */
function slowLink(
  t: TestContext,
  urls: string[],
  bytes: number,
  rooted?: (url: string) => boolean,
) {
  const link = startedOver(urls, rooted),
    clock = { now: 1000 }
  t.mock.method(performance, 'now', () => clock.now)
  t.after(() => void (link.s.lost = new Error('end of the test')))
  Object.assign(link.s.o.settings, { streamingBandwidthLimit: 1 })
  link.s.limits = limitsOf(link.s.o.settings)
  for (const url of urls)
    Object.assign(link.w.tracking.units.records(link.unit(url))[0], { indexBytes: bytes })
  const pace = (ms: number, s = link.s) => {
    clock.now = ms
    paceFrame(s)
  }
  return { ...link, clock, pace, arrive: () => urls.forEach((url) => link.settle.get(url)!.done()) }
}

test(
  'each page takes a share of its own of the frame’s bandwidth, in the order started, the bytes it is stored in',
  { timeout: 5000 },
  async (t) => {
    const { s, installed, arrive, pace } = slowLink(t, ['p0', 'p1', 'p2', 'p3'], 40001)
    arrive()
    // An update a tenth of a second: 104 857 bytes at 1 MB/s for each page, none the first time.
    const frame = async (ms: number) => {
      if (ms > 0) s.gate.frame()
      pace(ms)
      await turns()
      return [installed.length, s.pending[0]?.bytesLeft]
    }
    assert.deepEqual(await frame(0), [0, 40001], 'no time behind the first frame: no byte')
    assert.deepEqual(
      await frame(100),
      [4, undefined],
      'a page under its share takes it whole: all four',
    )
    // Pages of 150 000 bytes: the head takes its share, and waits.
    const big = slowLink(t, ['q0', 'q1'], 150000)
    big.arrive()
    big.pace(0)
    await turns()
    big.s.gate.frame()
    big.pace(100)
    await turns()
    assert.deepEqual([big.installed, big.s.pending[0].bytesLeft], [[], 150000 - 104857])
    big.s.gate.frame()
    big.pace(200)
    await turns()
    assert.deepEqual(big.installed, ['q0'], 'its second share ends it; the next page waits its own')
  },
)

test(
  'a frame the gate counts when no update came takes the time it really took, not the last update’s bytes',
  { timeout: 5000 },
  async (t) => {
    const { s, installed, arrive, clock } = slowLink(t, ['p0', 'p1'], 40000)
    s.pacing.bandwidthFrame = s.gate.count
    s.pacing.bandwidthAt = clock.now
    s.pacing.share = 0
    arrive()
    await turns()
    s.gate.frame()
    clock.now += 1
    await turns()
    assert.equal(s.pacing.bandwidthFrame, s.gate.count, 'paced by the first page that asked')
    assert.equal(s.pacing.share, Math.floor(0.001 * 1048576), 'the millisecond of its frame')
    assert.deepEqual(installed, [], 'the link holds')
  },
)

test(
  'a limit of zero installs no streaming page but a root one, whole; a negative one gives no share, its clock still read',
  { timeout: 5000 },
  async (t) => {
    const { s, installed, arrive, pace } = slowLink(t, ['r/p0', 'a/p1'], 4096, (url) =>
      url.startsWith('r/'),
    )
    arrive()
    Object.assign(s.o.settings, { streamingBandwidthLimit: 0 })
    s.limits = limitsOf(s.o.settings)
    pace(0)
    s.gate.frame()
    pace(1000)
    await turns()
    assert.deepEqual(installed, ['r/p0'], 'the root page is not slowed, the other never comes')
    Object.assign(s.o.settings, { streamingBandwidthLimit: -1 })
    s.limits = limitsOf(s.o.settings)
    s.gate.frame()
    pace(1500)
    assert.deepEqual(
      [s.pacing.share, s.pacing.bandwidthAt],
      [0, 1500],
      'no limit: no share, the clock read',
    )
    // A limit set again has the real time of its first frame: 0.25 s at 1 MiB/s.
    Object.assign(s.o.settings, { streamingBandwidthLimit: 1 })
    s.limits = limitsOf(s.o.settings)
    s.gate.frame()
    pace(1750)
    assert.equal(s.pacing.share, 1048576 / 4)
    Object.assign(s.o.settings, { streamingBandwidthLimit: -1 })
    s.limits = limitsOf(s.o.settings)
    s.gate.frame()
    await s.pump
    assert.deepEqual(installed, ['r/p0', 'a/p1'], 'a negative limit waits for nothing')
  },
)

test('a page whose object went invalid counts as one of its frame’s installs, and its victim is given up all the same', async (t) => {
  const { s, failures, settle, installed, unloaded, held, unit } = startedOver(['a/p1', 'b/p2'])
  t.after(() => void (s.lost = new Error('end of the test')))
  Object.assign(s.o.settings, { streamingMaxInstallsPerFrame: 1 })
  s.limits = limitsOf(s.o.settings)
  // `a/p1` took the slot of a streaming page the pool still holds; its object is given up before it
  // installs: the slot is free, as the install frees it.
  held.add('b/p2')
  s.pending[0].victim = { unit: unit('b/p2'), address: 'b/p2', page: rec('b/p2', 0) }
  failures.record('a/p1', new Error('404'))
  settle.get('a/p1')!.done()
  settle.get('b/p2')!.done()
  await turns()
  assert.deepEqual(
    [installed, [...s.refused]],
    [[], [unit('a/p1')]],
    'skipped: the install it took',
  )
  assert.deepEqual(unloaded, ['b/p2'], 'the victim is given up, not kept')
  s.gate.frame()
  await turns()
  assert.deepEqual(installed, ['b/p2'], 'the next frame installs the next page')
})

test('the readbacks an update reads, the capture’s first, are lists the queue holds, written at each landing', () => {
  const s = { readFirst: null as GpuCut | null, readCuts: [] as GpuCut[], readAll: [] as GpuCut[] }
  const [capture, a, b] = [0, 1, 2].map((id) => ({ id }) as unknown as GpuCut)
  const read = freshCuts(s, { cuts: [a], first: capture })
  assert.deepEqual(read, [capture, a])
  assert.equal(freshCuts(s, { cuts: [a], first: capture }), undefined, 'the same: none read again')
  assert.equal(freshCuts(s, { cuts: [b, a], first: capture }), read, 'a landing: the same list')
  assert.deepEqual(read, [capture, b, a])
  const views = freshCuts(s, { cuts: [b], first: null })
  assert.deepEqual(views, [b])
  assert.equal(freshCuts(s, { cuts: [a], first: null }), views, 'no capture: the same list too')
  assert.deepEqual(views, [a])
})
