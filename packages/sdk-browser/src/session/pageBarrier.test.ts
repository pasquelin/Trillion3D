// A wait for pages while the world moves: the session's loop steps the world at each display frame
// — its clips, its ragdolls' bodies, its particles: `beforeFrame` —, while the wait draws the images
// it converges on. The barrier holds the loop: a pose moved under it would keep it drawing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { frameQueue } from '../frame/schedule/frameQueue.fixture.ts'
import { createPageStreamer } from '../geometry/streaming/pageStreamer.ts'
import { createPageCache } from '../geometry/streaming/pageCache.ts'
import { frameWaits } from './familyUse.ts'
import { startInteractiveExplorer } from './interactive.ts'
import { createExplorerLifecycle } from './lifecycle.ts'
import { createPageBarrier } from './pageBarrier.ts'

type Inputs = Parameters<typeof createExplorerLifecycle>[1]

const turn = () => new Promise((wake) => setImmediate(wake))
/** The images a flush draws at most before it gives up converging (the barrier's own bounds). */
const BOUND = 64
const NO_RANKS = { urls: [], held: [], heldCount: 0, entered: [], enteredCount: 0 }

/** A session whose loop steps the world at every display frame, the display ticking while a flush
 *  runs, and whose engine converges as a barrier does: it draws images of the pose until two in a
 *  row show the same one. `frames` runs the display. */
function movingSession(t: { after: (done: () => void) => void }) {
  const frames = frameQueue()
  const barrier = createPageBarrier()
  const seen = { pose: 0, steps: 0, drawn: 0, stepsInFlush: 0, images: [] as number[] }
  let flushing = false
  const engine = {
    render() {},
    pendingUrls: () => [],
    retainedRanks: () => ({ ...NO_RANKS, exited: [], exitedCount: 0 }),
    async flush() {
      flushing = true
      let images = 0
      for (let last = NaN; images < BOUND && last !== seen.pose; images++) {
        last = seen.pose
        // The display ticks while the device draws the image.
        frames.run()
        await turn()
      }
      seen.images.push(images)
      flushing = false
    },
  }
  const streamer = createPageStreamer([], 'http://cache/', { cache: createPageCache() })
  t.after(() => streamer.dispose())
  const lifecycle = createExplorerLifecycle(
    { scope: 'slice' } as never,
    {
      ...{ check() {}, state: {}, streamer, engine, camera: {}, barrier },
      streaming: { pending: () => undefined },
    } as unknown as Inputs,
  )
  const step = () => {
    seen.pose++
    seen.steps++
    if (flushing) seen.stepsInFlush++
  }
  loop(
    frames,
    () => frameWaits({}, barrier),
    step,
    () => seen.drawn++,
  )
  return { frames, lifecycle, seen }
}

/** The session's own loop on a stub window: `waits` what its frame waits for, `step` its host's
 *  prologue — the world's frame —, `draw` its image. */
function loop(
  frames: ReturnType<typeof frameQueue>,
  waits: () => Promise<void> | undefined,
  step: () => void,
  draw: () => void,
) {
  const listeners = { addEventListener() {}, removeEventListener() {} }
  const view = {
    ...listeners,
    requestAnimationFrame: frames.request,
    cancelAnimationFrame: frames.cancel,
    matchMedia: () => listeners,
    devicePixelRatio: 1,
  }
  const runtime = {
    canvas: { clientWidth: 4, clientHeight: 4, ownerDocument: { defaultView: view } },
    options: { width: 4, height: 4, pixelRatio: 1 },
    ownedControls: [],
    state: { disposed: false, drawing: true },
    frameWaits: waits,
    engine: { holdsFrame: () => false, skipsFrame: () => false, drawsApart: () => false },
    pendingFrame: async () => true,
  }
  const explorer = { render: () => (draw(), {}), resize() {} }
  const config = { manifestUrl: '', pixelRatio: 1, beforeFrame: step }
  const events = { emit() {}, diagnose() {} }
  startInteractiveExplorer(explorer as never, runtime as never, config, events)
}

test('a wait for pages ends while the world moves: no frame steps it while the wait draws', async (t) => {
  const { frames, lifecycle, seen } = movingSession(t)
  const moved = seen.steps
  await lifecycle.awaitPages({ image: false })
  assert.equal(seen.stepsInFlush, 0, 'nothing the world plays moved under the barrier')
  assert.equal(seen.images.length, 3, 'the wait draws its three images')
  assert.ok(
    seen.images.every((images) => images <= 2),
    `each flush converged on a still pose: ${seen.images}`,
  )
  // Its images through, the loop steps and draws the world again.
  const drawn = seen.drawn
  frames.run()
  assert.ok(seen.steps > moved && seen.drawn > drawn, 'the world moves on')
})

test("a frame asked while a wait draws waits for it; the barrier's end, or its failure, frees it", async () => {
  const barrier = createPageBarrier()
  const none = barrier.running
  assert.equal(none, undefined, 'no wait: the frame draws')
  let fail!: (error: Error) => void
  const failing = barrier.hold(() => new Promise<void>((_, reject) => (fail = reject)))
  let finish!: () => void
  const finishing = barrier.hold(() => new Promise<void>((resolve) => (finish = resolve)))
  const held = barrier.running
  assert.ok(held, 'the frame waits')
  let freed = false
  void held.then(() => (freed = true))
  fail(new Error('a flush that failed'))
  await assert.rejects(failing, /a flush that failed/)
  await turn()
  assert.equal(freed, false, 'another wait still draws')
  finish()
  await finishing
  await turn()
  assert.ok(freed, 'the last wait through frees the frame')
  assert.equal(barrier.running, undefined)
})
