// THE CONNECTIVITY GATES, one per origin: a burst of network failures, or one while offline, closes
// an origin's gate — one probe at a time then —; offline alone sends every request still (a local
// server answers); an answer opens the gate, its closings forgotten only once it stayed open; a
// probe let go frees its place, its failure no try of its read; an origin cut off alone fails its
// reads, named, while the others answer; a gate that opens wakes what waits on the network.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checked } from './checked.ts'
import { link, onLinkBack } from './connectivity.ts'
import { QUICK_TRIES } from './readBackoff.ts'
import { outcome, platform, server } from './checked.fixture.ts'

const network = () => {
  throw new TypeError('Failed to fetch')
}

test('offline, a server that answers is asked at once: a local server or a cache still serves', async (t) => {
  const { state } = platform(t)
  state.online = false
  const { sent, run } = server(t, [200])
  const read = outcome(checked('http://local/a.bin'))
  await run(10, () => read.done)
  assert.deepEqual([sent, read.value?.ok], [[0], true])
})

test('offline, a network failure closes the gate at once: a probe every 8 s, all again at `online`', async (t) => {
  const { state, back } = platform(t)
  state.online = false
  const { sent, run, answers } = server(t, ['network'], 0)
  const read = outcome(checked('http://offline/a.bin'))
  await run(10_000)
  assert.deepEqual(sent, [0, 8_000], 'its first request, then the probe of the gate’s wait')
  assert.equal(link.waits(), true, 'the network waited for')
  answers[0] = 200
  back()
  await run(10, () => read.done)
  assert.deepEqual([sent, read.value?.ok, link.waits()], [[0, 8_000, 10_000], true, false])
})

test('a burst of network failures closes the gate: one probe at a time, then all once it is answered', async (t) => {
  const { sent, run, answers } = server(t, ['network'], 0)
  const reads = Array.from({ length: 5 }, (_, i) => outcome(checked(`http://burst/${i}.bin`)))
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

test('a probe’s failure is its gate’s, no try of its read: a read outlives a dead link', async (t) => {
  const { sent, run, answers } = server(t, ['network'], 0)
  const read = outcome(checked('http://probe/a.bin'))
  await run(60_000)
  assert.ok(sent.length > QUICK_TRIES, `${sent.length} requests, none refused it`)
  assert.equal(read.done, false, 'it waits on the network')
  answers[0] = 200
  await run(9_000, () => read.done)
  assert.equal(read.value?.ok, true)
})

test('an answer does not forget a gate’s closings: only a gate that stayed open 8 s does', async (t) => {
  const { clock } = server(t, [200], 0)
  const origin = 'http://flap'
  const burst = () => [0, 1, 2].forEach(() => link.failed(origin, {}))
  /** When the gate's wait ends: the first ms a read goes through it. */
  const reopens = () => {
    const stop = new AbortController()
    t.after(() => stop.abort())
    const from = clock.now
    while (link.ready(origin, {}, stop.signal)) clock.now++
    return clock.now - from
  }
  burst()
  assert.equal(reopens(), 375, 'closed once')
  link.answered(origin) // its probe answered, from a cache
  burst()
  assert.equal(reopens(), 750, 'closed again at once: longer, not 375 ms again')
  link.answered(origin)
  clock.now += 8_000
  burst()
  assert.equal(reopens(), 375, 'open 8 s: its closings forgotten')
  link.answered(origin)
})

test('a probe let go before its request frees its place: another read goes', async (t) => {
  const { run } = server(t, [200], 0)
  ;[0, 1, 2].forEach(() => link.failed('http://drop', {})) // a burst: the gate closed
  const leaving = { aborted: false, reason: new Error('left'), throwIfAborted() {} }
  Object.assign(leaving, { addEventListener() {}, removeEventListener() {} })
  const left = outcome(checked('http://drop/a.bin', leaving as unknown as AbortSignal))
  // A signal of its own too: the two wake in the order they came, the one let go first.
  const staying = outcome(checked('http://drop/b.bin', new AbortController().signal))
  await run(300)
  leaving.aborted = true // as its wait ends: it is chosen as the probe, then let go
  await run(2_000, () => staying.done)
  assert.match(String(left.error), /left/)
  assert.equal(staying.value?.ok, true, 'the gate not left closed behind it')
})

test('an origin cut off alone fails its reads, named, while the others answer: not the network', async (t) => {
  const answer = (url: string) => (url.includes('dead') ? network() : new Response('ok'))
  const { run } = server(t, [answer], 0)
  const dead = [0, 1, 2].map((i) => outcome(checked(`http://dead/${i}.bin`)))
  await run(1)
  const good = outcome(checked('http://good/a.bin'))
  await run(100, () => good.done && dead.every((read) => read.done))
  assert.equal(good.value?.ok, true, 'the other origin answers, no wait')
  assert.match(String(dead[0].error), /cannot reach http:\/\/dead: network or CORS/)
  assert.deepEqual(
    [(dead[0].error as { details: { linkUp: boolean } }).details.linkUp, link.waits()],
    [true, false],
    'the network is up: not what the world waits for',
  )
})

test('a gate that opens wakes what waits on the network', async (t) => {
  server(t, [200], 0)
  let told = 0
  const stop = onLinkBack(() => told++)
  t.after(stop)
  ;[0, 1, 2].forEach(() => link.failed('http://wake', {}))
  assert.equal(told, 0)
  link.answered('http://wake')
  assert.equal(told, 1)
})
