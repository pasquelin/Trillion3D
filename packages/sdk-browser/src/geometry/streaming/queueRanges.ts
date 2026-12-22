/**
 * THE TRANSFER QUEUE: the jobs in their heap (`queueOrder.ts`), and those that read a range of a
 * file (`StreamPage.range`) indexed by where their range starts and ends in it. A transfer that
 * starts takes the first job its budget admits (`firstAdmissible`), and with it every queued range
 * end to end with its own in the same file, before and after, while their bytes fit what the budget
 * leaves: one request reads them all (`fetch.ts`). Ranges asked within a task are queued before
 * the pump runs (`queue.ts`), so the bundles a frame's cells ask side by side in the binary are one
 * request, and a transfer under load takes what queued meanwhile.
 *
 * The heads of the HLOD cells (`StreamPage.head`) wait in a heap of their own, `HEADS_IN_FLIGHT` read
 * at once at most, those of one request each counted: a world of many cells in reach asks no more of
 * its server, and while their lane is full the pages behind them leave as if none waited.
 *
 * Cost, for q queued jobs and m ranges merged: O(log q) a job queued or taken out, O(m log q) a
 * transfer that merges m, two map lookups per neighbour; nothing per frame.
 */
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { before as ahead, createJobHeap, firstAdmissible } from './queueOrder.ts'
import type { Job } from './types.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'

/** Each file's queued ranges by one end: where they start, or where they end. */
type Ends = Map<string, Map<number, Job>>

const newEnds = () => new Map<number, Job>()

const endOf = (job: Job) => job.range!.offset + job.bytes

/** `job` at `at` of `file` in `ends`. */
function put(ends: Ends, file: string, at: number, job: Job) {
  entryOf(ends, file, newEnds).set(at, job)
}

/** `job` at `at` of `file` out of `ends`, if it is the one there. */
function unput(ends: Ends, file: string, at: number, job: Job) {
  const own = ends.get(file)
  if (own?.get(at) !== job) return
  own.delete(at)
  if (!own.size) ends.delete(file)
}

/** The heads read at once at most, the most an HLOD cell's records and root pages take of a first load
 *  beside the pages of the view. */
export const HEADS_IN_FLIGHT = 8

/** The queued ranges end to end with `job`'s in its file, by `starts` and `ends`, while `room`
 *  bytes are left, and `heads` more of the heads' lane: those before it, nearest first, then those
 *  after. */
function around(starts: Ends, ends: Ends, job: Job, room: number, heads: number) {
  const joins = (next: Job | undefined): next is Job =>
    !!next && next.bytes <= room && (!next.head || heads > 0)
  const { file, offset } = job.range!,
    before: Job[] = [],
    after: Job[] = []
  const left = ends.get(file),
    right = starts.get(file)
  for (let at = offset, next = left?.get(at); joins(next); next = left?.get(at)) {
    before.push(next)
    room -= next.bytes
    heads -= Number(next.head)
    at = next.range!.offset
  }
  for (let at = endOf(job), next = right?.get(at); joins(next); next = right?.get(at)) {
    after.push(next)
    room -= next.bytes
    heads -= Number(next.head)
    at = endOf(next)
  }
  return { before, after }
}

/** The queued ranges by where they start and end in their file. */
function createRangeIndex() {
  const starts: Ends = new Map(),
    ends: Ends = new Map()
  return {
    put(job: Job) {
      if (!job.range) return
      put(starts, job.range.file, job.range.offset, job)
      put(ends, job.range.file, endOf(job), job)
    },
    remove(job: Job) {
      if (!job.range) return
      unput(starts, job.range.file, job.range.offset, job)
      unput(ends, job.range.file, endOf(job), job)
    },
    around: (job: Job, room: number, heads: number) => around(starts, ends, job, room, heads),
    clear() {
      starts.clear()
      ends.clear()
    },
  }
}

export function createTransferQueue() {
  const pages = createJobHeap<Job>(),
    heads = createJobHeap<Job>()
  const heapOf = (job: Job) => (job.head ? heads : pages)
  /** The heads on their way. */
  let reading = 0
  const ranges = createRangeIndex()
  const remove = (job: Job) => heapOf(job).remove(job) && (ranges.remove(job), true)
  return joined({
    get size() {
      return pages.size + heads.size
    },
    push(job: Job) {
      heapOf(job).push(job)
      ranges.put(job)
    },
    /** Takes `job` out wherever it stands; false when it is not queued. */
    remove,
    raise: (job: Job) => heapOf(job).raise(job),
    /** The jobs the next transfer reads, in file order for ranges, taken out; `undefined` when
     *  the budget admits none. */
    take(active: number, activeBytes: number, maxTransferBytes: number) {
      const first = (heap: typeof pages) =>
        firstAdmissible(heap, active, activeBytes, maxTransferBytes)
      const page = first(pages),
        head = reading < HEADS_IN_FLIGHT ? first(heads) : undefined
      const job = page && head ? (ahead(head, page) ? head : page) : (page ?? head)
      if (!job) return undefined
      remove(job)
      reading += Number(job.head)
      if (!job.range) return [job]
      const room = Math.max(job.bytes, maxTransferBytes - activeBytes) - job.bytes
      const { before, after } = ranges.around(job, room, HEADS_IN_FLIGHT - reading)
      const run = [...before.reverse(), job, ...after]
      for (const each of run)
        if (each !== job) {
          remove(each)
          reading += Number(each.head)
        }
      return run
    },
    /** The transfer that read `jobs` ended: the lane of the heads among them is free. */
    ended(jobs: readonly Job[]) {
      for (const { head } of jobs) reading -= Number(head)
    },
    clear() {
      pages.clear()
      heads.clear()
      ranges.clear()
    },
  })
}

export type TransferQueue = ReturnType<typeof createTransferQueue>
