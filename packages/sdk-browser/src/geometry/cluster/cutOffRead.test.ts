// An address cut off is judged alone, and confirmed: a read the network fails while its origin is
// reached — its gate's probe answered, another read — has its own address probed — answering, CORS
// or a refusal; failing, a block — and failing twice more by the network it is refused by name, its
// gate left to the network. The activity watch's silence is never such a failure; an http address
// on an https page is refused at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checked, transientError } from './checked.ts'
import { outcome, server } from './checked.fixture.ts'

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

test('a read the activity watch gives up is never judged cut off: it waits on', async (t) => {
  const silent = () => {
    throw new DOMException('No byte came for 30 s', 'TimeoutError')
  }
  const { run, reachable } = server(t, [silent], 0)
  reachable.now = true
  const read = outcome(checked('http://silent/a.bin'))
  await run(30_000)
  assert.equal(read.done, false, 'no cut-off for a silence')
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
  const local = outcome(checked('http://localhost:8080/a.bin'))
  await run(10, () => local.done)
  assert.equal(local.value?.ok, true, 'a local server is read')
})
