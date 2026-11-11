// The reach of the requests (`requestReach.ts`) when a coarse streaming page no cover holds is
// missing: its work follows the requests' closure, never the primitive's DAG below it.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec, ClusterRoot } from '../selection/types.ts'
import type { GpuCut } from '../../gpu/core/selection.ts'
import { ruleDag } from '../cut/cutRule.fixture.ts'
import { createGroupClosure } from '../cut/groupClosure.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { createPageParents } from '../selection/pageParents.ts'
import { createWebgpuPageTracking } from '../rows/page/pageTracking.ts'
import { createUnitParents } from './queueHold.ts'
import { createPageRequests } from './pageRequests.ts'
import { referenceRequests } from './pageRequests.fixture.ts'

/** A DAG of `leaves` leaves, one placement, streaming pages of eight ranks running, its coarsest
 *  level the cover; the catalogue keys its reads count (`calls`). */
function world(leaves: number) {
  const dag = ruleDag(leaves)
  const top = maxOf(dag.pages.map((page) => page.level))
  const records = dag.pages.map(
    (page, rank) =>
      ({
        ...page,
        url: `p/${page.url}`,
        streamUrl: page.level === top ? 'top' : `u${Math.floor(rank / 8)}`,
      }) as unknown as PageRec,
  )
  const roots = [
    { world: dag.world, structure: dag.structure, pages: records },
  ] as unknown as ClusterRoot<PageRec>[]
  const placement = { baseOfRoot: new Int32Array([0]), packedCount: records.length }
  const tracking = createWebgpuPageTracking(records)
  const firstRank = new Map(records.map((rec, at) => [rec, at]))
  const rankOf = (rec: PageRec) => firstRank.get(rec) ?? -1
  const cover = new Uint8Array(tracking.keyCount)
  for (const rec of records) if (rec.level === top) cover[tracking.keyOf(rec)] = 1
  const read = { calls: 0 }
  const options = () => ({
    ...{ packedPages: records, units: tracking.units, coverHolders: cover, rankOf, roots },
    keyOf: (rec: PageRec) => (read.calls++, tracking.keyOf(rec)),
    parents: createUnitParents(createPageParents(roots, placement, rankOf), tracking),
    ...{ covers: (key: number) => cover[key] > 0, keyCount: () => tracking.keyCount },
    ...{ followCover() {}, placement, closure: createGroupClosure(roots, placement, records) },
  })
  return { records, tracking, options, read }
}

/** The fastest of fifteen batches' mean ms of each of `runs`, `times` runs a batch, the runs'
 *  batches taken in turn: a machine's load or a collection the world's making left to do only
 *  slows the batches it lands in, so the fastest is the work's own time, and each run meets the
 *  same load. */
function fastestMs(runs: readonly (() => void)[], times: number) {
  const fastest = runs.map(() => Infinity)
  for (let batch = 0; batch < 15; batch++)
    runs.forEach((run, at) => {
      const start = performance.now()
      for (let i = 0; i < times; i++) run()
      fastest[at] = Math.min(fastest[at], (performance.now() - start) / times)
    })
  return fastest
}

/** One leaf group in `spread` asked, across the whole DAG; missing, a streaming page of the coarsest
 *  level of 64 pages, a few of the leaves under it: the keys `prioritize` reads, and `times()` its
 *  time and the time of the table rebuilt from the whole cut. */
function reach(leaves: number, spread: number) {
  const w = world(leaves),
    requests = createPageRequests(w.options())
  const groups = new Map<unknown, [number, number]>()
  w.records.forEach((rec, at) => {
    if (rec.level !== 0) return
    const run = groups.get(rec.group)
    if (run) run[1]++
    else groups.set(rec.group, [at, 1])
  })
  const asked = [...groups.values()].filter((_, at) => at % spread === 0)
  const cut = {
    result: {
      requests: {
        pages: asked.map(([page]) => page),
        counts: asked.map(([, count]) => count),
        priorities: asked.map((_, at) => 1 + (at % 97)),
        count: asked.length,
      },
    },
  } as unknown as GpuCut
  requests.take([cut])
  // The coarsest level of 64 pages at least; a streaming page well inside it.
  const atLevel = (level: number) => w.records.filter((rec) => rec.level === level)
  let level = maxOf(w.records.map((rec) => rec.level ?? 0))
  while (atLevel(level).length < 64) level--
  const coarse = w.tracking.units.of(w.tracking.keyOf(atLevel(level)[16]))
  const missing = (unit: number) => unit === coarse
  requests.prioritize(missing)
  w.read.calls = 0
  requests.prioritize(missing)
  const reads = w.read.calls,
    walked = requests.counters.walkedRequests
  const rebuilt = referenceRequests(w.options())
  return {
    reads,
    walked,
    asked: asked.length,
    requested: requests.count,
    times: () => {
      const [ms, rebuildMs] = fastestMs(
        [() => requests.prioritize(missing), () => rebuilt.take([cut])],
        20,
      )
      return { ms, rebuildMs }
    },
  }
}

test('a missing coarse streaming page is reached through the requests’ closure alone: work and time follow the requests, not the DAG below it', () => {
  const small = reach(512, 2),
    large = reach(32768, 128)
  assert.ok(
    large.walked > 0 && large.walked * 2 < large.asked,
    `walked ${large.walked} of ${large.asked}`,
  )
  // The closure deepens with the DAG, so the requests grow a little: the keys read follow them.
  const perPage = (r: typeof small) => r.reads / r.requested
  assert.ok(
    perPage(large) <= perPage(small) * 1.5,
    `keys read: ${small.reads} for ${small.requested} streaming pages → ${large.reads} for ${large.requested}`,
  )
  const { ms, rebuildMs } = large.times()
  assert.ok(
    ms <= rebuildMs,
    `prioritize ${ms.toFixed(4)} ms, the rebuild ${rebuildMs.toFixed(4)} ms`,
  )
})
