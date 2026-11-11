// A headless world's `render()` is its tick, as Unreal's test world is ticked by hand
// (`FTestWorldWrapper::TickTestWorld`): it lives one frame at once — its clock, its clips, its hooks
// before and after — and draws nothing. Frame by frame, it lives what a world that draws lives: the
// same hooks in the same order, the same deltas and times on a fixed time step, the same clip
// advanced, as a normal world on the mock device draws them. Its controller steps as a world that
// draws steps it: by its own loop, never by `render()` where its page leads it (`interactive: false`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { animation } from '../../../sdk-core/src/world/animation/family.ts'
import { geometry } from '../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../sdk-core/src/world/object/index.ts'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { canvasOf } from '../session/world/engineWorld.fixture.ts'
import { frameQueue } from '../frame/schedule/frameQueue.fixture.ts'
import { createWorld, type World } from '../session/world/world.ts'
import { controlsLoop } from '../session/world/controls/controlsHandle.ts'
import { headless } from './headlessFamily.ts'

/** Each frame lives 10 ms, whatever the wall clock. */
const STEP_MS = 10

/** A world that draws: `createWorld` on a mock device, its page leading it, disposed after `t`. */
function drawingWorld(t: TestContext) {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND)
  const options = { interactive: false, device: gpu.device, fixedTimeStep: STEP_MS }
  const world = createWorld(canvasOf(gpu.device), options)
  t.after(() => world.dispose())
  return world
}

/** `world`'s scene given a box sliding 10 m a second on a clip, and its hooks heard: what each
 *  frame lives, in order — the time ahead of it, then its delta, time, number and the box's place. */
function scripted(world: World) {
  const log: (string | number)[][] = []
  const root = object.group(),
    box = object.mesh(geometry.box(1, 1, 1), material.meshStandard())
  box.name = 'box'
  root.add(box)
  const slide = animation.clip('slide', 1, [
    animation.numberTrack('box.position.x', [0, 1], [0, 10]),
  ])
  animation.createMixer(root).clipAction(slide).play()
  world.scene.add(root)
  world.beforeFrame(({ delta, time }) => log.push(['before', delta, time, box.position.x]))
  world.onFrame(({ delta, time, frame }) => log.push(['after', delta, time, frame, box.position.x]))
  return log
}

/** One frame asked of `world`, waited for until its hooks heard it: a world that draws may draw it
 *  once its session can. */
async function framed(world: World, log: unknown[]) {
  const heard = log.length
  world.render()
  for (let turn = 0; log.length === heard && turn < 500; turn++) await new Promise(setImmediate)
  assert.ok(log.length > heard, 'the frame was lived')
}

test('a headless world’s render lives a frame at once, as a world that draws lives it: the same hooks, deltas, times and clip', async (t) => {
  const drawing = drawingWorld(t)
  const ticked = (await headless()).createWorld(null, {
    fixedTimeStep: STEP_MS,
    interactive: false,
  })
  t.after(() => ticked.dispose())
  const [drawn, lived] = [drawing, ticked].map(scripted)
  await drawing.awaitPages()
  const heard = lived.length
  ticked.render()
  assert.equal(lived.length, heard + 2, 'lived at once: its hooks before and after')
  await framed(drawing, drawn!)
  for (let frame = 1; frame < 4; frame++) {
    await framed(drawing, drawn!)
    await framed(ticked, lived!)
  }
  assert.deepEqual(lived, drawn, 'frame by frame, what a world that draws lives')
  const placed = lived!.at(-1)![4] as number
  assert.ok(Math.abs(placed - 0.3) < 1e-12, `the clip advanced 30 ms: 0.3 m, not ${placed}`)
  assert.equal(ticked.quality.renderSize, null, 'nothing drawn')
})

/** What the window lends a world's own loop: its display frames, which the test runs (`frames`). */
function windowOf(frames: ReturnType<typeof frameQueue>) {
  const listening = { addEventListener() {}, removeEventListener() {} }
  return {
    ...listening,
    requestAnimationFrame: frames.request,
    cancelAnimationFrame: frames.cancel,
    matchMedia: () => ({ ...listening, matches: false }),
    devicePixelRatio: 1,
  }
}

/** A world that draws on a mock device, its orbit controller listening on its canvas, its page
 *  leading it or not (`interactive`): its own loop draws at the display frames the test runs. */
function controlledWorld(
  t: TestContext,
  interactive: boolean,
  frames: ReturnType<typeof frameQueue>,
) {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND)
  const ownerDocument = { defaultView: windowOf(frames), pointerLockElement: null }
  const canvas = Object.assign(canvasOf(gpu.device), {
    ownerDocument: { ...ownerDocument, addEventListener() {}, removeEventListener() {} },
  })
  const options = { interactive, device: gpu.device, fixedTimeStep: STEP_MS }
  const world = createWorld(canvas, { ...options, controls: 'orbit' })
  t.after(() => world.dispose())
  return world
}

/** What each frame of `world` lives, in order: its delta and time ahead of it, then with its number. */
function hooksOf(world: World) {
  const log: number[][] = []
  world.beforeFrame(({ delta, time }) => log.push([delta, time]))
  world.onFrame(({ delta, time, frame }) => log.push([delta, time, frame]))
  return log
}

/** The deltas `world`'s controller is stepped by, in order: what its frames step — the world's
 *  controls loop (`controlsLoop`), which steps the controller in place, never `controls.update`. */
function steppedOf(world: World) {
  const stepped: number[] = []
  const loop = controlsLoop(world.controls)
  const update = loop.update
  loop.update = (delta: number) => (stepped.push(delta), update(delta))
  return stepped
}

/** One frame of `world`'s own loop: asked, then the display frames run until its hooks heard it. */
async function looped(world: World, log: unknown[], frames: ReturnType<typeof frameQueue>) {
  const heard = log.length
  world.invalidate()
  for (let turn = 0; log.length === heard && turn < 500; turn++) {
    frames.run()
    await new Promise(setImmediate)
  }
  assert.ok(log.length > heard, 'its loop drew the frame')
}

for (const interactive of [true, false])
  test(`a headless world’s tick steps its controller as a world that draws steps it, interactive ${interactive}: by its loop, never by a page that leads it`, async (t) => {
    const frames = frameQueue()
    const drawing = controlledWorld(t, interactive, frames)
    const ticked = (await headless()).createWorld(null, {
      controls: 'orbit',
      fixedTimeStep: STEP_MS,
      interactive,
    })
    t.after(() => ticked.dispose())
    const [drawn, lived] = [drawing, ticked].map(hooksOf)
    const [drawnSteps, livedSteps] = [drawing, ticked].map(steppedOf)
    await drawing.awaitPages()
    const drawnFrame = () =>
      interactive ? looped(drawing, drawn!, frames) : framed(drawing, drawn!)
    // A loop draws its first frame as its session opens: the headless world lives as many, each
    // tick one frame, so a few ticks at most.
    for (let tick = 0; tick < 4 && lived!.length < drawn!.length; tick++) ticked.render()
    assert.equal(lived!.length, drawn!.length, 'the headless world lived the frames already drawn')
    for (let at = 0; at < 3; at++) {
      if (at === 2) for (const world of [drawing, ticked]) world.controls.autoUpdate = false
      await drawnFrame()
      ticked.render()
    }
    assert.deepEqual(lived, drawn, 'frame by frame, what a world that draws lives')
    const expected = interactive ? [0, STEP_MS / 1000, STEP_MS / 1000] : []
    assert.deepEqual(drawnSteps, expected, 'a world that draws: stepped by its loop alone')
    assert.deepEqual(livedSteps, drawnSteps, 'the headless world: stepped as it is')
  })
