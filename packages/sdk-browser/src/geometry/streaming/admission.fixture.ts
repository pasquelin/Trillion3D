import { createJobHeap, firstAdmissible } from './queueOrder.ts'

/** What the heap orders a job by. */
type AdmissionWord = { priority: number; order: number; bytes: number; slot: number }

/** The job `firstAdmissible` finds, taken out of its heap as the queue takes it. */
export function takeAdmissible<T extends AdmissionWord>(
  ...[heap, ...room]: Parameters<typeof firstAdmissible<T>>
) {
  const job = firstAdmissible(heap, ...room)
  if (job) heap.remove(job)
  return job
}

/** A job as the heap and `takeAdmissible` read it, and the page it asks for. */
type AdmissionJob = {
  url: string
  priority: number
  order: number
  consumers: number
  bytes: number
  slot: number
}

/** The engine's admission of `jobs`, as `createPump` runs it on the heap: the pages admitted in turn,
 *  at most `limit` at once within `budget` bytes, a job no one waits for dropped. */
export function heapAdmission(jobs: readonly AdmissionJob[], limit: number, budget: number) {
  const heap = createJobHeap<AdmissionJob>()
  for (const job of jobs) heap.push(job)
  const admitted: string[] = []
  let active = 0,
    activeBytes = 0
  for (let job; active < limit && (job = takeAdmissible(heap, active, activeBytes, budget));) {
    if (job.consumers === 0) continue
    active++
    activeBytes += job.bytes
    admitted.push(job.url)
  }
  return admitted
}
