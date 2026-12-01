// THE CONNECTIVITY GATES, one per origin, about the network alone: a burst of network failures, one
// while offline, or a read's quick tries spent on the network close an origin's gate; its reads wait,
// never probing: the gate sends its own probe, a HEAD past every cache, at the end of each wait —
// answered, it opens; failed, it closes again, longer, unless the platform opened it meanwhile.
// Offline alone sends every request still (a local server answers); an ordinary answer, maybe a
// cache's, opens no gate; closings are forgotten once a gate stayed open; a closed gate nobody waits
// on is let go.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checked } from './checked.ts'
import { link } from './connectivity.ts'
import { outcome, platform, server } from './checked.fixture.ts'

/** Three different addresses of `origin` failed by the network at once: a burst. */
const burst = (origin: string) =>
  ['a', 'b', 'c'].forEach((name) => link.failed(origin, `${origin}/${name}.bin`))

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
  assert.equal(link.waits(), 'offline', 'its host waited on')
  answers[0] = 200
  back()
  await run(10, () => read.done)
  assert.deepEqual([sent, read.value?.ok, link.waits()], [[0, 10_000], true, undefined])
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

test('a gate’s probe is a HEAD past every cache, no-cors, to its origin’s root while none answered', async (t) => {
  const { fetched, run } = server(t, ['network', 'network', 'network', 200], 0)
  const reads = ['a', 'b', 'c'].map((name) => outcome(checked(`http://probe/${name}.bin`)))
  await run(400, () => reads.every((read) => read.done))
  const probe = fetched.mock.calls.find(({ arguments: [, init] }) => init?.method === 'HEAD')!
  const [url, init] = probe.arguments
  // Its redirects followed: the Fetch standard's main fetch fails a cross-origin no-cors request of
  // another redirect mode (`manual`, `error`) with a network error — every probe of a CDN would.
  const sent = [url, init?.mode, init?.cache, init?.redirect]
  assert.deepEqual(sent, ['http://probe/', 'no-cors', 'no-store', undefined])
})

test('one address failing again and again is no burst: its origin’s gate stays open', async (t) => {
  server(t, [200], 0)
  ;[0, 1, 2, 3].forEach(() => link.failed('http://one', 'http://one/a.bin'))
  assert.equal(link.waits(), undefined)
})

test('a read outlives a dead link: its tries spent on the network, it waits on its gate', async (t) => {
  const { sent, probes, run, answers } = server(t, ['network'], 0)
  const read = outcome(checked('http://dead/a.bin'))
  await run(60_000)
  assert.deepEqual([read.done, sent.length], [false, 6], 'its tries, then none: it waits')
  assert.ok(probes.length > 5, `${probes.length} probes, no read`)
  answers[0] = 200
  await run(9_000, () => read.done)
  assert.equal(read.value?.ok, true)
})

test('an ordinary answer opens no gate — a cache may have given it —: its probe, to that address, does', async (t) => {
  const { run, probes, fetched } = server(t, [200], 0)
  const origin = 'http://cached'
  burst(origin)
  link.answered(origin, `${origin}/x.bin`) // an answer from the HTTP cache, of a read sent before
  assert.equal(link.waits(), 'cached', 'still closed')
  const read = outcome(checked(`${origin}/a.bin`))
  await run(400, () => read.done)
  assert.deepEqual([probes, read.value?.ok], [[375], true], 'opened by its probe')
  const probe = fetched.mock.calls.find(({ arguments: [, init] }) => init?.method === 'HEAD')!
  assert.equal(probe.arguments[0], `${origin}/x.bin`, 'the last address that answered: neutral')
  assert.equal(probe.arguments[1]?.mode, 'cors', 'a CORS read reached it: a HEAD asks no preflight')
})

test('a gate’s closings are forgotten only once it stayed open 8 s', async (t) => {
  const { run, clock } = server(t, [200], 0)
  const origin = 'http://flap'
  const burstAndWait = async () => {
    const at = clock.now
    burst(origin)
    const read = outcome(checked(`${origin}/a.bin`))
    await run(9_000, () => read.done)
    return clock.now - at
  }
  assert.equal(await burstAndWait(), 375, 'closed once')
  assert.equal(await burstAndWait(), 750, 'closed again soon after: longer, not 375 ms again')
  clock.now += 8_000
  assert.equal(await burstAndWait(), 375, 'open 8 s: its closings forgotten')
})

test('a closed gate nobody waits on is let go: the world waits on no host', async (t) => {
  server(t, [200], 0)
  burst('http://gone')
  const leave = new AbortController()
  const read = outcome(checked('http://gone/a.bin', leave.signal))
  await new Promise(setImmediate)
  assert.equal(link.waits(), 'gone', 'waited on, by its host')
  leave.abort()
  await new Promise(setImmediate)
  assert.deepEqual([read.done, link.waits()], [true, undefined])
})

test('a probe that fails once the platform opened its gate leaves it open', async (t) => {
  const { back } = platform(t)
  const { run, fetched } = server(t, ['network'], 0)
  burst('http://late')
  const read = outcome(checked('http://late/a.bin'))
  await run(375) // its probe goes, and fails
  let failProbe = () => {}
  fetched.mock.mockImplementation(async (_: string, init: RequestInit = {}) => {
    if (init.method !== 'HEAD') return new Response('ok')
    return new Promise<Response>(
      (_, fail) => (failProbe = () => fail(new TypeError('Failed to fetch'))),
    )
  })
  await run(750) // the next probe, pending
  back() // the platform says the network is back: the gate opens, the read goes
  await run(10, () => read.done)
  let told = 0
  t.after(link.listen(() => told++))
  failProbe()
  await run(10)
  assert.deepEqual([read.value?.ok, link.waits()], [true, undefined], 'open, its probe too late')
  assert.equal(told, 0, 'not closed again for a moment: no flicker of the network step')
})

test('a gate closed by reads let go during their quick waits is let go once its wait ends', async (t) => {
  const { run } = server(t, ['network'])
  const leave = new AbortController()
  ;['a', 'b', 'c'].forEach(
    (name) => void checked(`http://stale/${name}.bin`, leave.signal).catch(() => {}),
  )
  await run(1) // a burst: closed; each read in its quick wait
  leave.abort()
  await run(2_000)
  assert.equal(link.waits(), undefined, 'nobody waits: no host waited on')
})

test('one blocked address leaves its origin open: a good address goes on, the blocked one is cut off by name', async (t) => {
  const answer = (url: string) => {
    if (url.endsWith('banner.bin')) throw new TypeError('Failed to fetch') // GET and HEAD alike
    return new Response('ok')
  }
  const { run } = server(t, [answer], 0)
  const banner = outcome(checked('http://cdn/banner.bin'))
  await run(10)
  const good = outcome(checked('http://cdn/good.bin'))
  await run(20_000, () => banner.done && good.done)
  assert.equal(good.value?.ok, true, 'never stuck behind it')
  assert.match(String(banner.error), /cannot read http:\/\/cdn\/banner\.bin: blocked or refused/)
  assert.equal(link.waits(), undefined)
})

test('the address an origin answered before any failure is its gate’s neutral probe', async (t) => {
  const { run, fetched } = server(t, [200], 0)
  await checked('http://known/x.bin') // answered before its first failure
  burst('http://known')
  const read = outcome(checked('http://known/a.bin'))
  await run(400, () => read.done)
  const probe = fetched.mock.calls.find(({ arguments: [, init] }) => init?.method === 'HEAD')!
  assert.equal(probe.arguments[0], 'http://known/x.bin')
})

test('a page isolated cross-origin asks a failed no-cors probe again in cors', async (t) => {
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { protocol: 'https:', origin: 'https://page', href: 'https://page/' },
  })
  Object.defineProperty(globalThis, 'crossOriginIsolated', { configurable: true, value: true })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'location')
    Reflect.deleteProperty(globalThis, 'crossOriginIsolated')
  })
  // COEP require-corp: a no-cors answer without Cross-Origin-Resource-Policy is a network error.
  const answer = (_: string, init: RequestInit) => {
    if (init.method === 'HEAD' && init.mode === 'no-cors')
      throw new TypeError('blocked by response')
    return new Response('ok')
  }
  const { run, fetched } = server(t, [answer], 0)
  burst('https://cdn.isolated')
  const read = outcome(checked('https://cdn.isolated/a.bin'))
  await run(400, () => read.done)
  const modes = fetched.mock.calls
    .filter(({ arguments: [, init] }) => init?.method === 'HEAD')
    .map(({ arguments: [, init] }) => init?.mode)
  assert.deepEqual([modes, read.value?.ok], [['no-cors', 'cors'], true])
})
