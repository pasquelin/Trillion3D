// A world's frames — a controller stepped, the hooks told the real seconds too — allocate nothing,
// whatever the optimiser inlines: 20 000 frames of each world below, once warm, run no collection
// and the heap grows by less than one boxed number a frame. Every number the frames' parts hand
// each other lies in a typed slot or a field, and the seconds a controller is handed are one box
// kept while the steps live the same seconds (`FramesState.handed`, `handedReal`). The controller
// keeps what it is handed in a field that held `null` first: a box is stored as it is, a bare
// number is boxed anew whether its call is inlined or not, so the bytes count what it is handed.
// The display frame's timestamp is read where a browser's document timeline holds it, a field: the
// bytes counted are the frames', not those of the platform's clock. A file of its own: a clock of
// another test's would make the frames' calls of it polymorphic.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import { createWorldFrames, NOT_DRAWN } from './frames.ts'
import { FRAMES, settledRuns } from './allocation.fixture.ts'

/** A 60 Hz display's refresh, ms. */
const PERIOD = 1000 / 60

/** A browser's document timeline for the length of `t`, its time moved on by the test. */
function timelineOf(t: TestContext) {
  const timeline = { currentTime: 0 }
  Object.assign(globalThis, { document: { timeline } })
  t.after(() => delete (globalThis as { document?: unknown }).document)
  return timeline
}

/** A controller the frames step, on the real time or not: how often it was asked which, and the
 *  last seconds it was handed, kept as they came. */
function controller(realTime: boolean) {
  const controls = {
    autoUpdate: true,
    asked: 0,
    handed: null as number | null,
    get realTime() {
      controls.asked++
      return realTime
    },
    update(delta: number) {
      controls.handed = delta
    },
  }
  return controls
}

/** The host sample a browser's frames are dispatched with: the display's refresh written after
 *  the sample was made, as the engine's metrics write it once its clock found one. */
function sampleOf() {
  const metrics: FrameMetrics = { ...NOT_DRAWN }
  metrics.displayRefreshMs = PERIOD
  return metrics
}

/** One display frame a period on: `frames` stepped with `controls` over `scene`, then dispatched
 *  with `metrics`. */
const periodFrame =
  (
    timeline: { currentTime: number },
    frames: ReturnType<typeof createWorldFrames>,
    controls: ReturnType<typeof controller>,
    scene: Object3D,
    metrics: FrameMetrics,
  ) =>
  () => {
    timeline.currentTime += PERIOD
    frames.step(controls, scene)
    frames.dispatch(metrics)
  }

test('a world that never touches its clock steps its frames allocating nothing, its controller never asked for the real time', async (t) => {
  const timeline = timelineOf(t)
  const frames = createWorldFrames(undefined, 10),
    scene = new Object3D(),
    metrics = { ...NOT_DRAWN },
    controls = controller(false)
  const real = new Float64Array(1)
  frames.add(({ realDelta }) => void (real[0] += realDelta))
  const runs = await settledRuns(periodFrame(timeline, frames, controls, scene, metrics))
  assert.ok(runs.at(-1)!.startsWith('none'), `${FRAMES} frames allocated: ${runs.join('; ')}`)
  assert.equal(controls.asked, 0, 'the controller never asked')
  assert.ok(real[0] > 0, 'the hooks told the real seconds')
})

test('a world on the display’s grid steps its frames allocating nothing, a dropped display frame among them', async (t) => {
  const timeline = timelineOf(t)
  // The browser's case: no fixed step and the display's refresh known, so each step spans the
  // grid's delta (`frameGrid.ts`) as the loop's pace judges it (`loopPace.ts`).
  const frames = createWorldFrames(),
    scene = new Object3D(),
    metrics = sampleOf(),
    controls = controller(false)
  // The frames whose step lived one period, two, and any other number.
  const lived = new Uint32Array(3)
  frames.add(({ realDelta }) => {
    lived[realDelta === PERIOD / 1000 ? 0 : realDelta === (2 * PERIOD) / 1000 ? 1 : 2]++
  })
  let frame = 0
  const runs = await settledRuns(() => {
    // One display frame in sixty dropped: the image after it is shown two refreshes on.
    timeline.currentTime += ++frame % 60 === 0 ? 2 * PERIOD : PERIOD
    frames.step(controls, scene)
    frames.dispatch(metrics)
  })
  assert.ok(runs.at(-1)!.startsWith('none'), `${FRAMES} frames allocated: ${runs.join('; ')}`)
  assert.equal(lived[1], Math.floor(frame / 60), 'each dropped frame lived two periods')
  // Every other frame lived one period, but the first, which spans nothing, and at most one the
  // grid read on its own timestamps before three intervals put it on the grid.
  assert.ok(lived[0] + lived[1] >= frame - 2, `on the grid: ${lived.join(', ')}`)
  assert.equal(controls.asked, 0, 'the controller never asked')
})

test('a paused or dilated world steps a controller on the real time allocating nothing, handed the real seconds', async (t) => {
  const timeline = timelineOf(t)
  // A viewer's camera in a paused world (an editor's), or in a slow-motion one: the clock maps
  // each step to other seconds, and the controller moves by the real ones all the same.
  for (const pace of ['paused', 'dilated'] as const) {
    const frames = createWorldFrames(),
      scene = new Object3D(),
      metrics = sampleOf(),
      controls = controller(true)
    if (pace === 'paused') frames.worldClock.paused = true
    else frames.worldClock.timeDilation = 0.25
    const runs = await settledRuns(periodFrame(timeline, frames, controls, scene, metrics))
    assert.ok(runs.at(-1)!.startsWith('none'), `${pace}: ${FRAMES} frames: ${runs.join('; ')}`)
    assert.ok(controls.asked > 0, `${pace}: the controller asked`)
    assert.equal(controls.handed, PERIOD / 1000, `${pace}: handed a frame's real seconds`)
  }
})
