/**
 * THE RESIDENCY'S NUMBERS AT A COMPACTION (`compactSession.ts`), once the catalogue left the
 * records let go for good (`compactCatalogue.ts`). Until then each address a source ever brought
 * kept its key, its streaming page its number, and its request its rank, for the session: the
 * catalogue's lists of them (`pageCatalog`, `pageCatalogIds`, the streaming pages' keys and first
 * records — record shells —, `requests`, `requestUrls`) and the tables they index grew by every
 * address a page added and removed, a game's shots, an editor's adds and deletes, without end. Now:
 * - an address no record names any more — of the catalogue, of a request whose drop waits, of the
 *   cover's list — gives back its key, and a streaming page none of whose keys stays its number,
 *   unless the residency holds anything of them: the cover, what the pool took on, what the image
 *   keeps or asks, a cover change the pin step has still to read (it names the key), the pool's
 *   slot or pin, and the streaming's starts, requests and closure (`idle`) — those are given back
 *   at a later compaction, once let go (`../../geometry/rows/page/pageTracking.ts`);
 *   a streaming page given back is refused no more (`forget`), and the cover's table follows the
 *   keys (`fitCoverKeys`);
 * - a request no record names any more — nor a record's bundle (`dependencies`) — gives back its
 *   rank, unless the host retains it still (`hostRanks.holds`), `''` in `requestUrls` where it was,
 *   vacant in the host's rank table (`hostRanks.giveBack`): the request that takes it again is
 *   tabled for its own bundles, never closed from its pages' lists for the old one's.
 * The numbers given back are taken again by the next source's (`../../geometry/residency/givenIds.ts`),
 * those at the end of their table dropped with their entries: the catalogue holds what the session
 * draws. O(keys + records + requests), once a compaction.
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { pageAddress } from '../../geometry/rows/page/pageSlots.ts'
import { pageRequestUrl } from '../../geometry/selection/requests.ts'
import { fitCoverKeys } from '../../geometry/residency/coverKeys.ts'

/** The addresses the catalogue's records name — the one that stays of each, else a record let go
 *  for good whose list waits —, and the requests they and their bundles name. */
function namedBy(rt: WebgpuPagesRuntime) {
  const { byUrl, bootstrap } = rt.setup
  const addresses = new Map<string, PageRec>(),
    requests = new Set<string>()
  const name = (rec: PageRec) => {
    const address = pageAddress(rec)
    if (!addresses.get(address) || addresses.get(address)!.left) addresses.set(address, rec)
    requests.add(pageRequestUrl(rec))
    if (rec.dependencies)
      for (const bundle of rec.dependencies) requests.add(pageRequestUrl(bundle))
  }
  for (const recs of byUrl.values()) for (const rec of recs) name(rec)
  for (const rec of bootstrap) name(rec)
  return { addresses, requests }
}

/** The keys and streaming pages no record names and nothing holds, given back (see the module's
 *  note). */
function giveBackAddresses(rt: WebgpuPagesRuntime, named: ReadonlyMap<string, PageRec>) {
  const { tracking, bootstrapKey } = rt.setup,
    { residencySets: sets, residency } = rt.services,
    cache = rt.gpu.cache
  const { wanted, keep } = tracking
  tracking.giveBack({
    named,
    idle: (key, address) =>
      !bootstrapKey.holders[key] &&
      !wanted.has(key) &&
      !keep.has(key) &&
      !sets.requests(key) &&
      !sets.coverEntering.has(key) &&
      !sets.coverLeaving.has(key) &&
      !cache?.holds(address) &&
      !cache?.isPinned(address) &&
      !residency.holds(tracking.units.of(key), key),
    gone: residency.forget,
  })
  fitCoverKeys(bootstrapKey, tracking.keyCount)
}

/** The request ranks no record names and the host retains not, given back (see the module's note).
 *  @internal */
export function giveBackRequests(rt: WebgpuPagesRuntime, named: ReadonlySet<string>) {
  const { requests, requestUrls, requestsGiven, hostRanks } = rt.setup
  const gone: number[] = []
  for (const [url, rank] of requests) {
    if (named.has(url) || hostRanks.holds(rank)) continue
    requests.delete(url)
    requestUrls[rank] = ''
    gone.push(rank)
  }
  hostRanks.giveBack(gone)
  requestUrls.length = requestsGiven.give(gone, requestUrls.length)
}

/** The keys, the streaming pages and the request ranks of `rt` no record of its catalogue names
 *  any more given back (see the module's note). */
export function giveBackKeys(rt: WebgpuPagesRuntime) {
  const { addresses, requests } = namedBy(rt)
  giveBackAddresses(rt, addresses)
  giveBackRequests(rt, requests)
}
