// The waits a request is watched by (`activityWatch.ts`), in the test's hands.
import type { TestContext } from 'node:test'

/** The watch's wait, 30 s: Unreal's HTTP waits. */
const WAIT_MS = 30_000

/** The watches' timers (`setTimeout` of `WAIT_MS`) in the test's hands, every other timer the
 *  platform's: `elapse` runs every timer armed so far, as their 30 s going by does, then lets what
 *  it failed settle; `armed`, those pending; `made`, every one armed; `cleared`, those a watch's
 *  end took off. */
export function activityWaits(t: TestContext) {
  const armed = new Map<object, () => void>(),
    made: object[] = [],
    cleared: object[] = []
  const { setTimeout: platform, clearTimeout: platformClear } = globalThis
  t.mock.method(globalThis, 'setTimeout', ((run: () => void, ms?: number) => {
    if (ms !== WAIT_MS) return platform(run, ms)
    const timer = { unref() {} }
    armed.set(timer, run)
    made.push(timer)
    return timer
  }) as never)
  t.mock.method(globalThis, 'clearTimeout', ((timer: unknown) => {
    if (timer && armed.delete(timer as object)) cleared.push(timer as object)
    else platformClear(timer as never)
  }) as never)
  return {
    armed,
    made,
    cleared,
    elapse: async () => {
      for (const [timer, run] of [...armed]) {
        armed.delete(timer)
        run()
      }
      await new Promise((wake) => setImmediate(wake))
    },
  }
}

/** A fetch that never answers: it fails only once its signal aborts, as the browser's does. */
export const silentFetch = (_: unknown, init?: RequestInit) =>
  new Promise<Response>((_, fail) =>
    init?.signal?.addEventListener('abort', () => fail(init.signal!.reason), { once: true }),
  )
