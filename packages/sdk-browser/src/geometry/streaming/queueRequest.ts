import type { Job, StreamContext } from './types.ts'
import { createJob } from './queueJob.ts'
import type { createQueueEnds } from './queueEnds.ts'

/** The page when the cache holds it (a hit, touched), nothing when it does not (a miss, counted). */
export function answerFromCache(context: StreamContext, url: string) {
  const { state, store, emit } = context
  const cached = store.touch(url)
  if (cached) {
    state.hits++
    emit?.('page-cache-hit', 'Page already resident', () => ({
      version: 1,
      url,
      resident: store.pageCount,
    }))
    return cached
  }
  state.misses++
  emit?.('page-cache-miss', 'Page missing from the cache', () => ({
    version: 1,
    url,
    resident: store.pageCount,
  }))
  return undefined
}

/** The job reading `url`: a new one — queued, or waiting its turn while the wait of its last
 *  failure runs (`failures.ts`), its page held in the cache till it ends (`queueEnds.ts`) —, or
 *  the one already reading it, raised to the urgency of this request. */
export function jobFor(context: StreamContext, url: string, priority: number): Job {
  const { state, queue, jobs, emit, catalog, failures, store } = context
  let job = jobs.get(url)
  if (!job) {
    job = createJob(catalog.get(url)!, priority, state.order++)
    jobs.set(url, job)
    store.acquire(url)
    // Refused for good, it was refused before any job: one held back now waits its turn.
    if (failures.blocked(url)) job.state = 'waiting'
    else queue.push(job)
    return job
  }
  // A request that gains urgency climbs to its new place: a job already gone is no longer queued.
  if (priority < job.priority) {
    job.priority = priority
    queue.raise(job)
  }
  emit?.('page-request-coalesced', 'Request joined to a read in progress', () => ({
    version: 1,
    url,
    loading: jobs.size,
  }))
  return job
}

/** `job`'s last asker left: queued, or waiting its turn after a failure, it is dropped. A page
 *  under way is paid for and lands, every page alike: a view that asks it again meanwhile — a
 *  camera turning back, a cell held again — joins its read rather than starting it anew, and the
 *  cache keeps it for a later ask unless its askers keep it (`StreamPage.kept`); its transfer, if
 *  none other wants it, sends no request after that one (`letGo`). */
export function dropQueued(
  context: StreamContext,
  url: string,
  job: Job,
  { end, letGo }: Pick<ReturnType<typeof createQueueEnds>, 'end' | 'letGo'>,
) {
  const { jobs, queue, emit } = context
  if (jobs.get(url) !== job) return
  if (job.state === 'active') return letGo(job)
  end(url, job)
  emit?.('page-stream-abort', 'Pending request cancelled', () => ({ version: 1, url }))
  queue.remove(job)
}
