// An address cut off is judged alone, and confirmed: a read the network fails while its origin is
// reached — its gate's probe answered, another read — has its own address probed — answering, CORS
// or a refusal; failing, a block — and failing twice more by the network it is refused by name, its
// gate left to the network. The activity watch's silence is never such a failure; an http address
// on an https page is refused at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checked, transientError } from './checked.ts'
import { link } from './connectivity.ts'
import { bytesOf, cut, outcome, part, platform, server } from './checked.fixture.ts'

test('a read whose server answers a probe of its address but whose requests fail is refused by name', async (t) => {
  const { sent, run, reachable } = server(t, ['network'], 0)
  reachable.now = true // the server answers a no-cors HEAD: CORS, or a refusal, fails the read
  const read = outcome(checked('http://cors/a.bin'))
  await run(5_000, () => read.done)
  assert.match(String(read.error), /cannot read http:\/\/cors\/a\.bin: CORS or refused/)
  const { details } = read.error as { details: { status: null; cutOff: boolean } }
  assert.deepEqual([details.status, details.cutOff], [null, true])
  assert.equal(transientError(read.error), false, 'it would fail again: no wait for it')
  // Six tries, its gate closed and opened by its probe, six more, its own probe, two to confirm.
  assert.equal(sent.length, 14)
})

test('a read whose address answers its probe in cors while its requests fail is the link’s: no cut-off, a cause that may pass', async (t) => {
  const { sent, run, reachable } = server(t, ['network'], 0)
  // Served and allowed, as a read is: the link drops the reads, up, down and up again.
  reachable.now = reachable.cors = true
  const read = outcome(checked('http://flaky/a.bin'))
  await run(5_000, () => read.done)
  const { details } = read.error as { details: { status: null; cutOff?: boolean } }
  assert.deepEqual([details.status, details.cutOff], [null, undefined])
  assert.equal(transientError(read.error), true, 'its owner waits it out and asks again')
  // The same tries as a cut-off's: its own probe answered twice, around its two confirming tries.
  assert.equal(sent.length, 14)
})

test('an abort neither the caller’s nor the watch’s is the network’s: window.stop() refuses nothing', async (t) => {
  const stopped = () => {
    throw new DOMException('The operation was aborted.', 'AbortError')
  }
  const { run, sent } = server(t, [stopped, 200], 0)
  const read = outcome(checked('http://stopped/a.bin'))
  await run(1_000, () => read.done)
  assert.deepEqual([read.value?.ok, sent.length], [true, 2])
})

test('a caller gone while its address is judged rejects with its reason: no cut-off', async (t) => {
  const left = new Error('left'),
    caller = new AbortController()
  const fixture = server(t, ['network'], 0)
  fixture.reachable.now = true
  // The probe that judges it after its two confirming tries answers just as its caller leaves.
  fixture.fetched.mock.mockImplementation(async (_: string, init: RequestInit = {}) => {
    if (init.cache !== 'no-store')
      return (fixture.sent.push(0), Promise.reject(new TypeError('down')))
    if (fixture.sent.length >= 14) caller.abort(left)
    return new Response(null)
  })
  const read = outcome(checked('http://judged/a.bin', caller.signal))
  await fixture.run(10_000, () => read.done)
  assert.equal(read.error, left)
})

test('an http address on an https page is refused at once, by name: the browser would block it', async (t) => {
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { protocol: 'https:', origin: 'https://page', href: 'https://page/' },
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'location'))
  const { sent, run } = server(t, [200], 0)
  const read = outcome(checked('http://cdn.example/a.bin'))
  await run(10, () => read.done)
  assert.match(String(read.error), /blocked: an http address on an https page \(mixed content\)/)
  assert.deepEqual([sent.length, transientError(read.error)], [0, false])
  for (const host of ['localhost:8080', 'app.localhost', '127.0.0.2']) {
    const local = outcome(checked(`http://${host}/a.bin`))
    await run(10, () => local.done)
    assert.equal(local.value?.ok, true, `${host}: a local server is read`)
  }
  const named = outcome(checked('http://127.example/a.bin'))
  await run(10, () => named.done)
  assert.match(String(named.error), /mixed content/, 'a name that begins 127 is no local host')
})

test('a suspected read is judged again before it is cut off: offline, or both probes failing, it waits', async (t) => {
  for (const outage of [false, true]) {
    t.mock.restoreAll()
    const { state } = platform(t)
    const { sent, run, reachable } = server(t, ['network'], 0)
    reachable.now = true
    const read = outcome(checked(`http://judged${outage ? 2 : 1}/a.bin`))
    // Six tries, its gate's, six more, its own probe: suspected; its first confirming failure.
    while (sent.length < 13) await run(50)
    if (outage) reachable.now = false
    else state.online = false
    await run(30_000)
    assert.deepEqual([read.done, read.error], [false, undefined], outage ? 'an outage' : 'offline')
  }
})

test('a read let go while its probes are out leaves its origin’s gate open', async (t) => {
  const answer = (url: string, init: RequestInit) => {
    if (init.cache === 'no-store')
      return new Promise<never>((_, fail) =>
        init.signal?.addEventListener('abort', () => fail(init.signal!.reason)),
      ) as unknown as Response
    if (url.endsWith('a.bin')) throw new TypeError('Failed to fetch')
    return new Response('ok')
  }
  const { run, probes } = server(t, [answer], 0)
  const leave = new AbortController()
  const read = outcome(checked('http://left/a.bin', leave.signal))
  await run(1)
  await checked('http://left/b.bin') // its origin answers: the read will be judged alone
  while (!probes.length) await run(10)
  leave.abort() // while its own probe is out
  await run(100, () => read.done)
  assert.equal(String(read.error), 'AbortError: This operation was aborted')
  assert.equal(link.ready('http://left'), undefined, 'its gate open: a healthy origin')
})

test('a body’s first byte is progress: failures before its answer never pile on a cut of it', async (t) => {
  const { probes, run } = server(t, [503, 503, 503, 503, 503, cut([1]), part([2], 1, 2)], 0)
  const bytes = outcome(bytesOf(checked('http://first/a.bin')))
  await run(5_000, () => bytes.done)
  assert.deepEqual([bytes.value, probes], [[1, 2], []], 'taken up at once, no gate closed')
})
