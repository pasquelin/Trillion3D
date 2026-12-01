// An outage is no address cut off: a read the network fails waits at its gate, whatever its gate
// lived through — let go and opened again, what it knew kept —, whatever its origin answered just
// before, and while the platform says it is offline; it goes on once the network is back. A long
// body cut and taken up time after time never piles its cuts into a refusal.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checked, refusedStatus } from './checked.ts'
import { link } from './connectivity.ts'
import { bytesOf, outcome, platform, server, type Answer } from './checked.fixture.ts'

/** A server that answers while `state.down` is false, and whose network fails else, its probes too. */
function outage(t: Parameters<typeof server>[0], random = 0) {
  const state = { down: false }
  const answer: Answer = () => {
    if (state.down) throw new TypeError('Failed to fetch')
    return new Response('ok')
  }
  return { ...server(t, [answer], random), state }
}

test('a read the network fails waits on through its gate let go: never cut off by an outage', async (t) => {
  const { run, state } = outage(t, 0.5)
  ;['x', 'y', 'z'].forEach((name) => link.failed('http://h1', `http://h1/${name}.bin`))
  const seen = outcome(checked('http://h1/seen.bin')) // a burst closed it, its probe opens it
  await run(1_000, () => seen.done) // its origin reached: its gate knows when
  state.down = true
  const read = outcome(checked('http://h1/a.bin'))
  await run(10)
  link.close('http://h1', 'http://h1/c.bin') // another read spent its tries: closed
  const leave = new AbortController()
  void checked('http://h1/b.bin', leave.signal).catch(() => {})
  await run(10)
  leave.abort() // its one waiter leaves: the gate is let go
  await run(60_000)
  assert.deepEqual([read.done, read.error], [false, undefined], 'it waits: no cut-off')
  state.down = false
  await run(9_000, () => read.done)
  assert.equal(read.value?.ok, true)
})

test('an answer just before an outage does not make the outage a block: the read waits on', async (t) => {
  const { run, state } = outage(t)
  state.down = true
  const read = outcome(checked('http://h2/a.bin'))
  await run(1) // its first failure
  state.down = false
  await checked('http://h2/seen.bin') // its origin answers once more…
  state.down = true // …then the outage
  await run(60_000)
  assert.deepEqual([read.done, read.error], [false, undefined], 'its origin’s probe failed too')
  state.down = false
  await run(9_000, () => read.done)
  assert.equal(read.value?.ok, true)
})

test('offline, a read is never suspected: it waits on its gate, what a service worker answers aside', async (t) => {
  const { state: online } = platform(t)
  // A service worker answers what it holds; the network fails the rest.
  const answer: Answer = (url) => {
    if (url.endsWith('a.bin')) throw new TypeError('Failed to fetch')
    return new Response('ok')
  }
  const { run } = server(t, [answer], 0)
  online.online = false
  // Its gate closed at its first failure, its probe of the origin's root answered by the service
  // worker: its origin counts reached, its read fails on.
  const read = outcome(checked('http://h3/a.bin'))
  await run(60_000)
  assert.deepEqual([read.done, read.error], [false, undefined])
})

/** A body of `byte` alone, cut on its way once it is given. */
const cutAfter = (byte: number) => {
  let given = false
  return new ReadableStream({
    pull(body) {
      if (given) return body.error(new TypeError('network error'))
      given = true
      body.enqueue(new Uint8Array([byte]))
    },
  })
}

/** A 206 of byte `at` of a file of 7 bytes, version v1, its body cut after it. */
const cutByte =
  (at: number): Answer =>
  () =>
    new Response(cutAfter(at + 1), {
      status: 206,
      headers: { etag: '"v1"', 'content-range': `bytes ${at}-6/7` },
    })

test('a long body cut time after time, each taken up, does not pile its cuts: a server error after them is asked again', async (t) => {
  const first: Answer = () => new Response(cutAfter(1), { headers: { etag: '"v1"' } })
  const rest = () =>
    new Response(new Uint8Array([6, 7]), {
      status: 206,
      headers: { etag: '"v1"', 'content-range': 'bytes 5-6/7' },
    })
  const cuts = [1, 2, 3, 4].map(cutByte) // five cuts in all, each taken up
  const { run } = server(t, [first, ...cuts, 503, rest], 0)
  const bytes = outcome(bytesOf(checked('http://long/a.bin')))
  await run(5_000, () => bytes.done)
  assert.equal(refusedStatus(bytes.error), null, 'never refused on that 503')
  assert.deepEqual(bytes.value, [1, 2, 3, 4, 5, 6, 7])
})

/** An answer whose body fails before its first byte. */
const broken = () =>
  new Response(new ReadableStream({ pull: (body) => body.error(new TypeError('stream reset')) }))

test('cuts are counted apart from failed requests: five refusals, then an answer cut at once, is taken up', async (t) => {
  const whole = () => new Response(new Uint8Array([1, 2]))
  const { run } = server(t, [503, 503, 503, 503, 503, broken, whole], 0)
  const bytes = outcome(bytesOf(checked('http://apart/a.bin')))
  await run(5_000, () => bytes.done)
  assert.deepEqual([bytes.value, bytes.error], [[1, 2], undefined])
})

test('six cuts with the origin gone silent are no fault of the body: the read waits at its gate', async (t) => {
  const state = { down: true }
  const answer: Answer = (_, init) => {
    if (init.cache === 'no-store' && state.down) throw new TypeError('Failed to fetch')
    return state.down ? broken() : new Response(new Uint8Array([1, 2]))
  }
  const { run } = server(t, [answer], 0)
  const bytes = outcome(bytesOf(checked('http://silent-origin/a.bin')))
  await run(30_000)
  assert.deepEqual(
    [bytes.done, bytes.error],
    [false, undefined],
    'waiting at its gate, not refused',
  )
  state.down = false
  await run(9_000, () => bytes.done)
  assert.deepEqual(bytes.value, [1, 2])
})

test('a service worker answering one address it holds never turns an outage into a block: the read waits', async (t) => {
  // Online, the origin down; a cache-first service worker answers the one address it holds, and
  // nothing else — a probe's address of its own never among them.
  const answer: Answer = (url) => {
    if (url === 'http://held/kept.bin') return new Response('kept')
    throw new TypeError('Failed to fetch')
  }
  const { run } = server(t, [answer], 0)
  const read = outcome(checked('http://held/a.bin'))
  await run(1) // its first failure
  await checked('http://held/kept.bin') // the service worker answers: its origin seems reached
  await run(60_000)
  assert.deepEqual([read.done, read.error], [false, undefined], 'never cut off')
})

test('a relative address is resolved once: its probes carry their own query, the read waits', async (t) => {
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { protocol: 'http:', origin: 'http://relative', href: 'http://relative/app/' },
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'location'))
  // The service worker sees every request absolute, and holds one address.
  const answer: Answer = (url) => {
    if (new URL(url, location.href).href === 'http://relative/app/kept.bin')
      return new Response('kept')
    throw new TypeError('Failed to fetch')
  }
  const { run } = server(t, [answer], 0)
  const read = outcome(checked('a.bin'))
  await run(1)
  await checked('kept.bin')
  await run(60_000)
  assert.deepEqual([read.done, read.error], [false, undefined], 'never cut off')
})

/** A server whose every request, its probes too, meets the page's policy as `violation` says —
 *  the browser reporting it (`violate`) as the request fails —, or the network's failure alone. */
function policed(t: Parameters<typeof server>[0], violation?: (url: string) => void) {
  const answer: Answer = (url) => {
    violation?.(url)
    throw new TypeError('Failed to fetch')
  }
  return server(t, [answer], 0)
}
const POLICY = /blocked by the page's Content-Security-Policy \(connect-src\)/

test('a policy blocking a whole origin refuses a read started after its gate closed: its probe is no verdict', async (t) => {
  const { violate } = platform(t)
  const { run, probes } = policed(t, (url) => violate(url))
  link.close('https://whole.x', 'https://whole.x/a.bin') // an outage before, by the network
  const read = outcome(checked('https://whole.x/b.bin'))
  await run(10_000, () => read.done)
  assert.match(String(read.error), POLICY)
  assert.equal((read.error as { details: { cutOff?: boolean } }).details.cutOff, true)
  assert.ok(probes.length > 0, 'its gate’s probe met the policy: open, the read went to its own')
  assert.equal(link.reached('https://whole.x'), 0, 'nor its origin reached by it')
})

test('a read redirected to an address the policy blocks is refused: the report names the target', async (t) => {
  const { violate } = platform(t)
  const { run } = policed(t, () => violate('https://elsewhere.y'))
  const read = outcome(checked('https://redirected.x/a.bin'))
  await run(10, () => read.done)
  assert.match(String(read.error), POLICY)
})

test('a report-only Content-Security-Policy changes nothing: the read waits out its outage', async (t) => {
  const { violate } = platform(t)
  const { run } = policed(t, (url) => violate(url, 'report'))
  const read = outcome(checked('https://report.x/a.bin'))
  await run(30_000)
  assert.deepEqual([read.done, read.error], [false, undefined])
})

test('a violation outside a request’s failure blames no network failure: the read waits', async (t) => {
  const { violate } = platform(t)
  const { run, sent } = policed(t)
  const read = outcome(checked('https://network.x/a.bin'))
  await run(1) // its first request failed, the page heard
  violate('https://unrelated.y/z') // between its requests: none of them met it
  await run(30_000)
  assert.deepEqual([read.done, read.error], [false, undefined])
  assert.ok(sent.length >= 6, 'its tries went by the network’s policy')
})
