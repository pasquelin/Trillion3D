// The waits a request is watched by (`activityWatch.ts`), in the test's hands.
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'

/** The platform's waits (`AbortSignal.timeout`) in the test's hands: `elapse` runs out every wait
 *  armed so far, as their 30 s going by does, then lets what it failed settle. */
export function activityWaits(t: TestContext) {
  const armed: AbortController[] = []
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    assert.equal(ms, 30_000, "Unreal's HTTP waits")
    const wait = new AbortController()
    armed.push(wait)
    return wait.signal
  })
  return {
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
