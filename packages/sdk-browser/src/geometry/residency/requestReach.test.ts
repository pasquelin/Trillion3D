// The reach of the requests (`requestReach.ts`) when a coarse streaming page no cover holds is
// missing: its work follows the requests' closure, never the primitive's DAG below it. Work is
// counted — the reads of what the options hand the requests, the requests walked —, never timed:
// a figure of the wall clock follows the machine's load, not the code.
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
 *  level the cover; the catalogue keys its reads count (`keys`), and every read of its options
 *  (`all`): keys, covers, streaming pages, parents, ranks. */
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
  const read = { keys: 0, all: 0 }
  const counted =
    <A extends unknown[], R>(f: (...args: A) => R) =>
    (...args: A) => (read.all++, f(...args))
  const { units } = tracking
  const options = () => ({
    ...{ packedPages: records, coverHolders: cover, rankOf: counted(rankOf), roots },
    units: Object.assign(Object.create(units) as typeof units, {
      of: counted(units.of.bind(units)),
      keys: counted(units.keys.bind(units)),
      records: counted(units.records.bind(units)),
    }),
    keyOf: counted((rec: PageRec) => (read.keys++, tracking.keyOf(rec))),
    parents: counted(createUnitParents(createPageParents(roots, placement, rankOf), tracking)),
    ...{ covers: counted((key: number) => cover[key] > 0), keyCount: () => tracking.keyCount },
    ...{ followCover() {}, placement, closure: createGroupClosure(roots, placement, records) },
  })
  return { records, tracking, options, read }
}

/** One leaf group in `spread` asked, across the whole DAG; missing, a streaming page of the coarsest
 *  level of 64 pages, a few of the leaves under it: the keys `prioritize` reads, all its reads of
 *  the options, and the reads the table rebuilt from the whole cut makes taking that cut. */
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
  w.read.keys = w.read.all = 0
  requests.prioritize(missing)
  const reads = w.read.keys,
    readsAll = w.read.all,
    walked = requests.counters.walkedRequests
  const rebuilt = referenceRequests(w.options())
  w.read.all = 0
  rebuilt.take([cut])
  return {
    ...{ reads, readsAll, walked, asked: asked.length, requested: requests.count },
    rebuiltReads: w.read.all,
  }
}

test('a missing coarse streaming page is reached through the requests’ closure alone: its work follows the requests, not the DAG below it, and is less than the rebuilt table’s', () => {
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
  assert.ok(
    large.readsAll <= large.rebuiltReads,
    `prioritize reads the options ${large.readsAll} times, the table rebuilt from the whole cut ${large.rebuiltReads}`,
  )
})
