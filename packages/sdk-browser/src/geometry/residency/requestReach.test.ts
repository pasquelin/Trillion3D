// The reach of the requests (`requestReach.ts`) when a coarse streaming page no cover holds is
// missing: its work follows the requests' closure, never the primitive's DAG below it. Work is
// counted — the reads of what the options hand the requests, the requests walked —, never timed:
// a figure of the wall clock follows the machine's load, not the code. A group of no member — the
// world DAG's over an HLOD actor's roots, an assembly's over its instances' roots — is no
// request's closure: the walk down stops above it.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec, ClusterRoot } from '../selection/types.ts'
import type { GpuCut } from '../../gpu/core/selection.ts'
import { ruleDag } from '../cut/cutRule.fixture.ts'
import { createGroupClosure } from '../cut/groupClosure.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { createPageParents } from '../selection/pageParents.ts'
import { structureIndex } from '../selection/structure.ts'
import { createWebgpuPageTracking } from '../rows/page/pageTracking.ts'
import { worldBinary, worldRootsDag } from '../hlod/worldRootsPages.fixture.ts'
import { worldRootDag } from '../hlod/worldHlod.ts'
import { worldRootPages } from '../hlod/worldRootPages.ts'
import { worldSelectionRoots } from '../hlod/worldRecords.ts'
import { sourceSurface } from '../pages/surface.ts'
import { drawSourceOf } from '../selection/drawSource.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { IDENTITY_WORLD } from '../../session/host/matrixElements.ts'
import { createUnitParents } from './queueHold.ts'
import { createCoverKeys } from './coverKeys.ts'
import { createPageRequests } from './pageRequests.ts'
import { referenceRequests } from './pageRequests.fixture.ts'

/** A DAG of `leaves` leaves, one placement, streaming pages of eight ranks running, its coarsest
 *  level the cover (`placed`). */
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
  const root = { world: dag.world, structure: dag.structure, pages: records }
  return placed(root as unknown as ClusterRoot<PageRec>, (rec) => rec.level === top)
}

/** `root` placed once, the records `covered` names the cover; the catalogue keys its reads
 *  count (`keys`), and every read of its options (`all`): keys, covers, streaming pages, parents,
 *  ranks. */
function placed(root: ClusterRoot<PageRec>, covered: (rec: PageRec) => boolean) {
  const records = root.pages,
    roots = [root]
  const placement = { baseOfRoot: new Int32Array([0]), packedCount: records.length }
  const tracking = createWebgpuPageTracking(records)
  const firstRank = new Map(records.map((rec, at) => [rec, at]))
  const rankOf = (rec: PageRec) => firstRank.get(rec) ?? -1
  const cover = createCoverKeys(tracking.keyCount)
  for (const rec of records) if (covered(rec)) cover.holders[tracking.keyOf(rec)] = 1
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
    ...{ covers: counted((key: number) => cover.holders[key] > 0), filed: () => tracking.filed },
    ...{ followCover() {}, placement, closure: createGroupClosure(roots, placement, records) },
  })
  return { root, records, tracking, options, read }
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

/** The cook's world of three HLOD 0 cells (`worldRootsDag`) whose actors are built without a
 *  cluster DAG — a merged mesh, the default; long-district's world DAG has no group at all —: every
 *  cluster a root, so each cell's two roots wearing a page are joined into one group of no member,
 *  behind every other (`../hlod/worldHlod.ts`, `cellTopGroups`). Its records as the cut packs them;
 *  no cell holds its root pages, the cover none. */
function mergedActors() {
  const cooked = worldRootsDag()
  const clusters = cooked.clusters.map((cluster) => ({
    ...cluster,
    parentError: null,
    parentSphere: null,
  }))
  const dag = worldRootDag(
    { clusters, groups: [], culling: cooked.culling, ...worldBinary() },
    worldRootPages,
  )!
  const surface = sourceSurface(drawSourceOf(G.triangleMesh(G.standardSurface())))
  const [root] = worldSelectionRoots(dag, [surface], 0)
  return placed(root, () => false)
}

/** An assembly's DAG (`docs/compiler/assemblies.md`): a root replacing its two clusters of level 1,
 *  those the outputs of a group over its instances' roots alone — no member of its own
 *  (`../cut/links.ts`, `finerGroup`), the structure's last —; two roots beside. Each in a
 *  streaming page of its own, the level 1 clusters in one; no cover. */
function assembly() {
  const page = (url: string, unit: string, group?: number) =>
    ({ url, streamUrl: unit, group }) as unknown as PageRec
  const pages = [
    page('top', 'top'),
    page('a1', 'a', 0),
    page('a2', 'a', 0),
    page('d', 'd'),
    page('e', 'e'),
  ]
  const sphere = [0, 0, 0, 1]
  const groups = [
    { level: 1, error: 0.2, sphere, children: [1, 2], outputs: [0] },
    { level: 0, error: 0.1, sphere, children: [], outputs: [1, 2] },
  ]
  const structure = structureIndex({ version: 1, roots: [0, 3, 4], groups } as never, 5)
  const root = { world: IDENTITY_WORLD, structure, pages }
  return placed(root as unknown as ClusterRoot<PageRec>, () => false)
}

/** The requests `asks` of `w` — a packed page, the pages it names, its priority — taken, then
 *  prioritized with the streaming page of `rec` alone missing; the table rebuilt from the whole cut
 *  beside, taking them. */
function missingOne(w: ReturnType<typeof placed>, asks: readonly number[][], rec: PageRec) {
  const cut = {
    result: {
      requests: {
        pages: asks.map(([page]) => page),
        counts: asks.map(([, count]) => count),
        priorities: asks.map(([, , priority]) => priority),
        count: asks.length,
      },
    },
  } as unknown as GpuCut
  const requests = createPageRequests(w.options()),
    rebuilt = referenceRequests(w.options()),
    unit = w.tracking.units.of(w.tracking.keyOf(rec))
  requests.take([cut])
  rebuilt.take([cut])
  requests.prioritize((missing) => missing === unit)
  return { requests, rebuilt, unit }
}

test('a missing root of an HLOD actor built without a cluster DAG is reached by the request naming it: the group its cell joins its roots in holds no member, no request reaches a page through it', () => {
  const w = mergedActors(),
    structure = w.root.structure!
  assert.equal(structure.groupCount, 3, "a group a cell, over the cell's two roots")
  assert.equal(structure.childOffsets[3], 0, 'none holds a member')
  // Every page asked alone, at ten above its rank. Cell 0's HLOD 1 root, alone in its root page,
  // is missing: one of the four streaming pages requested, so the reach walks.
  const asks = w.records.map((_, at) => [at, 1, 10 + at])
  const { requests, rebuilt, unit } = missingOne(w, asks, w.records[3])
  assert.equal(requests.count, 4)
  assert.equal(requests.counters.walkedRequests, 1, 'the request naming it')
  assert.equal(requests.rankedCount, 1)
  assert.equal(requests.recordAt(0), w.records[3])
  assert.equal(requests.priorityOf(unit), 13)
  assert.equal(requests.priorityOf(unit), rebuilt.priorityOf(unit))
})

test('the walk down from a missing page stops above a group of no member — an assembly’s over its instances’ roots —: the requests reaching the page are those the rebuilt table walks', () => {
  const w = assembly()
  // The level 1 clusters asked together, and the two roots: `top` is missing, and `a` lifts it.
  const asks = [
    [1, 2, 20],
    [3, 1, 5],
    [4, 1, 6],
  ]
  const { requests, rebuilt, unit } = missingOne(w, asks, w.records[0])
  assert.equal(requests.count, 4)
  assert.equal(requests.counters.walkedRequests, 1, 'the level 1 clusters’ request')
  assert.equal(requests.priorityOf(unit), 21, 'one above the clusters it replaces')
  assert.equal(requests.priorityOf(unit), rebuilt.priorityOf(unit))
})
