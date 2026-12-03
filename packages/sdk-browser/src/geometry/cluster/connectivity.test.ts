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

/** The address a probe asked, its own query (`t3d-probe`) set apart. */
const asked = (url: string | URL | Request) => {
  const address = new URL(String(url instanceof Request ? url.url : url))
  const own = address.searchParams.get('t3d-probe')
  address.searchParams.delete('t3d-probe')
  return { address: address.href, own }
}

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
  assert.deepEqual(
    [sent, probes],
    [[0], Array(4).fill(8_000)],
    'its request, then the gate’s probe: its address and its root, two asks each',
  )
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
  assert.deepEqual(
    [sent, probes],
    [[0, 0, 0, 0, 0], Array(4).fill(375)],
    'no read sent while it is closed',
  )
  answers[0] = 200 // the link is back
  await run(749)
  assert.equal(sent.length, 5, 'its probe failed: closed again, longer')
  await run(10, () => reads.every((read) => read.done))
  assert.deepEqual(
    [probes, sent.slice(5)],
    [[...Array(4).fill(375), 1_125], Array(5).fill(1_125)],
    'then all',
  )
  assert.ok(reads.every((read) => read.value?.ok))
  const probe = asked.find(({ init }) => init.method === 'HEAD')
  assert.deepEqual(probe, undefined, 'a probe is no read: never among the asked reads')
})

test('a gate’s probe is a GET of the first byte in cors, past every cache, to the first address that failed while none answered', async (t) => {
  const { fetched, run } = server(t, ['network', 'network', 'network', 200], 0)
  const reads = ['a', 'b', 'c'].map((name) => outcome(checked(`http://probe/${name}.bin`)))
  await run(400, () => reads.every((read) => read.done))
  const probe = fetched.mock.calls.find(({ arguments: [, init] }) => init?.cache === 'no-store')!
  const [url, init] = probe.arguments
  // A single Range is safelisted: no preflight. Redirects followed: the Fetch standard's main fetch
  // fails a cross-origin no-cors request of another redirect mode — the HEAD after it would.
  const range = new Headers(init?.headers).get('range')
  const sent = [asked(url).address, init?.method, init?.mode, init?.cache, range, init?.redirect]
  assert.deepEqual(sent, ['http://probe/a.bin', 'GET', 'cors', 'no-store', 'bytes=0-0', undefined])
  // Its load's own prefix, then its count: no address an earlier load's cache holds.
  assert.match(asked(url).own ?? '', /^[\da-z-]+-\d+$/, 'an address of its own: no cache holds it')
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
  const probe = fetched.mock.calls.find(({ arguments: [, init] }) => init?.cache === 'no-store')!
  assert.equal(asked(probe.arguments[0]).address, `${origin}/x.bin`, 'the last that answered')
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
    if (init.cache !== 'no-store') return new Response('ok')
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
    // GET and HEAD alike, whatever the query: a blocker blocks by path.
    if (new URL(url).pathname.endsWith('banner.bin')) throw new TypeError('Failed to fetch')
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
  const probe = fetched.mock.calls.find(({ arguments: [, init] }) => init?.cache === 'no-store')!
  assert.equal(asked(probe.arguments[0]).address, 'http://known/x.bin')
})

/** The probes of a gate a burst closed on `origin`, its probes answered by `answer`: whether a
 *  read of it went, and in what modes they asked. */
async function probed(
  t: Parameters<typeof server>[0],
  origin: string,
  answer: (mode?: RequestMode) => boolean,
) {
  const reply = (_: string, init: RequestInit) => {
    if (init.cache !== 'no-store') return new Response('ok')
    if (!answer(init.mode)) throw new TypeError('Failed to fetch')
    return new Response(null, { status: init.mode === 'cors' ? 206 : 200 })
  }
  const { run, fetched } = server(t, [reply], 0)
  burst(origin)
  const read = outcome(checked(`${origin}/a.bin`))
  await run(2_000, () => read.done)
  const modes = fetched.mock.calls
    .filter(({ arguments: [, init] }) => init?.cache === 'no-store')
    .map(({ arguments: [, init] }) => init?.mode)
  return { went: read.done, modes }
}

test('a probe answered by its cors GET opens the gate: a CORS rule allowing GET alone, a page isolated cross-origin', async (t) => {
  // HEAD refused by the rule, no-cors refused by COEP require-corp: the cors GET alone answers.
  assert.deepEqual(await probed(t, 'http://getonly', (mode) => mode === 'cors'), {
    went: true,
    modes: ['cors'],
  })
})

test('a probe its cors GET fails but its no-cors HEAD answers opens the gate: an address that sends no CORS', async (t) => {
  assert.deepEqual(await probed(t, 'http://nocors', (mode) => mode === 'no-cors'), {
    went: true,
    modes: ['cors', 'no-cors'],
  })
})

test('a probe both requests fail leaves the gate closed', async (t) => {
  const { went, modes } = await probed(t, 'http://neither', () => false)
  assert.deepEqual(
    [went, modes.slice(0, 2), link.waits() !== undefined],
    [false, ['cors', 'no-cors'], true],
  )
})

test('reads that ask their origin’s probe at once share one', async (t) => {
  const { probes } = server(t, [200], 0)
  link.failed('http://shared', 'http://shared/a.bin')
  const answers = await Promise.all([link.probe('http://shared'), link.probe('http://shared')])
  assert.deepEqual([answers, probes.length], [[true, true], 1])
})

test('on a page isolated cross-origin, a signed address its probe’s own query breaks is asked once more as it is, in cors', async (t) => {
  // The extra query breaks the signature: a 403 with no CORS fails the cors GET, and COEP
  // require-corp the no-cors HEAD; the address as it is answers its 403 with CORS.
  const signed = 'http://signed/a.bin?X-Amz-Signature=f00'
  const reply = (url: string, init: RequestInit) => {
    if (init.cache === 'no-store' && asked(url).own) throw new TypeError('Failed to fetch')
    return new Response(null, { status: 403 })
  }
  const { fetched } = server(t, [reply], 0)
  link.failed('http://signed', signed)
  assert.equal(await link.probe('http://signed'), false, 'not isolated: no third try')
  assert.ok(fetched.mock.calls.every(({ arguments: [url] }) => asked(url).own))
  Object.defineProperty(globalThis, 'crossOriginIsolated', { configurable: true, value: true })
  t.after(() => Reflect.deleteProperty(globalThis, 'crossOriginIsolated'))
  assert.equal(await link.probe('http://signed'), true)
  const last = fetched.mock.calls.at(-1)!.arguments
  assert.deepEqual([last[0], last[1]?.mode], [signed, 'cors'], 'the address as it is')
})

test(
  'a read’s address that answers its probe late, after its origin, is judged by it: CORS or refused, never a block',
  { timeout: 10_000 },
  async (t) => {
    const url = 'https://slow-address.example/data/a.bin'
    t.mock.method(globalThis, 'fetch', (asked: string) =>
      String(asked).startsWith(url)
        ? new Promise((answer) => setTimeout(() => answer(new Response(null)), 1_500))
        : Promise.resolve(new Response(null)),
    )
    assert.equal(await link.judge('https://slow-address.example', url), 'address')
  },
)

test('a judgement decided lets go of the probe it no longer needs: no request left open behind it', async (t) => {
  const url = 'https://losing.example/dist/a.js'
  const held: AbortSignal[] = []
  t.mock.method(globalThis, 'fetch', (asked: string, init: RequestInit = {}) => {
    if (!String(asked).startsWith(url)) return Promise.resolve(new Response(null))
    held.push(init.signal!)
    return new Promise((_, reject) =>
      init.signal!.addEventListener('abort', () => reject(new TypeError('Failed to fetch'))),
    )
  })
  assert.equal(await link.judge('https://losing.example', url, undefined, true), 'origin')
  await new Promise(setImmediate)
  assert.deepEqual(
    held.map((signal) => signal.aborted),
    [true],
    'its address’s probe aborted',
  )
})
