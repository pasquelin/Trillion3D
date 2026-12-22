// What a bench frame waits for before it begins: every file the page and its workers asked read
// (`fileFetch.ts`), every digest the page asked (`digests.ts`), and its workers at rest
// (`worker.ts`). A frame then sees the answers to what the frames before it asked, whatever this
// machine's disk and threads take: the same frame sees the same answers on every play, where a read
// still in flight would land a frame later or sooner as the disk goes.
import { setTimeout as sleep } from 'node:timers/promises'
import { filesReading, readsBegun, readsInFlight } from './fileFetch.ts'
import { settleWorkers, workerActivity } from './worker.ts'
import { turns } from '../../tests/kit/turns.ts'

/** The longest the answers asked before a frame may take, ms: a read still in flight past it, or a
 *  page that keeps asking files for so long, is stuck. */
const ANSWERS_MOST_MS = 30_000

/** The turns of the event loop a landed read is given to hand its bytes on — its body read, the
 *  work it wakes —, which may ask the next read. */
const LANDING_TURNS = 4

/** What moved among the page's answers so far: the reads begun, the messages its workers exchanged
 *  and the workers it started. Two equal readings: nothing was asked between them. */
export const answerActivity = () => readsBegun() + workerActivity()

/** The refusal of answers still coming `mostMs` after the wait began. */
function stuck(mostMs: number) {
  const named = filesReading().slice(0, 4).join(', ') || 'read by a worker'
  return new Error(
    `BENCH_READS: the page's files or digests still come ${mostMs / 1000} s after the frame that asked them: ${readsInFlight()} reads in flight (${named})`,
  )
}

/**
 * Waits, in rounds, until no file read is in flight and the workers are at rest: a round waits for
 * the reads in flight to land, gives them their turns, then waits for the workers; the wait ends
 * with the first round that began no read — a read that a landed one or a worker's answer asked
 * is waited for too. Throws BENCH_READS, naming this thread's reads, past `mostMs`. `whole`: a
 * deterministic play's wait (#1598), which waits for the workers as long as for the reads, and
 * ends by name past it (`settleWorkers`), where a timed play gives them 50 ms a round.
 */
export async function settleAnswers(mostMs = ANSWERS_MOST_MS, whole = false) {
  const start = performance.now()
  const over = () => performance.now() - start > mostMs
  for (;;) {
    const begun = readsBegun()
    while (readsInFlight() > 0) {
      if (over()) throw stuck(mostMs)
      await sleep(1)
    }
    await turns(LANDING_TURNS)
    if (whole) await settleWorkers(Math.max(0, mostMs - (performance.now() - start)), true)
    else await settleWorkers()
    if (readsInFlight() === 0 && readsBegun() === begun) return
    if (over()) throw stuck(mostMs)
  }
}
