// The waits a request is watched by (`activityWatch.ts`), in the test's hands.
import type { TestContext } from 'node:test'

/** The watch's wait, 30 s: Unreal's HTTP waits. */
const WAIT_MS = 30_000

/** A platform wait armed, and when it runs out. */
type Armed = { wait: AbortController; at: number }

/** The clock and its platform waits (`AbortSignal.timeout`) in the test's hands: `elapse` moves
 *  the clock 30 s on and runs out every wait due by then — one the clock armed meanwhile for a
 *  watch that began before included, within the ms its arming rounds up —, then lets what they
 *  failed settle; a watch waiting anew waits for the next. `made`, the ms of every wait armed.
 *  Those left armed run out as the test ends: the clock's next test finds none of this one's. */
export function activityWaits(t: TestContext) {
  let armed: Armed[] = [],
    ahead = 0
  const made: number[] = []
  const real = performance.now.bind(performance)
  t.mock.method(performance, 'now', () => real() + ahead)
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    const wait = new AbortController()
    armed.push({ wait, at: performance.now() + ms })
    made.push(ms)
    return wait.signal
  })
  /** The waits due by `end` run out, the others left armed. */
  const runOut = (end = Infinity) => {
    const due = armed.filter(({ at }) => at <= end)
    armed = armed.filter(({ at }) => at > end)
    for (const { wait } of due) wait.abort(new DOMException('', 'TimeoutError'))
    return due.length
  }
  t.after(() => runOut())
  return {
    made,
    elapse: async () => {
      ahead += WAIT_MS
      let ran: number
      do {
        ran = runOut(performance.now() + 1)
        await new Promise((wake) => setImmediate(wake))
      } while (ran)
    },
  }
}

/** A fetch that never answers: it fails only once its signal aborts, as the browser's does. */
export const silentFetch = (_: unknown, init?: RequestInit) =>
  new Promise<Response>((_, fail) =>
    init?.signal?.addEventListener('abort', () => fail(init.signal!.reason), { once: true }),
  )
