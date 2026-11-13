// The loop's frame drawn after its tick's rendering update (`../frame/schedule/frameScheduler.ts`
// `later`), in the shipped order — the tick, then the update, then the task — on a world's own
// session over the kit's mock device (`createWorld`): its loop asks its display frames of a window
// the test runs, at the clock's time; the engine's runtime is kept (`MeasuredWorldOptions.engine`).
// The gate's measured inputs are set as the slot's units set them
// (`../frame/loop/slot.fixture.ts`): a measured refresh, images a refresh later, a lead past it.
// A tick then posts its frame, none of it run in the tick. What the page does before that task
// keeps its behaviour:
// - a canvas box changed is drawn by that frame, the canvas's buffer taking it as that frame's
//   image goes on it at its slot, the next tick (`../gpu/core/drawingSize.ts`);
// - a capture, taken aside, and a wait for pages, the engine's flush, resolve; the owed frame is
//   drawn once at most — none where they hold the loop as its task runs, its date then put back as
//   a held tick's —, no date is left set aside, and the loop draws again at its next ticks.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { canvasOf } from './world/engineWorld.fixture.ts'
import { createWorld, type World } from './world/world.ts'
import { STEP_MS } from './world/drawingWorld.fixture.ts'
import { frameQueue } from '../frame/schedule/frameQueue.fixture.ts'
import { webgpuPagesEngine } from '../frame/backend/pages.ts'
import { createWebgpuPagesRuntime, type WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { capture } from '../api/capture/index.ts'
import { drawingSize } from '../gpu/core/drawingSize.ts'

/** The refresh the gate reads, ms, and the lead read high past it. */
const REFRESH_MS = 1000 / 120,
  LEAD_MS = 2 * REFRESH_MS

/** A world drawing on the mock device, its own loop on display frames the test runs, its engine's
 *  runtime kept, and what each of its frames lived (`log`). */
function loopedWorld(t: TestContext) {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND),
    frames = frameQueue(),
    listening = { addEventListener() {}, removeEventListener() {} }
  const view = {
    ...listening,
    // A display frame's timestamp is the clock's as it runs, as a browser's is its own vsync's.
    requestAnimationFrame: (run: FrameRequestCallback) =>
      frames.request(() => run(performance.now())),
    cancelAnimationFrame: frames.cancel,
    matchMedia: () => ({ ...listening, matches: false }),
    devicePixelRatio: 1,
  }
  const canvas = Object.assign(canvasOf(gpu.device), {
    ownerDocument: { defaultView: view, pointerLockElement: null, ...listening },
  })
  const kept: { rt?: WebgpuPagesRuntime } = {}
  const options = {
    interactive: true,
    device: gpu.device,
    fixedTimeStep: STEP_MS,
    engine: (context: never) =>
      webgpuPagesEngine(context, (kept.rt = createWebgpuPagesRuntime(context))),
  }
  const world = createWorld(canvas, options as never)
  t.after(() => world.dispose())
  const log: string[] = []
  world.beforeFrame(() => void log.push('before'))
  world.onFrame(() => void log.push('after'))
  return { world, frames, canvas, kept, log }
}

const tasks = async () => {
  for (let turn = 0; turn < 3; turn++) await new Promise(setImmediate)
}

/** The display frames run till the loop drew one (`log` grew). */
async function drawn(frames: ReturnType<typeof frameQueue>, world: World, log: string[]) {
  const heard = log.length
  world.invalidate()
  for (let turn = 0; log.length === heard && turn < 500; turn++) {
    frames.run()
    await tasks()
  }
  assert.ok(log.length > heard, 'the loop drew a frame')
}

/** The gate opened on the kept runtime: the refresh measured, images a refresh later, the lead read
 *  high past the refresh. */
function gated(rt: WebgpuPagesRuntime) {
  const { scale } = rt.views.main
  Object.defineProperty(scale, 'refreshMs', { configurable: true, value: REFRESH_MS })
  Object.defineProperty(scale, 'presentsAfter', { configurable: true, value: 1 })
  Object.defineProperty(scale.pace.reading, 'cpu', { get: () => LEAD_MS, set() {} })
}

/** Display frames run till one posts its frame: nothing of it drawn in the tick. */
function posted(frames: ReturnType<typeof frameQueue>, rt: WebgpuPagesRuntime, log: string[]) {
  for (let turn = 0; turn < 50; turn++) {
    const heard = log.length
    frames.run()
    if (Number.isFinite(rt.run.frameAfterUpdate ?? Number.NaN)) {
      assert.equal(log.length, heard, 'nothing of the frame in its tick')
      return log.length
    }
  }
  assert.fail('no tick posted its frame')
}

test('a frame posted after its tick’s update draws a canvas box changed before it, and after a capture or a wait for pages taken meanwhile, once each', async (t) => {
  const { world, frames, canvas, kept, log } = loopedWorld(t)
  await world.awaitPages()
  await drawn(frames, world, log)
  const rt = kept.rt
  assert.ok(rt, 'the engine’s runtime kept')
  gated(rt)
  // A resize before the task: the posted frame follows the box, as one drawn in its tick does.
  let heard = posted(frames, rt, log)
  Object.assign(canvas, { clientWidth: 48, clientHeight: 40 })
  await tasks()
  assert.deepEqual(log.slice(heard), ['before', 'after'], 'the owed frame drawn once')
  const { width, height } = drawingSize(canvas)
  assert.deepEqual([width, height], [48, 40], 'drawn at the box it found')
  assert.ok(Number.isNaN(rt.run.frameAfterUpdate!), 'its date taken')
  // A canvas showing an image takes a new size with the first image presented at it: that frame's,
  // at its slot — a refresh on, on the clock the ticks run at —, as for a frame drawn in its tick.
  assert.deepEqual([canvas.width, canvas.height], [64, 64], 'the image before still shown')
  for (let turn = 0; canvas.width === 64 && turn < 200; turn++) {
    frames.run()
    await tasks()
  }
  assert.deepEqual([canvas.width, canvas.height], [48, 40], 'its image on the canvas at its slot')
  // A capture, then a wait for pages, before the task.
  const aside = [
    ['a capture', () => capture.buffer(world, { width: 8, height: 8 })],
    ['a wait for pages', () => world.awaitPages()],
  ] as const
  for (const [what, take] of aside) {
    heard = posted(frames, rt, log)
    // Resolved, whatever it holds meanwhile.
    await take()
    await tasks()
    const owed = log.slice(heard).filter((one) => one === 'after').length
    assert.ok(owed <= 1, `${what}: the owed frame drawn ${owed} times`)
    assert.ok(Number.isNaN(rt.run.frameAfterUpdate!), `${what}: no date left set aside`)
    await drawn(frames, world, log)
  }
})
