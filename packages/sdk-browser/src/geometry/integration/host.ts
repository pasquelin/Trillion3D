import { PAGE_INTEGRATION_PROTOCOL } from '../../../../sdk-core/src/page/integrationContracts.ts'
import { createPageIntegrationLane } from './lane.ts'
import { createWorkerLatch } from '../pages/workerLatch.ts'
import { createPageIntegrationRunner, PAGE_SPECS_KEPT } from './task.ts'
import { askedLast } from '../../../../math/src/sequence/askedLast.ts'
import type { PageIntegrationAnswer } from '../../../../sdk-core/src/page/integrationContracts.ts'

/** What a planned arrival returns to the main thread: integers, already in the record's order. */
export type ArrivalPlan = {
  /** The bundle that arrived. */
  url: string
  /** Where each cluster goes in the pack. */
  slices: Int32Array
  /** How many clusters. */
  count: number
  /** The page ranks it moves. */
  pages: Int32Array
  /** How many pages. */
  pageCount: number
}

const counters = { plans: 0, offThread: 0, planMs: 0 }
/** Fallback: the same task, the same function, run on the main thread. */
const inline = createPageIntegrationRunner()
/** The addresses whose imprint each lane keeps, asked in the lane's order (`askedLast`): one it let go
 *  since is refused, and sent its imprint again. A lane made since — its idle hold let the last go
 *  (`createWorkerLatch`), or a release — keeps none: its table is its own (`imprintsOf`). */
const laneKnown = new WeakMap<object, Map<string, true>>()
/** The lane keeps imprints of page ranks a compaction renumbered: its next request tells it to let
 *  go of them all (`forgetPageIntegrationImprints`). */
let laneForgets = false
/** The integration lane, serving once its startup probe succeeded (`createWorkerLatch`): until
 *  it answered, and always if it does not, the plan is made on the main thread. */
const lane = createWorkerLatch(createPageIntegrationLane, (made) => made.start())

/** The addresses whose imprint `open` keeps (`laneKnown`): none at its first request. */
function imprintsOf(open: object) {
  let imprints = laneKnown.get(open)
  if (!imprints) laneKnown.set(open, (imprints = new Map()))
  return imprints
}

const read = (answer: PageIntegrationAnswer, offThread: boolean): ArrivalPlan | undefined => {
  if (!answer.ok) return undefined
  counters.plans++
  counters.planMs += answer.taskMs
  if (offThread) counters.offThread++
  return {
    url: answer.url,
    slices: new Int32Array(answer.slices),
    count: answer.count,
    pages: new Int32Array(answer.pages),
    pageCount: answer.pageCount,
  }
}

/**
 * The plan made inline, with the record the caller holds: it fails only if that is
 * missing. That is the contract fallback, and also what a frame that has stopped
 * waiting for its plan calls.
 */
export function planArrivalHere(url: string, words: number, specs: Int32Array | undefined) {
  const send = !inline.knows(url)
  return read(
    inline.run({
      protocol: PAGE_INTEGRATION_PROTOCOL,
      id: 0,
      url,
      words,
      specs: send && specs ? (specs.slice().buffer as ArrayBuffer) : null,
    }),
    false,
  )
}

/**
 * Integration plan of an arrived packet, computed off the main thread when the
 * platform allows, and by the same function on the main thread otherwise. One
 * logical path, two transports: the returned plan is the same to the bit, because
 * it is the same integer arithmetic in the same order.
 *
 * The return says which of the two served: a PLAN when it was already there — no
 * lane open, or nothing to plan — and a PROMISE only when a message actually left.
 * The caller therefore never waits a round-trip that does not happen: an inline
 * planned arrival is deliverable in the turn it is stacked, and that is what the
 * drain applies.
 *
 * No page byte travels: a request record — offsets, triangles, page ranks — holds
 * only catalogue integers, and it only leaves on the first arrival of that address.
 * The cache buffer therefore stays intact with its owner, neither copied nor detached.
 */
export function planArrival(
  url: string,
  words: number,
  specs: Int32Array | undefined,
): ArrivalPlan | undefined | Promise<ArrivalPlan | undefined> {
  const open = lane.open()
  if (!open) return planArrivalHere(url, words, specs)
  const imprints = imprintsOf(open)
  // Without a record, and without a record already known to the lane, there is nothing to
  // plan: the inline fallback says so at once rather than sending a message for a refusal.
  if (!specs && !imprints.has(url)) return planArrivalHere(url, words, specs)
  const send = !imprints.has(url)
  // Sent its imprint, or known: asked last, as the lane's runner marks it.
  askedLast(imprints, url, true, PAGE_SPECS_KEPT)
  const forget = laneForgets
  laneForgets = false
  const sent = open.submit(
    url,
    words,
    send && specs ? (specs.slice().buffer as ArrayBuffer) : null,
    forget,
  )
  return sent.then((answer) => {
    // A vanished worker, or a worker without the record, loses nothing: the bytes stayed
    // with their owner, and the main thread can make the same plan.
    if (!answer.ok) {
      if (!open.alive) laneKnown.delete(open)
      else imprints.delete(url)
      return planArrivalHere(url, words, specs)
    }
    return read(answer, true)
  })
}

/** Off-thread plans and cumulative plan time. `null` when nothing was planned: an
 *  unmeasured metric is not a zero. */
export function pageIntegrationStats() {
  if (!counters.plans) return { offThread: null, planMs: null }
  return { offThread: counters.offThread, planMs: counters.planMs }
}

/** Every imprint the main thread's runner and the lane keep let go — the lane at its next request —:
 *  the page ranks they name were renumbered (`../../placement/ranks/compactCatalogue.ts`), and each
 *  address is sent its imprint again at its next arrival. A compaction is rare: an imprint a request. */
export function forgetPageIntegrationImprints() {
  if (lane.held) laneKnown.delete(lane.held)
  laneForgets = true
  inline.forget()
}

/** Closes the lane and resets the counters to their unmeasured state. */
export function releasePageIntegration() {
  lane.release()
  inline.forget()
  counters.plans = 0
  counters.offThread = 0
  counters.planMs = 0
}
