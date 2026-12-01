// THE ONE READ POLICY (`checked`): a failure that may pass — the network, a 408, 425, 429, 5xx, a
// body cut or short — is asked again after a full-jitter wait, never at once and never under the
// server's Retry-After, the body with its request; a 4xx that would fail again is asked once. The
// connectivity gate holds every request while the platform is offline, or once a burst of network
// failures says the link is dead: one probe at a time then, never a hundred requests.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { checked, refusedStatus } from './checked.ts'
import { link } from './connectivity.ts'
import { QUICK_TRIES } from './readBackoff.ts'

type Answer = number | 'network' | (() => Response)

/** A server answering each request with the next of `answers` (the last again once they run out),
 *  the clock and its timers in the test's hands, `Math.random` at `random`: when each request was
 *  sent, and `run`, the clock moved ms by ms till `read` settles or `ms` passed. */
function server(t: TestContext, answers: Answer[], random = 0.5) {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  t.mock.method(Math, 'random', () => random)
  t.mock.timers.reset()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sent: number[] = []
  const fetched = t.mock.method(globalThis, 'fetch', async () => {
    const answer = answers[Math.min(sent.length, answers.length - 1)]
    sent.push(clock.now)
    if (answer === 'network') throw new TypeError('Failed to fetch')
    if (typeof answer === 'function') return answer()
    return new Response(answer === 200 ? new Uint8Array([1, 2, 3, 4]) : '', { status: answer })
  })
  const turns = async () => {
    for (let i = 0; i < 6; i++) await new Promise(setImmediate)
  }
  const run = async (ms: number, done: () => boolean = () => false) => {
    await turns()
    for (let at = 0; at < ms && !done(); at++) {
      clock.now++
      t.mock.timers.tick(1)
      await turns()
    }
  }
  return { sent, run, fetched, answers }
}

/** `promise`'s outcome as it stands. */
function outcome<T>(promise: Promise<T>) {
  const state: { done: boolean; value?: T; error?: unknown } = { done: false }
  promise.then(
    (value) => Object.assign(state, { done: true, value }),
    (error: unknown) => Object.assign(state, { done: true, error }),
  )
  return state
}

const bytesOf = async (read: Promise<Response>) => [
  ...new Uint8Array(await (await read).arrayBuffer()),
]

test('a failure that may pass is asked again after a jittered wait that doubles, never at once', async (t) => {
  const { sent, run } = server(t, ['network', 503, 200])
  const read = outcome(checked('http://cache/a.bin'))
  await run(1_000, () => read.done)
  // Uniform under 250 ms, then under 500 ms: Math.random at 0.5 waits half of each.
  assert.deepEqual(sent, [0, 125, 375], 'asked again after 125 ms, then 250 ms more')
  assert.ok(read.value?.ok, 'its third answer read')
})

test('the waits are spread: reads that failed together are asked again apart', async (t) => {
  const { sent, run } = server(t, ['network', 200], 0.1)
  void checked('http://cache/a.bin')
  await run(100)
  t.mock.restoreAll()
  const other = server(t, ['network', 200], 0.9)
  void checked('http://cache/b.bin')
  await other.run(300)
  assert.deepEqual([sent[1], other.sent[1]], [25, 225], 'each its own share of the bound')
})

test('a Retry-After is the floor of the next wait', async (t) => {
  const busy = () => new Response('', { status: 429, headers: { 'retry-after': '2' } })
  const { sent, run } = server(t, [busy, 200], 0)
  const read = outcome(checked('http://cache/a.bin'))
  await run(3_000, () => read.done)
  assert.deepEqual(sent, [0, 2_000])
})

test('425 is a failure that may pass; a 404 would fail again and is asked once', async (t) => {
  const early = server(t, [425, 200], 0)
  const read = outcome(checked('http://cache/a.bin'))
  await early.run(10, () => read.done)
  assert.deepEqual([read.value?.status, early.sent.length], [200, 2], '425 asked again')
  t.mock.restoreAll()
  const gone = server(t, [404], 0)
  const refused = outcome(checked('http://cache/a.bin'))
  await gone.run(10, () => refused.done)
  assert.deepEqual([refusedStatus(refused.error), gone.sent.length], [404, 1], '404 asked once')
})

test('a read whose quick tries are spent is refused with its last status', async (t) => {
  const { sent, run } = server(t, [503], 0)
  const read = outcome(checked('http://cache/a.bin'))
  await run(100, () => read.done)
  assert.equal(sent.length, QUICK_TRIES)
  assert.equal(refusedStatus(read.error), 503)
})

test('a body cut on its way is read again with its request, each byte given once', async (t) => {
  const cut = () =>
    new Response(
      new ReadableStream({
        start(body) {
          body.enqueue(new Uint8Array([1, 2]))
          body.error(new TypeError('network error'))
        },
      }),
    )
  const { sent } = server(t, [cut, 200], 0)
  const read = checked('http://cache/a.bin')
  const bytes = outcome(bytesOf(read))
  for (let i = 0; i < 50 && !bytes.done; i++) {
    t.mock.timers.tick(1)
    await new Promise(setImmediate)
  }
  assert.deepEqual([bytes.value, sent.length], [[1, 2, 3, 4], 2])
})

test('a range answered short of what it announced is read again', async (t) => {
  const range = (body: number[]) => () =>
    new Response(new Uint8Array(body), {
      status: 206,
      headers: { 'content-range': 'bytes 0-3/10' },
    })
  const { sent } = server(t, [range([1, 2]), range([1, 2, 3, 4])], 0)
  const bytes = outcome(bytesOf(checked('http://cache/a.bin', undefined, {})))
  for (let i = 0; i < 50 && !bytes.done; i++) {
    t.mock.timers.tick(1)
    await new Promise(setImmediate)
  }
  assert.deepEqual([bytes.value, sent.length], [[1, 2, 3, 4], 2])
})

test('offline, no request goes: every read waits for the platform to say it is back', async (t) => {
  const { sent, run } = server(t, [200])
  let online = false
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
  const platform = new EventTarget()
  Object.assign(globalThis, {
    addEventListener: platform.addEventListener.bind(platform),
    removeEventListener: platform.removeEventListener.bind(platform),
  })
  t.after(() => {
    delete (navigator as { onLine?: boolean }).onLine
    delete (globalThis as { addEventListener?: unknown }).addEventListener
    delete (globalThis as { removeEventListener?: unknown }).removeEventListener
  })
  const reads = [checked('http://cache/a.bin'), checked('http://cache/b.bin')].map(outcome)
  await run(9_000) // past the look of a platform that never says `online`
  assert.deepEqual([sent.length, link.waits()], [0, true], 'nothing sent, the network waited for')
  online = true
  platform.dispatchEvent(new Event('online'))
  await run(10, () => reads.every((read) => read.done))
  assert.deepEqual([sent.length, link.waits()], [2, false])
  assert.ok(reads.every((read) => read.value?.ok))
})

test('a burst of network failures closes the gate: one probe at a time, then all once it is answered', async (t) => {
  const { sent, run, answers } = server(t, ['network'], 0)
  const reads = Array.from({ length: 5 }, (_, i) => outcome(checked(`http://cache/${i}.bin`)))
  await run(300)
  assert.deepEqual(sent, [0, 0, 0, 0, 0], 'the first round, then none while the gate is closed')
  await run(75)
  assert.equal(sent.length, 6, 'its wait over (375 ms), one probe alone')
  answers[0] = 200 // the link is back
  await run(749)
  assert.equal(sent.length, 6, 'its probe failed: closed again, longer')
  await run(10, () => reads.every((read) => read.done))
  assert.deepEqual(sent.slice(6), [1_125, 1_125, 1_125, 1_125, 1_125], 'the probe, then all')
  assert.ok(reads.every((read) => read.value?.ok))
})
