// The played display waits, at a refresh whose tick put an image on the canvas, for the frame the
// loop draws in a task of its own after it (`frameScheduler.ts` `framesApart`): that frame is the
// refresh's, its submits heard with it, never lost to the next refresh.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { createImageDelay } from '../../../packages/sdk-browser/src/frame/loop/imageDelay.ts'
import { REFRESH } from './playedDisplay.ts'
import { drawsApartWebgpuFrame } from '../../../packages/sdk-browser/src/frame/loop/interactiveFrame.ts'
import { playQueue, watchSubmits } from './playedQueue.ts'
import { playClock, playRefresh } from './playedRefresh.ts'

/** A runtime whose tick put an image on the canvas (`slotPut`), no slot owed after it. */
const runtime = () =>
  ({
    run: { slotPut: true, gpuFramesInFlight: 0, presentDue: NaN, delay: createImageDelay() },
    views: { main: { scale: { presentsAfter: 0, refreshMs: null } } },
  }) as unknown as WebgpuPagesRuntime

/** What a world's drawn frame is read with. */
type Frame = { timer: number; lead: number }

/** A played display's parts beside its own refresh, on a device that answers at once: let go with
 *  the test. */
function played(t: TestContext) {
  const rt = runtime()
  const queue = { submit: () => {}, onSubmittedWorkDone: async () => {} }
  const device = { queue } as unknown as GPUDevice
  const canvas = { getContext: () => ({ getCurrentTexture: () => ({}) }) }
  const watch = watchSubmits(device, canvas as unknown as HTMLCanvasElement, () => rt)
  const images = playQueue<Frame & { gpu: number; answer: number }>()
  const clock = playClock()
  t.after(() => (clock.restore(), watch.restore()))
  const drawn: { frame?: Frame } = {}
  const draw = () => {
    device.queue.submit([])
    rt.run.gpuFramesInFlight++
    drawn.frame = { timer: 4, lead: 1 }
  }
  return { parts: { clock, watch, images, runtime: rt, device }, drawn, draw }
}

test('a frame drawn in a task of its own after its tick is the refresh’s, its submit heard with it', async (t) => {
  const { parts, drawn, draw } = played(t),
    { images } = parts
  // The tick's callback leaves its frame to a task: drawn, submitted, then told.
  const display = {
    refresh: () => void (drawsApartWebgpuFrame(parts.runtime) && setImmediate(draw)),
  }
  await playRefresh(0, { ...parts, display }, () => drawn.frame)
  assert.equal(images.shots.length, 1, 'the frame drawn apart is the refresh’s')
  assert.equal(images.infos[0]?.gpu, 4)
  assert.ok(Number.isFinite(images.shots[0]!.workAt), 'its submit is its work')
})

// The loop's rate reduced: a tick puts the image due on the canvas and draws none (`skipsWebgpuFrame`), so asks nothing of its own task. Waited for,
// that image's time counted as work of the refresh, and the next began late (#1679).
test('a tick that puts an image and draws none is not waited behind', async (t) => {
  const { parts, drawn } = played(t)
  let turned = false
  setImmediate(() => (turned = true))
  await playRefresh(0, { ...parts, display: { refresh: () => {} } }, () => drawn.frame)
  assert.equal(turned, false, 'no turn of the event loop waited')
})

// The images in flight fall as the device answers: read once the wait was over, the frame's own rise was gone and its work no image's (#1679).
test('a frame the device answered while the refresh was waited for keeps its submit as its work', async (t) => {
  const { parts, drawn, draw } = played(t),
    { images, runtime: rt, device } = parts
  const frame = () => {
    device.queue.submit([]) // the uploads before it: no frame's work
    draw()
    const { frame } = drawn
    drawn.frame = undefined
    setImmediate(() => {
      rt.run.gpuFramesInFlight--
      drawn.frame = frame
    })
  }
  const display = { refresh: () => void (drawsApartWebgpuFrame(rt) && setImmediate(frame)) }
  await playRefresh(0, { ...parts, display }, () => drawn.frame)
  const [shot] = images.shots
  assert.ok(Number.isFinite(shot!.workAt), 'its submit is its work')
  assert.equal(shot!.workEnd - shot!.workAt, 4, 'the frame’s time on the device, on its own submit')
})

test('the CPU clock runs on the played time in a refresh, never past the next one between two', async (t) => {
  const { parts, drawn, draw } = played(t),
    { images, runtime: rt } = parts
  const read = { at: NaN, answers: 0, answeredAt: NaN }
  const display = {
    refresh: () => {
      Object.assign(read, { at: performance.now(), answers: rt.run.delay.answers })
      read.answeredAt = rt.run.delay.answeredAt[0]!
      draw()
    },
  }
  for (const k of [600, 640]) {
    const begins = images.begins(k)
    await playRefresh(k, { ...parts, display }, () => drawn.frame)
    await new Promise((done) => setTimeout(done, 3 * REFRESH))
    assert.ok(read.at >= begins - 1e-6 && read.at < (k + 1) * REFRESH, `read ${read.at}`)
    assert.ok(performance.now() <= Math.max(images.begins(k + 1), (k + 1) * REFRESH) + 1e-6)
  }
  // The first image's work, answered before the second refresh, is dated by the played queue.
  assert.equal(read.answers, 1)
  assert.equal(read.answeredAt, images.shots[0]!.workEnd)
})
