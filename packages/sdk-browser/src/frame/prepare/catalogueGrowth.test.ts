// Pages joining a catalogue the session holds: what the open's tables take follows the pages added,
// never the pages held — counted on a catalogue of 100, then of 20 000 primitives.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec, ClusterRoot } from '../../geometry/selection/types.ts'
import { createWebgpuPageTracking } from '../../geometry/rows/page/pageTracking.ts'
import { describePageSlots, forgetPageSlots } from '../../geometry/rows/page/pageSlots.ts'
import {
  indexPageRequests,
  pageRequestUrl,
  RequestStamps,
} from '../../geometry/selection/requests.ts'
import { createHostRankDelta } from '../../geometry/streaming/hostRanks.ts'
import { createGivenIds } from '../../geometry/residency/givenIds.ts'
import { arenaList, countBundleReads } from '../../geometry/streaming/hostRanks.fixture.ts'
import { createRootTally, rootCoverOf, rootRegionOf } from './rootCover.ts'
import { catalogueRefusal, growCatalogue } from './catalogueGrowth.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { giveBackRequests } from '../../placement/ranks/compactKeys.ts'

const PER = 3
/** A primitive of `PER` pages, each with its geometry page; `at` makes the addresses its own. */
function primitive(at: number): PageRec[] {
  return Array.from(
    { length: PER },
    (_, k) =>
      ({
        url: `p${at}/${k}`,
        triangles: 100,
        indexBytes: 1200,
        level: 0,
        parentError: null,
        geometryPage: {
          ...{ url: `g${at}/${k}`, bytes: 300 + 4 * k, indexCount: 300 },
          ...{ residentBytes: 400 + 4 * k, residentOffset: 0 },
        },
      }) as unknown as PageRec,
  )
}
const rootOf = (pages: PageRec[]) => ({ pages }) as unknown as ClusterRoot<PageRec>

/** A catalogue opened on `held` primitives, its map reads counted. */
function session(held: number) {
  const roots = Array.from({ length: held }, (_, i) => rootOf(primitive(i)))
  const allPages = roots.flatMap((root) => root.pages)
  const requests = indexPageRequests(allPages)
  const reads = { count: 0 }
  for (const method of ['get', 'set', 'has'] as const) {
    const original = requests[method].bind(requests) as (...args: unknown[]) => unknown
    ;(requests as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => (
      reads.count++,
      original(...args)
    )
  }
  const requestUrls = [...requests.keys()]
  const tracking = createWebgpuPageTracking(allPages)
  const census = describePageSlots(allPages)
  const cover = rootCoverOf(roots, tracking)
  const hostRanks = createHostRankDelta(requestUrls.length, requestUrls, allPages)
  // The packed pages are the records themselves, in catalogue order.
  hostRanks.place(allPages, (packed) => allPages[packed], cover.bootstrap)
  const setup = {
    ...{ allPages, requests, requestUrls, tracking, census },
    ...cover,
    requestStamps: new RequestStamps(requestUrls.length),
    requestsGiven: createGivenIds(),
    hostRanks,
    byUrl: new Map<string, PageRec[]>(),
    sourceBytes: new Map<string, Uint8Array>(),
    pageBytes: census.pageBytes,
    rootRegion: rootRegionOf(census, cover.coverUrls, cover.rootUrls),
    rootTally: createRootTally(census, cover.coverUrls, cover.rootUrls),
    geometryShape: {
      ...{ uniquePages: census.unitWidths.size, homeBytes: 0, rootPages: 0, pageBytes: 0 },
    },
  }
  // No census yet: the records the growth brings are counted by none (`ShadeCensus.count`). No page
  // was given up.
  const services = { residency: { refused: () => false } }
  const rt = { setup, services, vis: {}, gpu: {} } as unknown as WebgpuPagesRuntime
  return { setup, rt, reads }
}

for (const held of [100, 20_000]) {
  test(`${held} primitives held: the tables take the pages added, and nothing else`, () => {
    const { setup, rt, reads } = session(held)
    const keys = setup.tracking.pageCatalog.length
    for (const added of [1, 100]) {
      const roots = Array.from({ length: added }, (_, i) =>
        rootOf(primitive(1_000_000 + added * 1000 + i)),
      )
      const pages = roots.flatMap((root) => root.pages)
      assert.equal(catalogueRefusal(rt, pages), undefined)
      const before = {
        keys: setup.tracking.pageCatalog.length,
        urls: setup.requestUrls.length,
        cover: setup.coverUrls.size,
        read: reads.count,
      }
      const { grown, cover } = growCatalogue(rt, { allPages: pages, roots })
      assert.equal(setup.tracking.pageCatalog.length - before.keys, added * PER)
      assert.equal(setup.requestUrls.length - before.urls, added * PER)
      assert.equal(setup.coverUrls.size - before.cover, added * PER, 'the cover takes the roots')
      assert.equal(cover.length, added * PER)
      assert.equal(grown.widths.size, added * PER)
      assert.equal(reads.count - before.read, 2 * added * PER, 'two reads of the rank map a page')
      assert.equal(
        setup.bootstrapKey.holders.length,
        setup.tracking.keyCount,
        'the cover table follows',
      )
      assert.equal(setup.hostRanks.hold().urls, setup.requestUrls)
    }
    assert.ok(setup.tracking.pageCatalog.length > keys)
  })
}

test('a page past what a visibility identifier addresses is refused by name, with its corners', () => {
  const { rt } = session(2)
  const [wide] = primitive(9)
  ;(wide.geometryPage as { indexCount: number }).indexCount = 4000
  assert.match(
    catalogueRefusal(rt, [wide])!,
    /^a page wider than a visibility identifier addresses \(g9\/0: 4000 corners, 768 at most\)$/,
  )
  assert.equal(catalogueRefusal(rt, [primitive(10)[0]]), undefined)
})

test('a page wider than the draw batches, within what an identifier addresses, is taken, the batches grown to it', () => {
  const { setup, rt } = session(2)
  const pages = primitive(11)
  ;(pages[0].geometryPage as { indexCount: number }).indexCount = 600
  assert.equal(catalogueRefusal(rt, pages), undefined, 'past a DAG cluster’s 384 corners: taken')
  growCatalogue(rt, { allPages: pages, roots: [rootOf(pages)] })
  assert.equal(setup.census.maxCorners, 600, 'the widest page the batches are drawn for')
})

test('a page read as floats joins the catalogue by its index bytes, as a quantized one does', () => {
  const { setup, rt } = session(2)
  const pages = primitive(10)
  for (const page of pages) delete (page as { geometryPage?: unknown }).geometryPage
  assert.equal(catalogueRefusal(rt, pages), undefined)
  const { grown } = growCatalogue(rt, { allPages: pages, roots: [rootOf(pages)] })
  assert.equal(grown.widths.size, PER)
  assert.equal(grown.widths.get(pages[0].url), 1200, 'its slot holds its index page')
  assert.equal(setup.census.homes.get(pages[0].url), 1200)
})

test('a page deeper than those held is taken; a record that is no page takes no slot', () => {
  const { rt } = session(2)
  const pages = primitive(10)
  pages[1].level = 12
  // A world record no mesh wears: no address, no bytes.
  const none = { url: '', triangles: 4, indexBytes: 0, level: 3, parentError: null } as PageRec
  assert.equal(catalogueRefusal(rt, [...pages, none]), undefined, 'no refusal for the depth')
  const { grown } = growCatalogue(rt, { allPages: [...pages, none], roots: [rootOf(pages)] })
  assert.equal(grown.widths.size, PER, 'the pages alone are laid out: no slot of no bytes')
  assert.ok([...grown.widths.values()].every((width) => width > 0))
})

test('the records a growth brings are tabled: a moved frame reads none of their bundles', () => {
  const { setup, rt } = session(2)
  const pages = primitive(10)
  growCatalogue(rt, { allPages: pages, roots: [rootOf(pages)] })
  // The grown cut's adoption lays the new packed pages out (`adoptGrownCut`).
  setup.hostRanks.layOut()
  const reads = countBundleReads(pages)
  const added = pages.map((page) => setup.allPages.indexOf(page))
  const { heldCount } = setup.hostRanks.retain(arenaList([]), arenaList(added))
  assert.ok(heldCount >= pages.length, 'the frame keeps the ranks added')
  assert.equal(reads.count, 0)
})

// Behaviour: the request ranks a compaction gives back (`giveBackRequests`) and a growth ranks
// another request at are tabled for that request's bundles — where the old request's entry met them
// and lost its entry for good: those pages closed from their own lists every frame, every packed
// page laid out again. Mutant: the ranks not left vacant in the host's table, red.
test('the request ranks a compaction gives back are tabled again for the requests that take them', () => {
  const { setup, rt } = session(1)
  const first = setup.allPages.slice()
  const bundled = (at: number, bundle: PageRec) => {
    const pages = primitive(at)
    for (const page of pages) page.dependencies = [bundle]
    growCatalogue(rt, { allPages: pages, roots: [rootOf(pages)] })
    return pages
  }
  // A primitive installed after the first one's first page, let go: the catalogue holds the first
  // one's pages alone, and the compaction gives the requests no record names back.
  const left = bundled(1, first[0])
  setup.allPages.length = first.length
  giveBackRequests(rt, new Set(first.map(pageRequestUrl)))
  setup.hostRanks.layOut(true)
  // Another one takes the ranks again, installed after the first one's second page.
  const taken = bundled(2, first[1])
  const ranks = (pages: readonly PageRec[]) => pages.map((page) => page.requestIndex)
  assert.deepEqual(ranks(taken), ranks(left), 'the ranks given back are taken again')
  // Laid out whole, as the next compaction lays the pages out: tabled, none is closed from its own.
  const reads = countBundleReads(taken)
  setup.hostRanks.layOut(true)
  assert.equal(reads.count, 0)
})

/** The tables of `census` that name addresses and streaming pages. */
const named = (census: ReturnType<typeof describePageSlots>) =>
  [census.units, census.homes, census.geometryUrls, census.unitWidths, census.unitCounts].map(
    (table) => [...table],
  )

// Behaviour: the records a session let go leave the census as describing the others alone made it —
// each address, and a streaming page once none of its addresses stays —, the streaming pages gone
// told. Mutant: a streaming page's count not lowered keeps the bundle both its addresses left.
test('the records let go leave the census as describing the others alone made it', () => {
  const bundled = (url: string, offset: number) =>
    ({
      ...{ url, triangles: 10, indexBytes: 120, level: 0, parentError: null },
      ...{ streamUrl: 'bundle', streamOffset: offset },
    }) as unknown as PageRec
  const a = bundled('a', 0),
    b = bundled('b', 120),
    others = primitive(0)
  const census = describePageSlots([...others, a, b])
  assert.deepEqual(forgetPageSlots(census, [a]), [], 'the bundle keeps b')
  assert.deepEqual(forgetPageSlots(census, [b, a]), ['bundle'], 'b gone, the bundle with it')
  assert.deepEqual(named(census), named(describePageSlots(others)))
})
