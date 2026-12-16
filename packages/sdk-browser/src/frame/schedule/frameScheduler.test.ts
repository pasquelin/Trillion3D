import test from 'node:test'
import assert from 'node:assert/strict'
import { createExplorerFrameScheduler } from './frameScheduler.ts'
import { frameQueue } from './frameQueue.fixture.ts'
import { reportsIn } from '../../session/thrown.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** The loop on a frame queue the test runs: `pending` its feedback; `over.render`, what its `n`th
 *  render does besides being counted; `over.error`, the watcher in place of the list it fills. */
function fixture(
  pending: () => Promise<unknown> = async () => undefined,
  over: { render?: (n: number) => void; error?: (error: unknown) => void } = {},
) {
  const frames = frameQueue()
  const errors: unknown[] = []
  let renders = 0
  const scheduler = createExplorerFrameScheduler({
    request: frames.request,
    cancel: frames.cancel,
    render: () => {
      renders++
      over.render?.(renders)
    },
    pending,
    error: over.error ?? ((error) => void errors.push(error)),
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
      await turns(1)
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
  await turns(1)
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
  const run = fixture(undefined, {
    render(n) {
      if (n === 1) throw new Error('Scene node node-351 was destroyed')
    },
  })
  run.invalidate()
  await run.frame()
  assert.match(String(run.errors[0]), /was destroyed/)
  await run.frame()
  assert.deepEqual([run.renders, run.errors.length], [2, 1], 'drawn again, nothing more said')
})

test('a watcher that throws is reported as an uncaught error is, and the loop goes on drawing and asking', async (t) => {
  const report = reportsIn(t)
  let asked = 0
  const run = fixture(
    async () => {
      if (++asked === 1) throw Error('device lost')
    },
    {
      render(n) {
        if (n === 1) throw Error('Scene node node-351 was destroyed')
      },
      error() {
        throw Error('a watcher that throws')
      },
    },
  )
  run.invalidate()
  for (let tick = 0; tick < 6; tick++) await run.frame()
  assert.equal(asked, 5, 'every frame drawn asks its feedback')
  assert.equal(run.renders, 6, 'the frame after a failed one draws')
  assert.equal(report.reported.length, 2, "the watcher's throw on the frame and the feedback")
  assert.match(report.lines()[0], /watcher threw; the loop goes on/)
})
