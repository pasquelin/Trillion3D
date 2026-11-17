import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../selection/types.ts'
import type { GpuCut } from '../../gpu/core/selection.ts'
import { REQUEST_PRIORITY_MAX } from '../dag/request/request.ts'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { createWebgpuPageTracking } from '../rows/page/pageTracking.ts'
import { createGroupClosure } from '../cut/groupClosure.ts'
import { createPageRequests } from './pageRequests.ts'
import { createUnitParents } from './queueHold.ts'
import { createCoverKeys } from './coverKeys.ts'
import {
  referenceRequests,
  requestFrames,
  requestWorld,
  type RequestFrame,
  type RequestWorld,
} from './pageRequests.fixture.ts'

/** The kept table and the rebuilt one over `world`, each update both taken: `check` reads them. */
function bothTables(world: RequestWorld) {
  const kept = createPageRequests(world.options()),
    rebuilt = referenceRequests(world.options())
  const take = ({ cuts, prefetch }: RequestFrame) => {
    if (prefetch) {
      kept.prefetch(prefetch.pages, prefetch.updates, prefetch.priority)
      rebuilt.prefetch(prefetch)
    }
    kept.take(cuts)
    rebuilt.take(cuts)
  }
  return { kept, rebuilt, take }
}

/** The streaming pages a table requests, in increasing order. */
const requestedOf = (table: { keys: ArrayLike<number>; count: number }) =>
  Array.from({ length: table.count }, (_, at) => table.keys[at]).sort((a, b) => a - b)

test('the generated world holds what the tables must meet: a loop of streaming pages, a cover, a page without bytes', () => {
  const world = requestWorld()
  const { parents } = world.options(),
    { units } = world.tracking
  const looped = (unit: number, path = new Set<number>()): boolean =>
    path.has(unit) || parents(unit).some((parent) => looped(parent, new Set([...path, unit])))
  const anyLoop = (w: RequestWorld) =>
    Array.from({ length: w.tracking.units.count }, (_, unit) => unit).some((unit) => looped(unit))
  assert.ok(anyLoop(world), 'a lift meets a streaming page it is in')
  assert.ok(units.count > 0 && world.coverHolders.holders.some((held) => held > 0), 'a cover')
  assert.ok(
    world.packed.some((rec) => rec.url === ''),
    'a record with no page',
  )
})

test('the kept requests name the streaming pages the table rebuilt from the whole cut does, frame by frame: the views’, a shadow descent’s, the imprints’, a capture’s, a truncated head, prefetches', () => {
  const world = requestWorld(),
    { kept, rebuilt, take } = bothTables(world)
  let before: number[] = [],
    moved = 0,
    prefetched = 0
  for (const [f, frame] of requestFrames(world, 300).entries()) {
    take(frame)
    // Every page a prefetch asks for is counted, since the requests were made (`prefetched`).
    prefetched += frame.prefetch?.pages.length ?? 0
    assert.equal(kept.counters.prefetched, prefetched, `frame ${f}: prefetched`)
    const requested = requestedOf(kept)
    assert.deepEqual(
      requested,
      [...rebuilt.keys].sort((a, b) => a - b),
      `frame ${f}: requested`,
    )
    for (let unit = 0; unit < world.tracking.units.count; unit++)
      assert.equal(kept.requested(unit), rebuilt.priorityOf(unit) > 0, `frame ${f}: unit ${unit}`)
    // Those no longer requested are named once, for the use order to move them.
    const left = [...kept.left.subarray(0, kept.leftCount)].sort((a, b) => a - b)
    const gone = before.filter((unit) => !requested.includes(unit))
    assert.deepEqual(left, gone, `frame ${f}: left`)
    moved += left.length
    before = requested
  }
  assert.ok(moved > 0, 'streaming pages stop being requested')
})

test('the dense walk gives every requested streaming page the priority the hashed table gives, when all are missing', () => {
  const world = requestWorld(),
    { kept, rebuilt, take } = bothTables(world)
  let lifted = 0
  for (const [f, frame] of requestFrames(world, 300).entries()) {
    take(frame)
    kept.prioritize(() => true)
    for (let at = 0; at < kept.count; at++) {
      const unit = kept.keys[at]
      assert.equal(kept.priorityOf(unit), rebuilt.priorityOf(unit), `frame ${f}: unit ${unit}`)
      if (rebuilt.priorityOf(unit) > REQUEST_PRIORITY_MAX) lifted++
    }
  }
  assert.ok(lifted > 0, 'priorities lifted past the largest a request gives')
})

test('the starts rank the missing streaming pages at the priorities the rebuilt table gives them, walked from the requests that reach one alone', () => {
  // Loops among the streaming pages' parents included: the walk keeps the order of the lifts.
  const world = requestWorld(),
    { kept, rebuilt, take } = bothTables(world)
  const random = mulberry32(3),
    resident = new Set<number>()
  let partial = 0,
    still = 0
  for (const [f, frame] of requestFrames(world, 300).entries()) {
    take(frame)
    // The pool holds most of what was requested; now and then everything.
    for (let at = 0; at < kept.count; at++)
      if (random() < (f % 13 === 0 ? 1 : 0.7)) resident.add(kept.keys[at])
    const missing = (unit: number) => !resident.has(unit)
    kept.prioritize(missing)
    const requests = frame.cuts.reduce((n, cut) => n + cut.result.requests.count, 0)
    const { walkedRequests } = kept.counters
    for (let at = 0; at < kept.count; at++) {
      const unit = kept.keys[at]
      if (missing(unit))
        assert.equal(kept.priorityOf(unit), rebuilt.priorityOf(unit), `frame ${f}: unit ${unit}`)
    }
    // Each missing page started by the record that first noted it, in the order first noted: the
    // rebuilt table's, so the pages taken on and the ties are its own.
    const ranked = Array.from({ length: kept.rankedCount }, (_, at) => at).filter((at) =>
      missing(kept.rankedKeys[at]),
    )
    const first = rebuilt.keys.flatMap((unit, at) => (missing(unit) ? [at] : []))
    assert.deepEqual(
      ranked.map((at) => [kept.rankedKeys[at], kept.recordAt(at)]),
      first.map((at) => [rebuilt.keys[at], rebuilt.recordAt(at)]),
      `frame ${f}: records`,
    )
    if (!requestedOf(kept).some(missing)) {
      assert.equal(walkedRequests, 0, `frame ${f}: none missing, none walked`)
      still++
    } else if (walkedRequests < requests) partial++
    if (f % 17 === 0) resident.clear()
  }
  assert.ok(partial > 0 && still > 0, 'some updates walk part of their requests, some none')
})

test('a request naming pages of two streaming pages gives the second its priority, walked for it alone', () => {
  const world = requestWorld(),
    { kept, rebuilt, take } = bothTables(world)
  // Every leaf of the second primitive's first placement asked at 10, its two roots at 1000.
  const pages = world.roots[1].pages,
    base = world.placement.baseOfRoot[1],
    top = maxOf(pages.map((rec) => rec.level ?? 0)),
    root = pages.findIndex((rec) => rec.level === top)
  assert.equal(pages[root + 1].level, top, 'two roots side by side')
  const leaves = pages.flatMap((rec, at) => (rec.level === 0 ? [base + at] : []))
  const asks = [
    {
      ...{ pages: leaves, counts: leaves.map(() => 1), priorities: leaves.map(() => 10) },
      count: leaves.length,
    },
    { pages: [base + root], counts: [2], priorities: [1000], count: 1 },
  ]
  take({
    cuts: asks.map((requests) => ({ result: { requests } }) as unknown as GpuCut),
    repeated: false,
  })
  const second = world.tracking.units.of(world.tracking.keyOf(pages[root + 1]))
  kept.prioritize((unit) => unit === second)
  assert.equal(rebuilt.priorityOf(second), 1000)
  assert.equal(kept.priorityOf(second), 1000)
})

test('an update asked for thousands of pages sorts them with no native sort, and requests what the rebuilt table does', () => {
  const world = requestWorld(),
    { kept, rebuilt, take } = bothTables(world)
  // 6 000 requests, every packed page named again and again, in an order no sort gave.
  const named = 6000,
    pages = Array.from({ length: named }, (_, at) => (at * 7919) % world.packed.length)
  const requests = {
    ...{ pages, counts: pages.map(() => 1), priorities: pages.map((_, at) => 1 + (at % 4096)) },
    count: named,
  }
  const typedArrays = Object.getPrototypeOf(Uint32Array.prototype) as { sort: () => unknown }
  const sort = typedArrays.sort
  let sorts = 0
  typedArrays.sort = function (this: unknown, ...order: unknown[]) {
    sorts++
    return sort.apply(this, order as [])
  }
  try {
    take({ cuts: [{ result: { requests } } as unknown as GpuCut], repeated: false })
  } finally {
    typedArrays.sort = sort
  }
  assert.equal(sorts, 0, 'the asked pages sorted by the readbacks’ radix sort, in place')
  assert.deepEqual(
    requestedOf(kept),
    [...rebuilt.keys].sort((a, b) => a - b),
  )
})

test('a page that joins the root cover stops being a request, and is one again once it leaves', () => {
  const world = requestWorld(),
    { kept, rebuilt, take } = bothTables(world)
  const frames = requestFrames(world, 120)
  const moving = world.packed.filter((rec, at) => at % 9 === 0 && rec.url !== '')
  let dropped = 0
  for (const [f, frame] of frames.entries()) {
    if (f === 40 || f === 80) for (const rec of moving) world.holdCover(rec, f === 40)
    take(frame)
    const requested = requestedOf(kept)
    assert.deepEqual(
      requested,
      [...rebuilt.keys].sort((a, b) => a - b),
      `frame ${f}: requested`,
    )
    if (f === 40) dropped = kept.leftCount
  }
  assert.ok(dropped > 0, 'the pages the cover took left the requests')
})

// A record let go for good (`PageRec.left`) is drawn by no view: a readback cut before it left
// names it a few frames more, and its page, out of the streamer's catalogue, was started for nothing
// — its read refused, a live page unloaded in its stead, the unit refused for good.
test('a page whose record was let go for good is no request', () => {
  const world = requestWorld(),
    kept = createPageRequests(world.options())
  for (const rec of world.packed) rec.left = true
  for (const frame of requestFrames(world, 20)) kept.take(frame.cuts)
  assert.deepEqual(requestedOf(kept), [])
})

test('a streaming page a source numbers after the table holds its arrays is requested as the first ones are', () => {
  const rec = (url: string) => ({ url, level: 0 }) as unknown as PageRec
  const first = [rec('a'), rec('b')],
    later = [rec('c'), rec('d')],
    packed = [...first, ...later]
  const tracking = createWebgpuPageTracking(first)
  const placement = { baseOfRoot: new Int32Array(0), packedCount: 0 }
  const requests = createPageRequests({
    ...{ packedPages: packed, keyOf: tracking.keyOf, units: tracking.units },
    ...{ parents: () => [], covers: () => false, coverHolders: createCoverKeys(8) },
    filed: () => tracking.filed,
    ...{ followCover() {}, roots: [], placement, rankOf: () => -1 },
    closure: createGroupClosure([], placement, packed),
  })
  const cut = (pages: number[]) =>
    ({
      result: {
        requests: {
          ...{ pages, counts: pages.map(() => 1), priorities: pages.map((p) => 10 + p) },
          count: pages.length,
        },
      },
    }) as unknown as GpuCut
  requests.take([cut([0, 1])])
  tracking.append(later)
  requests.take([cut([1, 3])])
  requests.prioritize(() => true)
  const unit = (page: PageRec) => tracking.units.of(tracking.keyOf(page))
  assert.deepEqual(
    packed.map((page) => requests.priorityOf(unit(page))),
    [0, 11, 0, 13],
    'the later one at its priority, the one left out of the update at none',
  )
  assert.deepEqual(requestedOf(requests), [unit(packed[1]), unit(packed[3])])
})

test('a page a source files into a requested streaming page brings what it depends on into the requests, though no request moved', () => {
  const rec = (url: string, streamUrl: string) =>
    ({ url, streamUrl, level: 0 }) as unknown as PageRec
  const a = rec('a', 'u'),
    c = rec('c', 'w'),
    b = rec('b', 'u')
  const tracking = createWebgpuPageTracking([a, c])
  const placement = { baseOfRoot: new Int32Array(0), packedCount: 0 }
  const packed = [a, c, b]
  const requests = createPageRequests({
    ...{ packedPages: packed, keyOf: tracking.keyOf, units: tracking.units },
    parents: createUnitParents((page) => (page === b ? [c] : []), tracking),
    ...{ covers: () => false, coverHolders: createCoverKeys(8), filed: () => tracking.filed },
    ...{ followCover() {}, roots: [], placement, rankOf: () => -1 },
    closure: createGroupClosure([], placement, packed),
  })
  const cut = {
    result: { requests: { pages: [0], counts: [1], priorities: [5], count: 1 } },
  } as unknown as GpuCut
  const unit = (page: PageRec) => tracking.units.of(tracking.keyOf(page))
  requests.take([cut])
  assert.deepEqual(requestedOf(requests), [unit(a)])
  tracking.append([b])
  requests.take([cut])
  assert.deepEqual(
    requestedOf(requests),
    [unit(a), unit(c)].sort((x, y) => x - y),
    'b’s parent too',
  )
})
