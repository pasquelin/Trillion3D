// The waits a request is watched by (`activityWatch.ts`), in the test's hands.
import { mock, type TestContext } from 'node:test'
import { turns } from '../../../../../tests/kit/turns.ts'

/** The watch's wait, 30 s. */
const WAIT_MS = 30_000

/** A platform wait armed, and when it runs out. */
type Armed = { wait: AbortController; at: number }

/** Every platform wait armed since this fixture loaded, whichever test armed it: the clock keeps
 *  one running for all its watches (`waiting`), and a test that takes the waits in hand runs out
 *  the one a test before it left running — the clock counts on it, and arms no other till it ran
 *  out. Each also runs out at its time, as the platform's: a test that does not move the clock
 *  sees the waits it always did. */
let armed: Armed[] = []
const made: number[] = []
const platform = AbortSignal.timeout.bind(AbortSignal)
mock.method(AbortSignal, 'timeout', (ms: number) => {
  const entry = { wait: new AbortController(), at: performance.now() + ms }
  armed.push(entry)
  made.push(ms)
  platform(ms).addEventListener('abort', () => runOut(entry.at, [entry]), { once: true })
  return entry.wait.signal
})

/** The waits of `among` due by `end` run out, out of those armed. How many. */
function runOut(end: number, among = armed) {
  const due = among.filter(({ at }) => at <= end)
  armed = armed.filter((entry) => !due.includes(entry))
  for (const { wait } of due) wait.abort(new DOMException('', 'TimeoutError'))
  return due.length
}

/** The clock and its platform waits (`AbortSignal.timeout`) in the test's hands, none running as
 *  it begins — one a test before left is run out —: `elapse` moves the clock 30 s on and runs out
 *  every wait due by then — one the clock armed meanwhile for a watch that began before included,
 *  within the ms its arming rounds up —, then lets what they failed settle; a watch waiting anew
 *  waits for the next. `made`, the ms of every wait armed since. Those left run out as it ends. */
export function activityWaits(t: TestContext) {
  runOut(Infinity)
  let ahead = 0
  const real = performance.now.bind(performance)
  t.mock.method(performance, 'now', () => real() + ahead)
  const first = made.length
  t.after(() => runOut(Infinity))
  return {
    get made() {
      return made.slice(first)
    },
    elapse: async () => {
      ahead += WAIT_MS
      let ran: number
      do {
        ran = runOut(performance.now() + 1)
        await turns(1)
      } while (ran)
    },
  }
}

/** A fetch that never answers: it fails only once its signal aborts, as the browser's does. */
export const silentFetch = (_: unknown, init?: RequestInit) =>
  new Promise<Response>((_, fail) =>
    init?.signal?.addEventListener('abort', () => fail(init.signal!.reason), { once: true }),
  )
