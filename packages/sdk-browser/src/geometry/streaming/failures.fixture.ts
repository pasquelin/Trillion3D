// A page streamer over a server refusing its reads, the clock and its timers in the test's hands:
// what the failure policy's tests read (`failures.test.ts`, `failureLife.test.ts`, `cutOff.test.ts`).
import type { TestContext } from 'node:test'
import { createPageStreamer } from './pageStreamer.ts'
import { createPageCache } from './pageCache.ts'
import { eventually } from './eventually.fixture.ts'

/** The clock and its `setTimeout` timers in the test's hands, `Math.random` at 0: each long wait of
 *  the failure policy three quarters of its step. */
export function handClock(t: TestContext) {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  t.mock.method(Math, 'random', () => 0)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  return clock
}

/** Eight turns of the event loop: the reads a step of the clock let go run their course. */
export async function turns() {
  for (let turn = 0; turn < 8; turn++) await new Promise(setImmediate)
}

/** The clock moved to `end` in steps of `step` ms, the timers with it, each step followed by
 *  `turns` but never waiting for the streamer to be idle; it stops early once `stop` holds. */
export async function drift(
  t: TestContext,
  clock: { now: number },
  end: number,
  step: number,
  stop = () => false,
) {
  for (; clock.now < end && !stop();) {
    clock.now += step
    t.mock.timers.tick(step)
    await turns()
  }
}

/** A streamer of the pages `urls` the server answers with `status`, the clock and its timers in
 *  the test's hands, `Math.random` at 0 — no quick wait between `checked`'s tries, each long wait
 *  three quarters of its step (`ladder`: 22.5 s, 45 s, 90 s, 90 s) —: the requests sent, when, and
 *  the failures said. It tries a read that failed by a cause that would fail again `retries` times
 *  — its owner's default when none is given; a negative count tries without end, which only a
 *  server asking a wait (`Retry-After`) lets a test settle on: an answer at once is asked again at
 *  once, in a loop of microtasks the clock never leaves. */
export function refusing(
  t: TestContext,
  status: number,
  urls = ['a.bin'],
  headers?: HeadersInit,
  retries?: number,
) {
  const clock = handClock(t)
  const sent: number[] = [],
    said: string[] = []
  t.mock.method(globalThis, 'fetch', async () => {
    sent.push(clock.now)
    return new Response('', { status, headers })
  })
  const pages = urls.map((url) => ({ url, bytes: 4, sha256: '' }))
  const streamer = createPageStreamer(pages, 'http://cache/', {
    cache: createPageCache(),
    onStalled: ({ key }) => void said.push(key),
    numRetries: retries === undefined ? undefined : () => retries,
  })
  t.after(() => streamer.dispose())
  /** Its reads settled: landed, failed, or waiting their turn, the quick waits of 0 run out. */
  const settle = () =>
    eventually(() => {
      t.mock.timers.tick(0)
      return streamer.stats().loading === 0 && streamer.stats().queued === 0
    })
  /** The clock moved to `end` in steps of 250 ms, the timers with it, each step's reads settled
   *  before the next. */
  const until = async (end: number) => {
    for (; clock.now < end;) {
      clock.now += 250
      t.mock.timers.tick(250)
      await settle()
    }
  }
  return { streamer, sent, said, until, clock, settle }
}

/** A server whose answers are held till `release`, then refused 503 with no wait named. */
export function heldThenRefused() {
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  const answer = async () => {
    await gate
    return new Response('', { status: 503 })
  }
  return { answer, release }
}

/** The fingerprint a page's read checks `bytes` against. */
export async function sha(bytes: Uint8Array) {
  const { sha256Hex } = await import('./sha256Hex.ts')
  return sha256Hex(bytes.slice().buffer)
}
