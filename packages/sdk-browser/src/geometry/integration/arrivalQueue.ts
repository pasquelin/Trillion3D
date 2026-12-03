/**
 * Index-page arrival queue: what arrives from cache or network never enters the frame
 * that discovered it. Each arrival is queued, PLANNED off the main thread, then a single
 * bounded drain at the head of the next frame makes it resident before selection. A frame
 * therefore never carries more than this integration budget, and a whole-batch burst no
 * longer lands in the middle of a `renderer.render`. Arrival order is preserved: a drain
 * resumes exactly where the previous one stopped, and the order in which the frame named
 * its missing pages is already its priority order — the most costly to miss first.
 *
 * The plan is what the main thread does not compute: for each record in the packet, its
 * first word and its word count, and the page ranks the arrival touches, sorted. It leaves
 * at enqueue time and returns before the drain; the target only has to set views and write.
 * No page bytes travel for that — only the catalogue integer sheet. When there is nothing
 * to plan, or no worker to plan it, the plan is already there at enqueue: the arrival is
 * then deliverable in the same turn, and no wait is added.
 *
 * Two ceilings: the PAGES a frame installs (`countBudget`, as many as may be pending), and the
 * main thread's TIME. An arrival carries a streaming packet whose cluster count is not known in
 * advance: no page count bounds the duration it costs, and no byte count either, so none is
 * kept. The drain rereads the clock after each delivery and yields as soon as the ceiling is
 * reached; the rest waits for the next frame. At least one integration always goes through,
 * otherwise a page longer to integrate than the ceiling would never enter.
 *
 * That ceiling is the frame's one integration budget (`./frameBudget.ts`, CONTRIBUTING.md
 * §Streaming rule 4), handed in by the session: its frame opens it, what else the frame
 * integrates before the drain — the cells of a partitioned scene (`geometry/partition/cells.ts`) —
 * spends from it, the drain spends the rest, and the texture tiles after it
 * (`materials/virtual/streamer/streamer.ts`) whatever is left.
 */
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { planArrival, planArrivalHere, type ArrivalPlan } from './host.ts'
import type { FrameBudget } from './frameBudget.ts'

/** What the queue requires of a target: a way to receive a page before the next render, and
 *  the catalogue sheet for the request — the integers the plan is deduced from, and nothing else. */
export type ArrivalTarget = {
  acceptPage?(url: string, array: Uint32Array, plan?: ArrivalPlan): void
  pageSpecs?(url: string): Int32Array | undefined
}

type Arrival = {
  target: ArrivalTarget
  url: string
  array: Uint32Array
  plan: ArrivalPlan | undefined
  ready: boolean
  done: boolean
  waits: number
}

/**
 * Drains an arrival may spend at the head of the queue without its plan having returned. Beyond
 * that, the frame does not wait: the plan is rebuilt inline, on the main thread, rather than
 * let a slow transport punch a hole in the frame. Two frames, not one: a message round-trip
 * easily fits in the time that separates the arrival from the next drain.
 */
const MAX_PLAN_WAITS = 2

/** What the queue keeps: the arrivals, where the drain stopped, and the pages waiting. */
interface ArrivalState {
  items: Arrival[]
  // The same page may be seen by the cache then by the end of its download: while it waits,
  // it is queued only once per target. The wait is forgotten as soon as it is delivered.
  waiting: Map<ArrivalTarget, Set<string>>
  head: number
}

/** Delivers an arrival with its plan, and removes its address from the waiting pages. */
const deliver = (q: ArrivalState, item: Arrival) => {
  item.done = true
  q.waiting.get(item.target)?.delete(item.url)
  item.target.acceptPage?.(item.url, item.array, item.plan)
}

/** Queues a page for a target; without `acceptPage` it has nothing to do with it. */
function enqueue(q: ArrivalState, target: ArrivalTarget, url: string, array: Uint32Array) {
  if (!target.acceptPage) return false
  let urls = q.waiting.get(target)
  if (!urls) {
    urls = new Set()
    q.waiting.set(target, urls)
  }
  if (urls.has(url)) return false
  urls.add(url)
  const item: Arrival = {
    target,
    url,
    array,
    plan: undefined,
    ready: false,
    done: false,
    waits: 0,
  }
  q.items.push(item)
  const planned = planArrival(url, array.length, target.pageSpecs?.(url))
  // A plan already there — nothing to plan, or no off-thread queue — is not a wait: it
  // makes the arrival deliverable as soon as it is queued. Only a message that actually left waits.
  if (planned instanceof Promise)
    void planned.then((plan) => {
      // An arrival already delivered — the frame stopped waiting for it — ignores its late plan.
      if (item.done) return
      item.plan = plan
      item.ready = true
    })
  else {
    item.plan = planned
    item.ready = true
  }
  return true
}

/**
 * Delivers arrivals up to the budget — at most `countBudget` pages and what the frame's
 * budget still admits. The following render
 * synchronizes residency; calling `syncResident` here could draw a second frame. Returns the
 * pages delivered.
 */
function drainArrivals(q: ArrivalState, countBudget: number, budget: FrameBudget) {
  const { items } = q
  let count = 0
  while (q.head < items.length && count < countBudget && budget.admits()) {
    const item = items[q.head]
    if (!item.ready) {
      // Order is priority: an arrival whose plan has not returned holds back those that
      // follow, for two drains, then is planned inline and goes through.
      if (item.waits++ < MAX_PLAN_WAITS) break
      // Same function, same result, on the main thread: the contract fallback is synchronous.
      item.plan = planArrivalHere(item.url, item.array.length, item.target.pageSpecs?.(item.url))
    }
    q.head++
    deliver(q, item)
    budget.spend()
    count++
  }
  if (q.head >= items.length) {
    items.length = 0
    q.head = 0
  }
  return count
}

export function createArrivalQueue(
  countBudget: number,
  /** The frame's one integration budget, which its frame opens (`./frameBudget.ts`). */
  budget: FrameBudget,
) {
  const q: ArrivalState = { items: [], waiting: new Map<ArrivalTarget, Set<string>>(), head: 0 }
  return joined({
    /** Arrivals still waiting to drain. */
    get pending() {
      return q.items.length - q.head
    },
    queue: (target: ArrivalTarget, url: string, array: Uint32Array) =>
      enqueue(q, target, url, array),
    drain: () => drainArrivals(q, countBudget, budget),
  })
}
