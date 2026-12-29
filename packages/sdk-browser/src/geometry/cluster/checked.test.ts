// THE ONE READ POLICY (`checked`): a failure that may pass — the network, a 408, 425, 429, 5xx — is
// asked again after a full-jitter wait, never at once, jittered above the server's Retry-After; a
// 4xx that would fail again is asked once. Its body (`resume.test.ts`), its gate
// (`connectivity.test.ts`), the judgement of a failed request (`judge.test.ts`) and the page's
// policy (`policyRefused.test.ts`, `importRefused.test.ts`) have tests of their own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pageLocation } from '../../../../../tests/kit/pageLocation.ts'
import { checked, refusedStatus, retriableError } from './checked.ts'
import { QUICK_TRIES } from './readBackoff.ts'
import { outcome, server } from './checked.fixture.ts'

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

test('a Retry-After is the floor of the next wait, jittered above it', async (t) => {
  const busy = () => new Response('', { status: 429, headers: { 'retry-after': '2' } })
  const { sent, run } = server(t, [busy, 200])
  const read = outcome(checked('http://cache/a.bin'))
  await run(3_000, () => read.done)
  assert.deepEqual(sent, [0, 2_125], 'the floor, then half of the first bound')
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

test('a signal that is no AbortSignal is refused by name, before any request', async (t) => {
  const { sent } = server(t, [200], 0)
  const read = checked('http://cache/a.bin', 1 as unknown as AbortSignal)
  await assert.rejects(read, { code: 'INVALID_OPTIONS', message: /signal is no AbortSignal/ })
  assert.equal(sent.length, 0)
})

test('an address no request can be made of, or a bad option, is refused at once: no network answers it', async (t) => {
  const { sent } = server(t, [200], 0)
  await assert.rejects(checked('http://[not an address'), { code: 'INVALID_OPTIONS' })
  const bad = { headers: { 'not a header name': 'x' } }
  await assert.rejects(checked('http://cache/a.bin', undefined, bad), { code: 'INVALID_OPTIONS' })
  assert.equal(sent.length, 0)
})

test('an address no network serves is refused at its first failure: it would fail again', async (t) => {
  const { sent, run } = server(t, ['network'], 0)
  const unserved = ['file:///a.wasm', 'data:,a', 'blob:http://page/1', 'chrome-extension://x/a.bin']
  for (const url of unserved) {
    const read = outcome(checked(url))
    await run(10, () => read.done)
    assert.match(String(read.error), /no network serves this address/, url)
    assert.equal(refusedStatus(read.error), null)
  }
  assert.equal(sent.length, unserved.length, 'one request each')
  const stop = new AbortController()
  t.after(() => stop.abort())
  // An app's own scheme may be served by its shell's network: its failure goes by the policy.
  const app = outcome(checked('app://bundle/a.bin', stop.signal))
  await run(30_000)
  assert.deepEqual([app.done, app.error], [false, undefined])
})

test('a failure of the fetch that is no network error is refused as it came: no gate waits for it', async (t) => {
  const { sent } = server(t, [200], 0)
  t.mock.method(globalThis, 'fetch', async () => {
    sent.push(0)
    throw new Error('a stand-in refused it')
  })
  const error = await checked('http://foreign/a.bin').catch((error: unknown) => error)
  assert.match(String(error), /http:\/\/foreign\/a\.bin: Error: a stand-in refused it/)
  assert.deepEqual([sent.length, retriableError(error)], [1, true], 'asked again by its caller')
})

test('a refusal names the address as its caller wrote it: resolved for its requests alone', async (t) => {
  t.after(pageLocation({ protocol: 'http:', origin: 'http://page', href: 'http://page/app/' }))
  const { asked } = server(t, [404], 0)
  const error = await checked('x.bin').catch((error: unknown) => error)
  assert.match(String(error), /^EngineError [A-Z_]+: x\.bin: HTTP 404/)
  assert.equal((error as { details: { url: string } }).details.url, 'x.bin')
  assert.equal(asked[0]?.url, 'http://page/app/x.bin', 'asked at its resolved address')
})

test("a ranged read bypasses the browser's HTTP cache, whose lock on an address sends its ranges one at a time; a whole file keeps it", async (t) => {
  const asked: (RequestCache | undefined)[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    asked.push(init.cache)
    return new Response(new Uint8Array(4), {
      status: new Headers(init.headers).has('range') ? 206 : 200,
    })
  })
  await checked('http://cache/a.bin', undefined, { headers: { Range: 'bytes=0-3' } })
  await checked('http://cache/a.bin', undefined, { headers: { range: 'bytes=4-7' } })
  await checked('http://cache/a.bin')
  assert.deepEqual(asked, ['no-store', 'no-store', undefined])
})
