import type { PageRec } from '../../selection/types.ts'
import { createDenseKeySet } from '../../cut/adoption/denseKeys.ts'
import { pageAddress } from './pageSlots.ts'
import { createPageUnits } from '../../residency/pageUnits.ts'
import { createGivenIds } from '../../residency/givenIds.ts'

/** Addresses a trace sample names, at most, whatever the size of the described set. */
const TRACE_SAMPLE = 16
/** A record list as a sample reads it: the catalogue holds empty slots. */
type PageList = ArrayLike<PageRec | undefined>

/** The pages a session tracks (`createWebgpuPageTracking`). */
export type WebgpuPageTracking = ReturnType<typeof createWebgpuPageTracking>

/** What a compaction of the catalogue tells the tracking (`giveBack`): the addresses a record still
 *  names — the one that stays of each, a record let go for good where none does —, and whether the
 *  residency holds nothing of a key at its address, nor of its streaming page; `gone`, told each
 *  streaming page given back. */
export type GiveBack = {
  named: ReadonlyMap<string, PageRec>
  idle: (key: number, address: string) => boolean
  gone: (unit: number) => void
}

/** The catalogue's keys: an address's (`pageCatalogIds`), its address (`pageCatalog`, `''` for a
 *  key given back), its streaming page (`units`), the keys given back, and the addresses numbered in
 *  all. */
type Keys = {
  pageCatalog: string[]
  pageCatalogIds: Map<string, number>
  units: ReturnType<typeof createPageUnits>
  given: ReturnType<typeof createGivenIds>
  filed: number
}

/** Numbers the addresses of `pages` `k` does not hold yet — a key given back first, else behind
 *  those it holds —, each filed in its streaming page: the open's records, then the records of a
 *  source added to the session (`addPlacements`). */
function appendKeys(k: Keys, pages: readonly PageRec[]) {
  const { pageCatalog, pageCatalogIds } = k
  for (const page of pages) {
    const address = pageAddress(page)
    let key = pageCatalogIds.get(address)
    if (key === undefined) {
      key = k.given.take(pageCatalog.length)
      pageCatalog[key] = address
      pageCatalogIds.set(address, key)
      k.units.file(key, page)
      k.filed++
    }
    page.keyIndex = key
  }
}

/**
 * The catalogue at a compaction (`../../../placement/ranks/compactKeys.ts`), once it left the
 * records let go for good: each key whose address no record names any more and the residency holds
 * nothing of (`GiveBack.idle`, else it stays till a later compaction) leaves its streaming page and
 * gives its number back, and a streaming page none of whose keys stays gives its own; a key that
 * stays whose record was let go is filed under the one that stays (`PageUnits.keep`). The keys given
 * back at the end of the catalogue are dropped. O(keys), once a compaction.
 */
function giveBackKeys(k: Keys, o: GiveBack) {
  const { pageCatalog, pageCatalogIds, units } = k
  const leaves = (key: number) => !o.named.has(pageCatalog[key]) && o.idle(key, pageCatalog[key])
  const kept = (key: number, page: PageRec) =>
    leaves(key) ? undefined : page.left ? (o.named.get(pageCatalog[key]) ?? page) : page
  const gone: number[] = []
  for (let unit = 0; unit < units.count; unit++) {
    const keys = units.keys(unit)
    if (!keys.length) continue
    for (const key of keys) if (leaves(key)) gone.push(key)
    if (!units.keep(unit, kept)) o.gone(unit)
  }
  for (const key of gone) {
    pageCatalogIds.delete(pageCatalog[key])
    pageCatalog[key] = ''
  }
  pageCatalog.length = k.given.give(gone, pageCatalog.length)
  units.fit(pageCatalog.length)
}

/** Stable numeric page keys keep the hot residency path out of string hash tables. The catalogue
 *  is the list of pool ADDRESSES (`pageAddress`), which is what the cache holds and pins; each
 *  address belongs to one STREAMING PAGE, the unit the residency streams (`units`,
 *  `../../residency/pageUnits.ts`). An address keeps its key for as long as a record names it: a
 *  compaction of the catalogue gives back the others (`giveBack`), taken again by the next
 *  addresses. */
export function createWebgpuPageTracking(allPages: PageRec[]) {
  const k: Keys = {
    pageCatalog: [],
    pageCatalogIds: new Map(),
    units: createPageUnits(),
    given: createGivenIds(),
    filed: 0,
  }
  const { pageCatalog, pageCatalogIds, units } = k
  const pageRefs = (urls: string[]) => urls.map((url) => pageCatalogIds.get(url) ?? url)
  appendKeys(k, allPages)
  const keyOf = (rec: PageRec) => {
    const key = rec.keyIndex ?? pageCatalogIds.get(pageAddress(rec))
    if (key === undefined) throw new Error(`RESIDENCY_KEY_UNKNOWN: ${pageAddress(rec)}`)
    rec.keyIndex = key
    return key
  }
  /**
   * The sets the residency path carries from one image to the next. They are dense sets, not
   * per-image rebuilds: an image that changes no page touches none of them.
   * `wanted` is what the pool took on of what the image asks — the pages the streaming started or
   * holds (`../../residency/sets.ts`) —, `wantedPages` the record of each key; `keep` is what the
   * image forbids the cache to reclaim. The pages the cache holds pinned are the cache's to say
   * (`GpuPageCache.isPinned`).
   */
  const wantedPages: PageRec[] = []
  const wanted = createDenseKeySet(wantedPages)
  const keep = createDenseKeySet()
  return {
    pageCatalog,
    pageCatalogIds,
    pageRefs,
    append: (pages: readonly PageRec[]) => appendKeys(k, pages),
    giveBack: (o: GiveBack) => giveBackKeys(k, o),
    /** The streaming page of each key, and each streaming page's keys and records. */
    units,
    get keyCount() {
      return Math.max(1, pageCatalog.length)
    },
    /** The addresses numbered in all: moved by each key filed, a key given back taken again too. */
    get filed() {
      return k.filed
    },
    keyOf,
    wanted,
    wantedPages,
    keep,
    ...createTraceSamples(pageCatalog, pageRefs),
  }
}

type TraceSample = { revision: number; count: number; sample: string[] }
type Samples = {
  traceSets: Map<string, TraceSample>
  scratch: string[]
  pageRefs: (urls: string[]) => (string | number)[]
}

/** The trace's bounded samples of the residency sets (`publish`): by address list, by record list,
 *  by dense key set. */
function createTraceSamples(pageCatalog: readonly string[], pageRefs: Samples['pageRefs']) {
  const t: Samples = { traceSets: new Map(), scratch: [], pageRefs }
  return {
    traceSets: t.traceSets,
    traceSet: (name: string, urls: readonly string[]) =>
      publish(t, name, urls.length, (index) => urls[index]),
    /** The same sample, taken from the records themselves: no address list is built for it. `count`
     *  bounds the list when only its start is valid, like the catalogue. */
    traceRecs: (name: string, pages: PageList, count = pages.length) =>
      publish(t, name, count, (index) => {
        const rec = pages[index]
        return rec ? pageAddress(rec) : ''
      }),
    /** The same sample, taken from a dense key set, without copying a single address from it. */
    traceKeys: (name: string, set: { list: Int32Array; count: number }) =>
      publish(t, name, set.count, (index) => pageCatalog[set.list[index]]),
  }
}

/**
 * A trace sample never walks a list proportional to the cut or the catalogue: it publishes the
 * NUMBER of entries, already held, and a probe of at most `TRACE_SAMPLE` addresses spaced evenly
 * over the list. Comparing and copying that probe bounds the cost of trace mode, where the full
 * list made it proportional to the image — and allocated as many arrays per image.
 *
 * Age therefore rises only on a change the probe sees; that is what a bounded diagnostic promises,
 * and never the exact inventory of a set.
 */
function publish(t: Samples, name: string, count: number, urlAt: (index: number) => string) {
  const { scratch, traceSets } = t
  const size = Math.min(count, TRACE_SAMPLE)
  scratch.length = 0
  for (let k = 0; k < size; k++) scratch.push(urlAt(Math.floor((k * count) / size)))
  const previous = traceSets.get(name)
  const sampled = count > size
  if (
    previous &&
    previous.count === count &&
    previous.sample.length === size &&
    previous.sample.every((url, index) => url === scratch[index])
  )
    return { revision: previous.revision, changed: false, count, sampled }
  const next = { revision: (previous?.revision ?? 0) + 1, count, sample: [...scratch] }
  traceSets.set(name, next)
  return {
    revision: next.revision,
    changed: true,
    count,
    sampled,
    pageIds: t.pageRefs(next.sample),
  }
}
