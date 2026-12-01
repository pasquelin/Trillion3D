// THE CONNECTIVITY GATES, one per origin: a burst of network failures, one while offline, or a read's
// quick tries spent on the network close an origin's gate; its reads wait, never probing: the gate
// sends its own probe, a HEAD past every cache, at the end of each wait — answered, it opens; failed,
// it closes again, longer. Offline alone sends every request still (a local server answers); an
// ordinary answer, maybe a cache's, opens no gate; closings are forgotten once a gate stayed open; a
// read that fails once a probe reached its server is its origin cut off, refused at once by name; a
// gate that opens wakes what waits on the network.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checked } from './checked.ts'
import { link, onLinkBack } from './connectivity.ts'
import { outcome, platform, server } from './checked.fixture.ts'

test('offline, a server that answers is asked at once: a local server or a cache still serves', async (t) => {
  const { state } = platform(t)
  state.online = false
  const { sent, run } = server(t, [200])
  const read = outcome(checked('http://local/a.bin'))
  await run(10, () => read.done)
  assert.deepEqual([sent, read.value?.ok], [[0], true])
})

test('offline, a network failure closes the gate at once: its probe every 8 s, all again at `online`', async (t) => {
  const { state, back } = platform(t)
  state.online = false
  const { sent, probes, run, answers } = server(t, ['network'], 0)
  const read = outcome(checked('http://offline/a.bin'))
  await run(10_000)
  assert.deepEqual([sent, probes], [[0], [8_000]], 'its request, then the gate’s own probe')
  assert.equal(link.waits(), true, 'the network waited for')
  answers[0] = 200
  back()
  await run(10, () => read.done)
  assert.deepEqual([sent, read.value?.ok, link.waits()], [[0, 10_000], true, false])
})

test('a burst of network failures closes the gate: its probe alone at each wait’s end, then all', async (t) => {
  const { sent, probes, asked, run, answers } = server(t, ['network'], 0)
  const reads = Array.from({ length: 5 }, (_, i) => outcome(checked(`http://burst/${i}.bin`)))
  await run(375)
  assert.deepEqual([sent, probes], [[0, 0, 0, 0, 0], [375]], 'no read sent while it is closed')
  answers[0] = 200 // the link is back
  await run(749)
  assert.equal(sent.length, 5, 'its probe failed: closed again, longer')
  await run(10, () => reads.every((read) => read.done))
  assert.deepEqual([probes, sent.slice(5)], [[375, 1_125], Array(5).fill(1_125)], 'then all')
  assert.ok(reads.every((read) => read.value?.ok))
  const probe = asked.find(({ init }) => init.method === 'HEAD')
  assert.deepEqual(probe, undefined, 'a probe is no read: never among the asked reads')
})

test('a probe is a HEAD past every cache, no-cors, to the address that failed', async (t) => {
  const { fetched, run } = server(t, ['network', 'network', 'network', 200], 0)
  const read = outcome(checked('http://probe/a.bin')) // three failures: a burst
  await run(400, () => read.done)
  const probe = fetched.mock.calls.find(({ arguments: [, init] }) => init?.method === 'HEAD')!
  const [url, init] = probe.arguments
  assert.deepEqual([url, init?.mode, init?.cache], ['http://probe/a.bin', 'no-cors', 'no-store'])
})

test('a read outlives a dead link: its tries spent on the network, it waits on its gate', async (t) => {
  const { sent, probes, run, answers } = server(t, ['network'], 0)
  const read = outcome(checked('http://dead/a.bin'))
  await run(60_000)
  assert.deepEqual([read.done, sent.length], [false, 3], 'its burst, then none: it waits')
  assert.ok(probes.length > 5, `${probes.length} probes, no read`)
  answers[0] = 200
  await run(9_000, () => read.done)
  assert.equal(read.value?.ok, true)
})

test('an ordinary answer opens no gate — a cache may have given it —: its probe alone does', async (t) => {
  const { run, probes } = server(t, [200], 0)
  const origin = 'http://cached'
  ;[0, 1, 2].forEach(() => link.failed(origin, `${origin}/a.bin`)) // a burst
  link.answered(origin) // an answer from the HTTP cache, of a read sent before
  assert.equal(link.waits(), true, 'still closed')
  const read = outcome(checked(`${origin}/a.bin`))
  await run(400, () => read.done)
  assert.deepEqual([probes, read.value?.ok], [[375], true], 'opened by its probe')
})

test('a gate’s closings are forgotten only once it stayed open 8 s', async (t) => {
  const { run, clock } = server(t, [200], 0)
  const origin = 'http://flap'
  const burstAndWait = async () => {
    const at = clock.now
    ;[0, 1, 2].forEach(() => link.failed(origin, `${origin}/a.bin`))
    const read = outcome(checked(`${origin}/a.bin`))
    await run(9_000, () => read.done)
    return clock.now - at
  }
  assert.equal(await burstAndWait(), 375, 'closed once')
  assert.equal(await burstAndWait(), 750, 'closed again soon after: longer, not 375 ms again')
  clock.now += 8_000
  assert.equal(await burstAndWait(), 375, 'open 8 s: its closings forgotten')
})

test('a read that fails once a probe reached its server is its origin cut off, refused at once by name', async (t) => {
  const { sent, run, reachable } = server(t, ['network'], 0)
  reachable.now = true // the server answers a no-cors HEAD: CORS, or a refusal, fails the reads
  const read = outcome(checked('http://cors/a.bin'))
  await run(1_000, () => read.done)
  assert.match(String(read.error), /cannot read http:\/\/cors: CORS or refused/)
  const { details } = read.error as { details: { status: null; cutOff: boolean } }
  assert.deepEqual([details.status, details.cutOff, sent.length], [null, true, 4], 'no wait more')
})

test('a gate that opens wakes what waits on the network', async (t) => {
  const { run } = server(t, [200], 0)
  let told = 0
  const stop = onLinkBack(() => told++)
  t.after(stop)
  ;[0, 1, 2].forEach(() => link.failed('http://wake', 'http://wake/a.bin'))
  const read = outcome(checked('http://wake/a.bin'))
  assert.equal(told, 0)
  await run(400, () => read.done)
  assert.equal(told, 1, 'told as its probe opened it')
})
