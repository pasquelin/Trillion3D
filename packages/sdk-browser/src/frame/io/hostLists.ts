import { collectPendingUrls } from '../../geometry/selection/requests.ts'
import { awaitedPages } from '../../geometry/rows/page/pageSlots.ts'
import type { PackedList } from '../../geometry/streaming/hostRanks.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** The cut the host keeps, as packed pages in its order: the requested one, or past the page budget
 *  the part the pool accepted — the rest is drawn by its nearest resident ancestor and never
 *  fetched. */
const retainedCut = (rt: WebgpuPagesRuntime): PackedList =>
  rt.run.coverageBudgetLimited ? rt.services.residencySets.wantedPacked : rt.run.desiredPacked

/** Whether `held`, the key of a list derived from the cut, still names the cut `run` holds;
 *  when not, it is keyed by that cut now. */
function heldMatches(
  run: WebgpuPagesRuntime['run'],
  held: Pick<WebgpuPagesRuntime['run']['ranksHeld'], 'cut' | 'epoch' | 'limited'>,
) {
  if (
    run.cutHeld &&
    held.cut === run.cutEpoch &&
    held.epoch === run.pageArrayEpoch &&
    held.limited === run.coverageBudgetLimited
  )
    return true
  held.cut = run.cutEpoch
  held.epoch = run.pageArrayEpoch
  held.limited = run.coverageBudgetLimited
  return false
}

/**
 * Addresses the image still waits for. They are a function of the requested cut, the budget flag,
 * bootstrap coverage, the pages the streaming started of it and the bytes the pages hold — and of
 * nothing else. An image that reread the sample it already held, with no page receiving or losing
 * its bytes nor started meanwhile, therefore returns exactly the list already yielded.
 */
export function pendingUrls(rt: WebgpuPagesRuntime) {
  const { run, services } = rt,
    ready = services.bootstrapState.ready,
    accepted = services.cutPending.accepted,
    held = run.pendingHeld
  if (heldMatches(run, held) && held.ready === ready && held.accepted === accepted)
    return run.hostPendingScratch
  held.ready = ready
  held.accepted = accepted
  // Until pinned coverage is there, that is what we wait for. Then the cut itself holds the list of
  // its rows without bytes that the pool accepted: those are the only ones to walk, and a fully
  // arrived cut — the ordinary case — walks none.
  const waiting = !ready
    ? awaitedPages(rt.setup.bootstrap, run.awaitedScratch)
    : rt.services.cutPending.records
  return collectPendingUrls(waiting, run.hostPendingScratch, rt.setup.requestStamps)
}

/**
 * Addresses the host pins after the render — bootstrap coverage, what the image draws and what the
 * cut asks — stated as a rank delta: what entered and what left since the previous image. The
 * request-key rank is posted once and for all by the catalogue: two pages that share a request
 * share their rank. No string, no key set, no allocation — the module's kernel reads the three
 * lists where they live, as packed pages (`../../geometry/streaming/hostRanks.ts`), and the cache
 * then touches only what moved. An image that reread the sample already held does not even walk
 * these lists: it returns the empty delta.
 */
export function retainedRanks(rt: WebgpuPagesRuntime) {
  const { run } = rt,
    ranks = rt.setup.hostRanks,
    held = run.ranksHeld
  if (heldMatches(run, held)) return ranks.hold()
  return ranks.retain(run.shownPacked, retainedCut(rt))
}

/** The lists and tables the retained ranks read in the arena given back, the main view's: the
 *  session is gone (a view aside gives its own back when it goes, `releaseView`). */
export function releaseHostLists({ setup, views, run, services }: WebgpuPagesRuntime) {
  setup.hostRanks.release()
  views.main.cut?.asked.release()
  views.main.cut?.drawn.release()
  run.shownPacked.ints.release()
  services.residencySets.wantedPacked.ints.release()
}
