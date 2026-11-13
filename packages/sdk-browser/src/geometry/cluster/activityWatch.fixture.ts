// The waits a request is watched by (`activityWatch.ts`), in the test's hands.
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'

/** The platform's waits (`AbortSignal.timeout`) in the test's hands: `elapse` runs out every wait
 *  armed so far, as their 30 s going by does, then lets what it failed settle; `ends`, the signal
 *  each wait's listener is taken off by, in the order armed. */
export function activityWaits(t: TestContext) {
  const armed: AbortController[] = [],
    ends: AbortSignal[] = []
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    assert.equal(ms, 30_000, "Unreal's HTTP waits")
    const wait = new AbortController(),
      { signal } = wait,
      listen = signal.addEventListener.bind(signal)
    signal.addEventListener = (...[type, listener, options]: Parameters<typeof listen>) => {
      if (typeof options === 'object' && options.signal) ends.push(options.signal)
      listen(type, listener, options)
    }
    armed.push(wait)
    return signal
  })
  return {
    ends,
    elapse: async () => {
      for (const wait of armed.splice(0)) wait.abort(new DOMException('', 'TimeoutError'))
      await new Promise((wake) => setImmediate(wake))
    },
  }
}

/** A fetch that never answers: it fails only once its signal aborts, as the browser's does. */
export const silentFetch = (_: unknown, init?: RequestInit) =>
  new Promise<Response>((_, fail) =>
    init?.signal?.addEventListener('abort', () => fail(init.signal!.reason), { once: true }),
  )
