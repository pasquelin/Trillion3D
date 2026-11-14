// A request that brings nothing is given up as the network fails, never waited for without end: a
// server that answers nothing, a body that stops in the middle (a file cut short behind a length
// that promised more). A slow body is never cut, and the caller's own abort keeps its reason.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checked } from './checked.ts'
import { watchActivity } from './activityWatch.ts'
import { activityWaits, silentFetch } from './activityWatch.fixture.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

const URL_ = 'http://cache/pages/0003.bin'
const turn = () => new Promise((wake) => setImmediate(wake))

/** Whether `promise` has settled yet, and how. */
function watched<T>(promise: Promise<T>) {
  const state = { settled: false, error: undefined as unknown }
  promise.then(
    () => (state.settled = true),
    (error) => ((state.settled = true), (state.error = error)),
  )
  return state
}

test('a server that answers nothing is given up after the wait, as the network fails', async (t) => {
  const time = activityWaits(t)
  t.mock.method(globalThis, 'fetch', silentFetch)
  const read = watched(checked(URL_, undefined, 1))
  await turn()
  assert.equal(read.settled, false, 'waited for while the wait runs')
  await time.elapse()
  const error = read.error as { code: string; message: string; details: { status: null } }
  assert.equal(error.code, 'RESOURCE_HTTP_ERROR')
  assert.match(error.message, /pages\/0003\.bin: TimeoutError: No byte came for 30 s/)
  assert.equal(error.details.status, null, 'refused as the network: asked again by its owner')
})

test('a body that stops in the middle fails after a wait; one that keeps coming is never cut', async (t) => {
  const time = activityWaits(t)
  let body!: ReadableStreamDefaultController<Uint8Array>
  t.mock.method(globalThis, 'fetch', async () => {
    const stream = new ReadableStream<Uint8Array>({ start: (control) => void (body = control) })
    return new Response(stream, { status: 200 })
  })
  const slow = await checked(URL_, undefined, 1)
  const bytes = watched(slow.arrayBuffer())
  for (let chunk = 0; chunk < 3; chunk++) {
    body.enqueue(new Uint8Array([chunk]))
    await turn()
    await time.elapse()
  }
  body.close()
  await turn()
  assert.deepEqual([bytes.settled, bytes.error], [true, undefined], 'a slow body is read whole')
  const cut = await checked(URL_, undefined, 1)
  const rest = watched(cut.arrayBuffer())
  body.enqueue(new Uint8Array([1]))
  await turn()
  await time.elapse()
  assert.equal(rest.settled, false, 'a byte came in that wait: another one')
  await time.elapse()
  assert.equal((rest.error as DOMException | undefined)?.name, 'TimeoutError')
})

test("a long body's waits are one timer armed again, cleared as the body ends", async (t) => {
  const time = activityWaits(t)
  let body!: ReadableStreamDefaultController<Uint8Array>
  t.mock.method(globalThis, 'fetch', async () => {
    const stream = new ReadableStream<Uint8Array>({ start: (control) => void (body = control) })
    return new Response(stream, { status: 200 })
  })
  const bytes = watched((await checked(URL_, undefined, 1)).arrayBuffer())
  for (let chunk = 0; chunk < 3; chunk++) {
    body.enqueue(new Uint8Array([chunk]))
    await turn()
    await time.elapse()
  }
  body.close()
  await turn()
  assert.deepEqual([bytes.settled, bytes.error], [true, undefined])
  assert.ok(time.made.length > 3, 'a wait armed again after each one a byte came in')
  assert.equal(time.armed.size, 0, 'none left once the body ended')
  assert.deepEqual(time.cleared, [time.made.at(-1)], 'the last one cleared as the body ends')
})

test("the caller's abort keeps its own reason, and nothing waits after it", async (t) => {
  const time = activityWaits(t)
  t.mock.method(globalThis, 'fetch', silentFetch)
  const caller = new AbortController()
  const read = checked(URL_, caller.signal, 1)
  caller.abort(new Error('the view moved on'))
  await assert.rejects(read, /the view moved on/)
  await time.elapse()
})

// Behaviour: a watch ended — its request failed, or its answer let go unread — clears its one timer:
// nothing holds the watch, its body or its request past it. Mutant: a platform wait
// (`AbortSignal.timeout`), which no end takes off: it held its watch's closure 30 s.
test('an ended watch clears its timer and is let go at once', async (t) => {
  const time = activityWaits(t)
  const signal = (() => {
    const watch = watchActivity(undefined)
    watch.end()
    return new WeakRef(watch.signal)
  })()
  assert.equal(time.made.length, 1, 'its wait, armed')
  assert.deepEqual(time.cleared, time.made, 'and cleared by its end')
  assert.ok(await collectUntil(() => !signal.deref()), 'nothing names it any more')
})
