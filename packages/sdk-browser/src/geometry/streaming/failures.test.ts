// A read that failed by a cause that may pass (the network, a 5xx, a rate limit), `checked`'s quick
// tries spent, is never given up: it waits 30 s, then 60 s, at most 2 min, spread, woken early once
// the platform says the network is back, its askers waiting on. A read that failed by a cause that
// would fail again (a 404) is asked again at once, as many times as its owner's tries allow, then
// given up; a wait its server asked (Retry-After) is the floor of every wait. No timer serves a wait
// of 0; the waits are one heap and one timer; a failure is said once: when its key is given up, or,
// for a key that waits or is tried without end, at its first failure.
import test from 'node:test'
import assert from 'node:assert/strict'
import { refusing, sha } from './failures.fixture.ts'
import { QUICK_TRIES } from '../cluster/readBackoff.ts'

/** `count` requests sent at `at`. */
const round = (at: number, count = QUICK_TRIES) => Array<number>(count).fill(at)

test('a read that fails by a cause that may pass is never given up: it waits 30 s, then 60 s, its asker waiting on, said once', async (t) => {
  const { streamer, sent, said, until, settle } = refusing(t, 503, ['a.bin'], undefined, 0)
  let settled = false
  const end = () => void (settled = true)
  void streamer.request(['a.bin'], { signal: streamer.signal }).then(end, end)
  await settle()
  assert.deepEqual(sent, round(0), 'its quick tries, then it waits')
  await until(67_500)
  // Math.random at 0: three quarters of 30 s, then of 60 s.
  assert.deepEqual(sent, [...round(0), ...round(22_500), ...round(67_500)], 'asked again, later')
  assert.deepEqual(
    [settled, streamer.failed('a.bin'), streamer.loading('a.bin')],
    [false, false, true],
  )
  assert.deepEqual(said, ['a.bin'], 'said at its first failure alone')
})

test('a read waiting on a cause that may pass is asked again at once when the platform says the network is back', async (t) => {
  const platform = new EventTarget()
  Object.assign(globalThis, {
    addEventListener: platform.addEventListener.bind(platform),
    removeEventListener: platform.removeEventListener.bind(platform),
  })
  t.after(() => {
    delete (globalThis as { addEventListener?: unknown }).addEventListener
    delete (globalThis as { removeEventListener?: unknown }).removeEventListener
  })
  const { streamer, sent, until, settle } = refusing(t, 503)
  const bytes = new Uint8Array([7, 0, 0, 0])
  const read = streamer.readBytes('a.bin', streamer.signal)
  await settle()
  await until(5_000)
  t.mock.method(globalThis, 'fetch', async () => (sent.push(5_000), new Response(bytes)))
  streamer.admit([{ url: 'a.bin', bytes: 4, sha256: await sha(bytes) }])
  platform.dispatchEvent(new Event('online'))
  await until(5_250)
  assert.deepEqual([...(await read)], [7, 0, 0, 0])
  assert.deepEqual(sent, [...round(0), 5_000], 'asked again at once, not at its wait’s end')
})

test('a read that failed lands once its source answers: its asker never told it failed', async (t) => {
  const { streamer, until, settle } = refusing(t, 503)
  const bytes = new Uint8Array([7, 0, 0, 0])
  const read = streamer.readBytes('a.bin', streamer.signal)
  await settle()
  t.mock.method(globalThis, 'fetch', async () => new Response(bytes))
  streamer.admit([{ url: 'a.bin', bytes: 4, sha256: await sha(bytes) }])
  await until(22_500)
  assert.deepEqual([...(await read)], [7, 0, 0, 0])
  assert.equal(streamer.stats().failed, 0, 'its failures in a row are over')
})

test('a read the server does not hold (404) is asked again at once, its three tries, then given up for good, said once', async (t) => {
  const { streamer, sent, said, until } = refusing(t, 404)
  await assert.rejects(
    streamer.request(['a.bin'], { signal: streamer.signal }),
    /PAGE_STREAM_FAILED.*after 4 attempts/,
  )
  await until(10_000)
  await assert.rejects(
    streamer.request(['a.bin'], { signal: streamer.signal }),
    /PAGE_STREAM_FAILED/,
  )
  assert.deepEqual([sent, said, streamer.failed('a.bin')], [round(0, 4), ['a.bin'], true])
})

test('a read that fails and then lands before its tries are spent is never said', async (t) => {
  const { streamer, said, until, settle } = refusing(t, 404, ['a.bin'], { 'retry-after': '1' }, 3)
  const read = streamer.readBytes('a.bin', streamer.signal)
  await settle()
  const bytes = new Uint8Array([7, 0, 0, 0])
  t.mock.method(globalThis, 'fetch', async () => new Response(bytes))
  streamer.admit([{ url: 'a.bin', bytes: 4, sha256: await sha(bytes) }])
  await until(1_500)
  assert.deepEqual([...(await read)], [7, 0, 0, 0])
  assert.deepEqual(said, [], 'it passed: nothing to say')
})

test('a negative count tries a cause that would fail again without end, its asker still waiting, said once', async (t) => {
  const { streamer, sent, said, until, settle } = refusing(
    t,
    404,
    ['a.bin'],
    { 'retry-after': '1' },
    -1,
  )
  let settled = false
  const end = () => void (settled = true)
  void streamer.request(['a.bin'], { signal: streamer.signal }).then(end, end)
  await settle()
  await until(10_000)
  assert.ok(sent.length >= 10, `${sent.length} requests`)
  assert.deepEqual(said, ['a.bin'], 'said at its first failure alone')
  assert.deepEqual([settled, streamer.loading('a.bin')], [false, true])
})

test('a read waiting its turn whose last asker lets go is dropped: never asked again', async (t) => {
  const { streamer, sent, until, settle } = refusing(t, 503)
  const leaving = new AbortController()
  const read = streamer.readBytes('a.bin', leaving.signal)
  await settle()
  leaving.abort()
  await assert.rejects(read, { name: 'AbortError' })
  await until(60_000)
  assert.deepEqual([sent, streamer.loading('a.bin')], [round(0), false])
})

test('thirty thousand failed reads set no timer: each asked again at once', async (t) => {
  const urls = Array.from({ length: 30_000 }, (_, i) => `p${i}.bin`)
  const { streamer, sent, settle } = refusing(t, 404, urls, undefined, 1)
  const armed = t.mock.method(globalThis, 'setTimeout')
  void streamer.request(urls, { signal: streamer.signal }).catch(() => {})
  await settle()
  assert.deepEqual([sent.length, streamer.stats().failed], [2 * urls.length, urls.length])
  assert.equal(armed.mock.callCount(), 0, 'no timer: a wait of 0 is none')
})

test('thirty thousand reads whose server asked a wait share one timer', async (t) => {
  const urls = Array.from({ length: 30_000 }, (_, i) => `p${i}.bin`)
  const { streamer, sent, until, settle } = refusing(t, 404, urls, { 'retry-after': '1' }, 1)
  const armed = t.mock.method(globalThis, 'setTimeout')
  void streamer.request(urls, { signal: streamer.signal }).catch(() => {})
  await settle()
  assert.deepEqual([sent.length, streamer.stats().failed], [urls.length, urls.length])
  assert.equal(armed.mock.callCount(), 1, 'one timer, set for the first wait')
  await until(1_250)
  assert.equal(sent.length, 2 * urls.length, 'each asked again once its wait ended')
})

test('a Retry-After is the floor of every wait, the quick ones and the long', async (t) => {
  const { streamer, sent, clock } = refusing(t, 429, ['a.bin'], { 'retry-after': '9' })
  void streamer.request(['a.bin'], { signal: streamer.signal }).catch(() => {})
  // A quick wait holds its transfer: the clock moves on whether or not the streamer is idle.
  for (let turn = 0; turn < 8; turn++) await new Promise(setImmediate)
  for (; clock.now < 70_000;) {
    clock.now += 250
    t.mock.timers.tick(250)
    for (let turn = 0; turn < 8; turn++) await new Promise(setImmediate)
  }
  const quick = [0, 9_000, 18_000, 27_000, 36_000, 45_000]
  assert.deepEqual(sent, [...quick, 67_500], 'never sooner than the server said')
})

test('a failure is said at its first failure, and again only once its page landed and fails anew', async (t) => {
  const { streamer, said, until, settle } = refusing(t, 503)
  const first = streamer.request(['a.bin'], { signal: streamer.signal })
  await settle()
  await until(2_000)
  assert.deepEqual(said, ['a.bin'], 'said at its first failure, not once a try')
  const bytes = new Uint8Array([7, 0, 0, 0])
  t.mock.method(globalThis, 'fetch', async () => new Response(bytes))
  streamer.admit([{ url: 'a.bin', bytes: 4, sha256: await sha(bytes) }])
  await until(22_500) // it is asked again when its wait ends
  await first // and lands, its bytes checked off the clock the test moves
  assert.equal(streamer.has('a.bin'), true, 'landed: its failures in a row are over')
  streamer.forget(['a.bin'])
  streamer.admit([{ url: 'a.bin', bytes: 4, sha256: 'other' }])
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }))
  void streamer.request(['a.bin'], { signal: streamer.signal }).catch(() => {})
  await settle()
  await until(30_000)
  assert.deepEqual(said, ['a.bin', 'a.bin'], 'fails anew: said again')
})
