// The ghost judge's threads (#1598): a run's captures judged side by side (`judgeCapture`), one a
// thread at a time, each result handed on in the captures' order as soon as it and every one before
// it are in — the numbers are a capture's own, whichever thread judged it, so they are the same bit
// for bit on one thread or twelve.
import { availableParallelism, totalmem } from 'node:os'
import { Worker } from 'node:worker_threads'
import type { CaptureJob, CaptureResult } from './judgeJob.ts'

/** The judge's thread's module. */
const THREAD = new URL('./judgeWorker.ts', import.meta.url)

/** Captures judged ahead of the one waited for, a thread: what the results held at once are
 *  bounded by — a capture's maps and pictures are tens of megabytes. */
const AHEAD = 2

/** What a thread holds at once judging a capture of a 2634 × 1772 display: a reference and three
 *  plays' pictures and their perceptual images, the maps, two depth views, the filters' scratch —
 *  and the results waiting their turn (`AHEAD`). */
const THREAD_BYTES = 0.85e9

/** The threads a run judges on: `BENCH_JUDGE_THREADS`, else every core but one, as many as half the
 *  machine's memory holds (`THREAD_BYTES` each) — the free memory a system reports leaves out what
 *  it caches and would give back —, one at least. */
export const judgeThreads = (
  env: NodeJS.ProcessEnv = process.env,
  cores = availableParallelism(),
  memory = totalmem(),
) =>
  Math.max(
    1,
    Math.floor(Number(env.BENCH_JUDGE_THREADS)) ||
      Math.min(cores - 1, Math.floor(memory / 2 / THREAD_BYTES)),
  )

/**
 * Judges `jobs` on `threads` threads and hands each result to `use` with its index, in the jobs'
 * order. A capture that fails, a thread that dies, or `use` that throws ends the whole, by name.
 */
export async function judgeInOrder(
  jobs: readonly CaptureJob[],
  threads: number,
  use: (result: CaptureResult, at: number) => void,
) {
  if (!jobs.length) return
  const pool = Array.from({ length: Math.min(threads, jobs.length) }, () => new Worker(THREAD))
  const arrived = new Map<number, CaptureResult>()
  let asked = 0,
    used = 0
  try {
    await new Promise<void>((resolve, reject) => {
      const idle: Worker[] = []
      const give = (thread: Worker) => {
        if (asked >= jobs.length || asked - used >= AHEAD * pool.length) {
          idle.push(thread)
          return
        }
        thread.postMessage({ at: asked, job: jobs[asked] })
        asked++
      }
      const heard = (thread: Worker, at: number, result: CaptureResult) => {
        arrived.set(at, result)
        for (let next = arrived.get(used); next; next = arrived.get(used)) {
          arrived.delete(used)
          use(next, used++)
        }
        if (used === jobs.length) return resolve()
        give(thread)
        for (let k = idle.length; k > 0; k--) give(idle.shift()!)
      }
      for (const thread of pool) {
        thread.on('message', (answer: { at: number; result?: CaptureResult; error?: string }) => {
          if (answer.error !== undefined)
            return reject(new Error(`${jobs[answer.at]?.shot ?? 'a capture'}: ${answer.error}`))
          try {
            heard(thread, answer.at, answer.result!)
          } catch (thrown) {
            reject(thrown)
          }
        })
        thread.on('error', reject)
        thread.on('exit', (code) => {
          if (used < jobs.length)
            reject(
              new Error(
                `BENCH_JUDGE_THREAD: a thread of the judge ended (${code}) with ${jobs.length - used} captures unjudged`,
              ),
            )
        })
        give(thread)
      }
    })
  } finally {
    await Promise.all(pool.map((thread) => thread.terminate()))
  }
}
