// The played display waits, at a refresh whose tick put an image on the canvas, for the frame the
// loop draws in a task of its own after it (`frameScheduler.ts` `framesApart`): that frame is the
// refresh's, its submits heard with it, never lost to the next refresh.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { createImageDelay } from '../../../packages/sdk-browser/src/frame/loop/imageDelay.ts'
import { REFRESH } from './playedDisplay.ts'
import { playQueue, watchSubmits } from './playedQueue.ts'
import { playClock, playRefresh } from './playedRefresh.ts'

/** A runtime whose tick put an image on the canvas (`slotPut`), no slot owed after it. */
const runtime = () =>
  ({
    run: { slotPut: true, gpuFramesInFlight: 0, presentDue: NaN, delay: createImageDelay() },
    views: { main: { scale: { presentsAfter: 0, refreshMs: null } } },
  }) as unknown as WebgpuPagesRuntime

test('a frame drawn in a task of its own after its tick is the refresh’s, its submit heard with it', async (t) => {
  const rt = runtime()
  const queue = { submit: () => {}, onSubmittedWorkDone: async () => {} }
  const device = { queue } as unknown as GPUDevice
  const canvas = { getContext: () => ({ getCurrentTexture: () => ({}) }) }
  const watch = watchSubmits(device, canvas as unknown as HTMLCanvasElement, () => rt)
  const drawn: { frame?: { timer: number; lead: number } } = {}
  // The tick's callback leaves its frame to a task: drawn, submitted, then told.
  const display = {
    refresh: () =>
      void setImmediate(() => {
        device.queue.submit([])
        rt.run.gpuFramesInFlight++
        drawn.frame = { timer: 4, lead: 1 }
      }),
  }
  const images = playQueue<{ timer: number; lead: number; gpu: number; answer: number }>()
  const clock = playClock()
  t.after(clock.restore)
  await playRefresh(0, { clock, display, watch, images, runtime: rt, device }, () => drawn.frame)
  watch.restore()
  assert.equal(images.shots.length, 1, 'the frame drawn apart is the refresh’s')
  assert.equal(images.infos[0]?.gpu, 4)
  assert.ok(Number.isFinite(images.shots[0]!.workAt), 'its submit is its work')
})

test('the CPU clock runs on the played time in a refresh, never past the next one between two', async (t) => {
  const rt = runtime()
  const queue = { submit: () => {}, onSubmittedWorkDone: async () => {} }
  const device = { queue } as unknown as GPUDevice
  const canvas = { getContext: () => ({ getCurrentTexture: () => ({}) }) }
  const watch = watchSubmits(device, canvas as unknown as HTMLCanvasElement, () => rt)
  const images = playQueue<{ timer: number; lead: number; gpu: number; answer: number }>()
  const clock = playClock()
  t.after(clock.restore)
  const read = { at: NaN, answers: 0, answeredAt: NaN }
  const drawn: { frame?: { timer: number; lead: number } } = {}
  const display = {
    refresh: () => {
      Object.assign(read, { at: performance.now(), answers: rt.run.delay.answers })
      read.answeredAt = rt.run.delay.answeredAt[0]!
      device.queue.submit([])
      rt.run.gpuFramesInFlight++
      drawn.frame = { timer: 4, lead: 1 }
    },
  }
  const parts = { clock, display, watch, images, runtime: rt, device }
  for (const k of [600, 640]) {
    const begins = images.begins(k)
    await playRefresh(k, parts, () => drawn.frame)
    await new Promise((done) => setTimeout(done, 3 * REFRESH))
    assert.ok(read.at >= begins - 1e-6 && read.at < (k + 1) * REFRESH, `read ${read.at}`)
    assert.ok(performance.now() <= Math.max(images.begins(k + 1), (k + 1) * REFRESH) + 1e-6)
  }
  watch.restore()
  // The first image's work, answered before the second refresh, is dated by the played queue.
  assert.equal(read.answers, 1)
  assert.equal(read.answeredAt, images.shots[0]!.workEnd)
})
