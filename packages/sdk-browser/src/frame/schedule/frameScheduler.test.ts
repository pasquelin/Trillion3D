import test from 'node:test'
import assert from 'node:assert/strict'
import { createExplorerFrameScheduler } from './frameScheduler.ts'
import { frameQueue } from './frameQueue.fixture.ts'

function fixture(pending: () => Promise<unknown> = async () => undefined) {
  const frames = frameQueue()
  const errors: unknown[] = []
  let renders = 0
  const scheduler = createExplorerFrameScheduler({
    request: frames.request,
    cancel: frames.cancel,
    render: () => {
      renders++
    },
    pending,
    error: (error) => {
      errors.push(error)
    },
  })
  return {
    ...scheduler,
    frames,
    errors,
    get renders() {
      return renders
    },
    async frame() {
      assert.ok(frames.run())
      await new Promise(setImmediate)
    },
  }
}

test('input coalesces, and the loop draws on every tick, a settled image included', async () => {
  const run = fixture()
  run.invalidate()
  run.invalidate()
  assert.equal(run.frames.size, 1)
  for (let i = 0; i < 200; i++) await run.frame()
  assert.equal(run.renders, 200, 'never paused: every frame is drawn')
  assert.equal(run.frames.size, 1)
  run.dispose()
})

test('a slow asynchronous wait does not prevent the next frames from drawing', async () => {
  let finish!: (value: boolean) => void
  const run = fixture(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  run.invalidate()
  await run.frame()
  // The frame asked right after it is drawn while the first one's feedback is still awaited.
  await run.frame()
  assert.equal(run.renders, 2)
  // The next comes with both feedbacks in flight: drawn all the same, asking none.
  await run.frame()
  assert.equal(run.renders, 3)
  assert.equal(run.frames.size, 1)
  run.dispose()
  finish(true)
  await new Promise(setImmediate)
  assert.equal(run.frames.size, 0)
})

test('a failed feedback is said and the loop goes on; disposal cancels a queued frame', async () => {
  const run = fixture(async () => {
    throw Error('device lost')
  })
  run.invalidate()
  await run.frame()
  assert.match(String(run.errors[0]), /device lost/)
  assert.equal(run.frames.size, 1, 'the next frame is asked all the same')
  await run.frame()
  assert.equal(run.renders, 2, 'and drawn')
  const queued = fixture()
  queued.invalidate()
  queued.dispose()
  assert.equal(queued.frames.size, 0)
})

test('a frame that throws is said and the next one draws again', async () => {
  const frames = frameQueue()
  const errors: unknown[] = []
  let renders = 0
  createExplorerFrameScheduler({
    request: frames.request,
    cancel: frames.cancel,
    render: () => {
      if (++renders === 1) throw new Error('Scene node node-351 was destroyed')
    },
    pending: async () => undefined,
    error: (error) => void errors.push(error),
  }).invalidate()
  assert.ok(frames.run())
  assert.match(String(errors[0]), /was destroyed/)
  assert.ok(frames.run(), 'a frame asked after the failed one')
  assert.deepEqual([renders, errors.length], [2, 1], 'drawn again, nothing more said')
})

test('a watcher that throws is reported as an uncaught error is, and the loop goes on drawing and asking', async (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const thrown: unknown[] = []
  globalThis.reportError = (error) => void thrown.push(error)
  t.after(() => void delete (globalThis as { reportError?: unknown }).reportError)
  const frames = frameQueue()
  let asked = 0,
    renders = 0
  createExplorerFrameScheduler({
    request: frames.request,
    cancel: frames.cancel,
    render() {
      if (++renders === 1) throw Error('Scene node node-351 was destroyed')
    },
    pending: async () => {
      if (++asked === 1) throw Error('device lost')
    },
    error() {
      throw Error('a watcher that throws')
    },
  }).invalidate()
  for (let tick = 0; tick < 6; tick++) {
    assert.ok(frames.run())
    await new Promise(setImmediate)
  }
  assert.equal(asked, 5, 'every frame drawn asks its feedback')
  assert.equal(renders, 6, 'the frame after a failed one draws')
  assert.equal(
    thrown.length,
    2,
    "the watcher's throw on the frame and on the feedback, each its own",
  )
  assert.match(String(logged.mock.calls[0].arguments[0]), /watcher threw; the loop goes on/)
})
