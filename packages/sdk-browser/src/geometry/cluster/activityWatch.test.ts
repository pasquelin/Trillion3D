// A request that brings nothing is given up as the network fails, never waited for without end: a
// server that answers nothing, a body that stops in the middle (a file cut short behind a length
// that promised more). Either is a failure that may pass, asked again by the read policy
// (`checked`), then waited out at the origin's gate. A slow body is never cut, and the caller's own abort keeps its reason.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checked } from './checked.ts'
import { watchActivity } from './activityWatch.ts'
import { QUICK_TRIES } from './readBackoff.ts'
import { activityWaits, silentFetch } from './activityWatch.fixture.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

const URL_ = 'http://cache/pages/0003.bin'
/** Of another origin: the first test leaves its own gate closed, its server answering nothing. */
const BODY_URL = 'http://body/pages/0003.bin'
const turn = () => new Promise((wake) => setImmediate(wake))
/** The reads settle: a quick wait of 0 (`Math.random` at 0) ran out, and the turns after it. */
const settle = async () => {
  await new Promise((wake) => setTimeout(wake, 5))
  for (let i = 0; i < 8; i++) await turn()
}

/** Whether `promise` has settled yet, and how. */
function watched<T>(promise: Promise<T>) {
  const state = { settled: false, error: undefined as unknown, value: undefined as T | undefined }
  promise.then(
    (value) => ((state.settled = true), (state.value = value)),
    (error) => ((state.settled = true), (state.error = error)),
  )
  return state
}

test('a server that answers nothing is given up after each wait, as the network fails, asked again, then waited on at its gate: never refused', async (t) => {
  const time = activityWaits(t)
  t.mock.method(Math, 'random', () => 0) // no quick wait between the tries
  const fetched = t.mock.method(globalThis, 'fetch', silentFetch)
  const reads = () =>
    fetched.mock.calls.filter(({ arguments: [, init] }) => init?.cache !== 'no-store').length
  const leave = new AbortController()
  t.after(() => leave.abort()) // a read waiting on the network for good: let go as the test ends
  const read = watched(checked(URL_, leave.signal))
  await turn()
  assert.equal(read.settled, false, 'waited for while the wait runs')
  for (let wait = 1; wait < QUICK_TRIES; wait++) {
    await time.elapse()
    await settle()
    assert.deepEqual([read.settled, reads()], [false, wait + 1], 'asked again')
  }
  for (let wait = 0; wait < 3; wait++) {
    await time.elapse()
    await settle()
  }
  // Its tries spent on the network, its gate closed: its probes ask, the read waits.
  assert.deepEqual([read.settled, reads()], [false, QUICK_TRIES], 'waiting on the network')
})

test('a body that stops in the middle is taken up after a wait from where it stopped; one that keeps coming is never cut', async (t) => {
  const time = activityWaits(t)
  t.mock.method(Math, 'random', () => 0)
  let body!: ReadableStreamDefaultController<Uint8Array>
  const fetched = t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit = {}) => {
    const stream = new ReadableStream<Uint8Array>({ start: (control) => void (body = control) })
    // Its rest asked from where it stopped, on its version: a 206 of that byte on.
    const rest = new Headers(init.headers).get('range')
    if (rest)
      return new Response(stream, {
        status: 206,
        headers: { 'content-range': 'bytes 1-1/2', etag: '"v1"' },
      })
    return new Response(stream, { status: 200, headers: { etag: '"v1"' } })
  })
  const slow = await checked(BODY_URL)
  const bytes = watched(slow.arrayBuffer())
  for (let chunk = 0; chunk < 3; chunk++) {
    body.enqueue(new Uint8Array([chunk]))
    await settle()
    await time.elapse()
  }
  body.close()
  await settle()
  assert.deepEqual([bytes.settled, bytes.error], [true, undefined], 'a slow body is read whole')
  const cut = await checked(BODY_URL)
  const rest = watched(cut.arrayBuffer())
  body.enqueue(new Uint8Array([1]))
  await settle()
  await time.elapse()
  assert.equal(rest.settled, false, 'a byte came in that wait: another one')
  const asked = fetched.mock.callCount()
  await time.elapse()
  await settle()
  assert.deepEqual([rest.settled, fetched.mock.callCount()], [false, asked + 1], 'asked again')
  body.enqueue(new Uint8Array([2]))
  body.close()
  await settle()
  assert.deepEqual([...new Uint8Array(rest.value!)], [1, 2], 'each byte given once')
})

test('the watch’s silence is told by its signal, not by the error: an AbortError for it is asked again', async (t) => {
  const time = activityWaits(t)
  t.mock.method(Math, 'random', () => 0)
  // An older Safari rejects a fetch its signal aborted with a generic AbortError, whatever reason.
  let asked = 0
  t.mock.method(globalThis, 'fetch', (_: string, init: RequestInit) =>
    ++asked > 1
      ? Promise.resolve(new Response('ok'))
      : new Promise((_, fail) =>
          init.signal!.addEventListener('abort', () => fail(new DOMException('', 'AbortError'))),
        ),
  )
  const read = watched(checked('http://safari/pages/0003.bin'))
  await time.elapse()
  await settle()
  assert.deepEqual([read.value?.ok, asked], [true, 2], 'its silence asked again, never refused')
})

test('a silence is never judged cut off, its origin reached meanwhile: it waits on', async (t) => {
  const time = activityWaits(t)
  t.mock.method(Math, 'random', () => 0)
  const leave = new AbortController()
  t.after(() => leave.abort())
  // Its server answers its probes and another address, never the read.
  t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) =>
    init.cache === 'no-store' || !url.endsWith('silent.bin')
      ? Promise.resolve(new Response(null))
      : silentFetch(url, init),
  )
  const read = watched(checked('http://reached/silent.bin', leave.signal))
  await time.elapse()
  await settle()
  await checked('http://reached/other.bin') // its origin reached since it began failing
  for (let wait = 1; wait < QUICK_TRIES + 3; wait++) {
    await time.elapse()
    await settle()
    // Past its tries, its address suspected: a network failure's confirming wait would end here.
    if (wait >= QUICK_TRIES) await new Promise((wake) => setTimeout(wake, 1_100))
  }
  assert.deepEqual([read.settled, read.error], [false, undefined], 'no cut-off for a silence')
})

test("the caller's abort keeps its own reason, and nothing waits after it", async (t) => {
  const time = activityWaits(t)
  t.mock.method(globalThis, 'fetch', silentFetch)
  const caller = new AbortController()
  const read = checked(BODY_URL, caller.signal)
  caller.abort(new Error('the view moved on'))
  await assert.rejects(read, /the view moved on/)
  await time.elapse()
})

// Behaviour: every watch waits on the one clock, armed for the first: no timer is a request's,
// and a watch ended leaves its queue — nothing holds the watch, its body or its request past it.
// Mutants: a platform wait a watch (`AbortSignal.timeout`, its listener holding the watch 30 s):
// a thousand waits, and the ended watch still named; an end that leaves the watch queued: given
// up at the clock's wake, and still named.
test('a thousand watches share one wait, and their ends leave nothing waiting', async (t) => {
  const time = activityWaits(t)
  const watches = Array.from({ length: 1000 }, () => watchActivity(undefined))
  assert.deepEqual(time.made, [30_000], 'one wait, for the first')
  for (const watch of watches) watch.end()
  await time.elapse()
  assert.deepEqual(time.made, [30_000], 'none armed again: nothing waits')
  assert.equal(watches.filter((watch) => watch.signal.aborted).length, 0, 'none given up')
})

test('an ended watch is let go at once', async (t) => {
  activityWaits(t)
  const signal = (() => {
    const watch = watchActivity(undefined)
    watch.end()
    return new WeakRef(watch.signal)
  })()
  assert.ok(await collectUntil(() => !signal.deref()), 'nothing names it any more')
})
