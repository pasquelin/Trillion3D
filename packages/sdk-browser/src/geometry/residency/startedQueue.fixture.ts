// A queue over a few pages started in order, their reads settled when a test says: what the
// queue's install and refusal tests run on (`setsHeldAndQueue.test.ts`).
import type { GpuPageCache } from '../pages/pool/pages.ts'
import type { PageRec } from '../selection/types.ts'
import type { GpuCut } from '../../gpu/core/selection.ts'
import { createGroupClosure } from '../cut/groupClosure.ts'
import { createReadFailures } from '../streaming/failures.ts'
import { pumpOn } from './queueInstalls.ts'
import { start } from './queueStarts.ts'
import { createQueueState, type QueueOptions } from './queueState.ts'
import { rec, world } from './sets.fixture.ts'

/** What the requests close over without a placement: each page alone, and its own counted
 *  closure (`./requestedUnits.ts`). */
export const unplaced = (packed: PageRec[]) => {
  const placement = { baseOfRoot: new Int32Array(0), packedCount: 0 }
  return {
    closure: createGroupClosure([], placement, packed),
    roots: [],
    placement,
    rankOf: () => -1,
  }
}

/** A queue over the pages `urls`, a streaming page each, started in that order: their reads settle
 *  when the test says (`settle`), the page `a/…` are one object, each other page its own. */
export function startedOver(urls: string[], rooted = (_url: string) => false) {
  const w = world(urls.map((url) => rec(url, 0)))
  const failures = createReadFailures({
    retries: () => 0,
    objectOf: (url) => (url.startsWith('a/') ? 0 : urls.indexOf(url) + 1),
  })
  const settle = new Map<string, { done(): void; fail(error: Error): void }>()
  const installed: string[] = [],
    unloaded: string[] = [],
    held = new Set<string>()
  const cache = {
    ...{ room: () => urls.length, rootRoom: () => urls.length },
    holds: (address: string) => held.has(address),
    rooted: (address: string) => rooted(address),
    unload: (address: string) => void unloaded.push(address),
    load: async (address: string) => void installed.push(address),
  } as unknown as GpuPageCache
  const s = createQueueState({
    ...{ tracking: w.tracking, sets: w.sets, packedPages: w.packed, settings: {} },
    ...{ ...unplaced(w.packed), parentsOf: () => [], hasBytes: () => false },
    read: (page: PageRec) =>
      new Promise<void>((done, fail) => settle.set(page.url, { done, fail })),
    // As the page streamer says it (`failed`): given up, or its object invalid.
    invalid: (page: PageRec) => failures.blocked(page.url)?.state === 'refused',
    ...{ markLost() {}, diagnosticFailure() {} },
  } as unknown as QueueOptions)
  s.cache = cache
  // The first page asked the most: the pages start, and install, in the order of `urls`.
  const pages = Int32Array.from(urls, (_, at) => at),
    priorities = Uint32Array.from(urls, (_, at) => urls.length - at)
  const requests = {
    ...{ pages, counts: new Int32Array(urls.length).fill(1), priorities },
    count: urls.length,
  }
  s.requests.take([{ result: { requests } }] as unknown as GpuCut[])
  start(s, cache, () => undefined)
  pumpOn(s)
  const unit = (url: string) => w.tracking.units.of(w.tracking.keyOf(rec(url, 0)))
  return { s, w, failures, settle, installed, unloaded, held, unit }
}
