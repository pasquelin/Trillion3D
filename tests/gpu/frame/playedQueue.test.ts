// The played display waits, at a refresh whose tick put an image on the canvas, for the frame the
// loop draws in a task of its own after it (`frameScheduler.ts` `framesApart`): that frame is the
// refresh's, its submits heard with it, never lost to the next refresh.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { playQueue, playRefresh, watchSubmits } from './playedQueue.ts'

/** A runtime whose tick put an image on the canvas (`slotPut`), no slot owed after it. */
const runtime = () =>
  ({
    run: { slotPut: true, gpuFramesInFlight: 0, presentDue: NaN },
    views: { main: { scale: { presentsAfter: 0, refreshMs: null } } },
  }) as unknown as WebgpuPagesRuntime

test('a frame drawn in a task of its own after its tick is the refresh’s, its submit heard with it', async () => {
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
  await playRefresh(0, { display, watch, images, runtime: rt, device }, () => drawn.frame)
  watch.restore()
  assert.equal(images.shots.length, 1, 'the frame drawn apart is the refresh’s')
  assert.equal(images.infos[0]?.gpu, 4)
  assert.ok(Number.isFinite(images.shots[0]!.workAt), 'its submit is its work')
})
