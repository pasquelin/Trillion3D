// A still view is held once its history has forgotten the view before at the reach its images give a
// still pixel (`taaForgettingImages`, #1598): a still image, as one where something moves, weighs a
// still pixel's history up to `STILL_HISTORIES` whole histories (`stillReachOf`, `TaaView.layers.w`),
// so a sample forgets less of the view before — `ln(1 + 1/(16R)) / ln(1 + 1/16)` of a history of
// one's at a reach of `R` —, and a view held at a history of one's count kept a quarter of the view
// before at the full reach. The count follows the run's images, each at the reach the images its
// camera stood give it, from those it had stood at the image that began the run (`reachFrom`).
// Mutants, each red here:
// - `s/if \(!still\) state\.reachFrom = state\.stood/if (!still) state.reachFrom = 0/` (`frame.ts`):
//   a run begun under a camera that stood long counted as from a camera that just stopped;
// - `/^  frame\.reachFrom = 0$/d` (`landing.ts`): a dropped history keeps the count it had;
// - `s/Math\.log\(1 \+ 1 \/ \(samples \* \(1 \+ reachBeyondOne\(stood, filled, span\)\)\)\) \/ one/1/`
//   (`landing.ts`): every image counted at a history of one;
// - `s/sum = phases \* share\(first\)/sum = phases/` (`landing.ts`): the full reach counted as one;
// - `s/if \(same && c\.filled === filled && c\.span === span && c\.samples === samples\) return c\.images/if (c.images) return c.images/`
//   (`landing.ts`): a frame's count kept past a change of its run.
import test from 'node:test'
import assert from 'node:assert/strict'
import { imagesToForget } from '../../lighting/bounce/screen/historyReady.ts'
import { runtime } from './frame.fixture.ts'
import { createTaaFrameState } from './frameState.ts'
import { STILL_HISTORIES } from './historyWgsl.ts'
import { upscalePhases } from './jitter.ts'
import { dropTaaHistory, taaForgettingImages } from './landing.ts'

/** Half the display's side: 37 phases, 9.25 samples a cycle at a display pixel; a history of one
 *  fills in 74 images and forgets in 370 (`stillReach.test.ts`), the reach growing between. */
const RENDER = 960,
  DISPLAY = 1920
const PHASES = upscalePhases(RENDER, DISPLAY)
const PER_CYCLE = PHASES / 4
const FILLED = 74,
  FORGOTTEN = 370
/** The samples a history of one, sixteen a display pixel, forgets the view before in. */
const HITS = imagesToForget(16)
/** What a sample at a reach of `reach` histories forgets of the view before, in a history of one's. */
const shareAt = (reach: number) => Math.log(1 + 1 / (16 * reach)) / Math.log(1 + 1 / 16)
/** The reach of an image whose camera stood `stood` images (`stillReachOf`). */
const reachAt = (stood: number) =>
  1 + (STILL_HISTORIES - 1) * Math.min(1, Math.max(0, (stood - FILLED) / (FORGOTTEN - FILLED)))

/** A frame of that size whose still run began under a camera that had stood `reachFrom` images. */
function frameFrom(reachFrom: number) {
  const frame = createTaaFrameState()
  frame.phases = PHASES
  frame.reachFrom = reachFrom
  return frame
}
const countOf = (frame: ReturnType<typeof createTaaFrameState>) =>
  taaForgettingImages(frame, RENDER, DISPLAY)

test('a run begun under a camera that stood past the reach’s growth forgets at the full reach: some four times the images of a history of one', () => {
  const full = PHASES * Math.ceil(HITS / (PER_CYCLE * shareAt(STILL_HISTORIES)))
  assert.equal(full, 1443)
  assert.equal(countOf(frameFrom(FORGOTTEN)), full)
  assert.equal(countOf(frameFrom(10 * FORGOTTEN)), full)
})

test('a run begun as the camera stopped forgets image by image at the reach each is given, held at the end of a cycle', () => {
  // Each image blends a quarter of a sample into a display pixel, at its own reach.
  let hits = 0,
    images = 0
  while (images === 0 || images % PHASES !== 0 || hits < HITS)
    hits += (PER_CYCLE / PHASES) * shareAt(reachAt(images++))
  assert.equal(countOf(frameFrom(0)), images)
  assert.equal(images, 999)
  assert.ok(FORGOTTEN < images && images < 1443)
})

test('a frame’s count follows its run, each frame keeps its own, and a dropped history counts from none stood', () => {
  const a = frameFrom(0),
    b = frameFrom(FORGOTTEN)
  assert.deepEqual([countOf(a), countOf(b), countOf(a)], [999, 1443, 999])
  a.reachFrom = FORGOTTEN
  assert.equal(countOf(a), 1443, 'counted again for its new run')
  dropTaaHistory(a)
  assert.equal(a.reachFrom, 0)
  assert.equal(countOf(a), 999)
})

test('the image that begins a still run notes how long the camera had stood, kept through the run', () => {
  const { rt, temporal, frame } = runtime()
  const selection = rt.run.gpuSelection as unknown as { posesMoving: boolean }
  // A placement moves at every image: each begins the run again.
  selection.posesMoving = true
  for (let k = 0; k < 40; k++) frame(true)
  const { stood } = temporal.frame
  assert.ok(stood > 30, `${stood} images stood`)
  assert.equal(temporal.frame.reachFrom, stood)
  selection.posesMoving = false
  for (let k = 0; k < 5; k++) frame(true)
  assert.deepEqual([temporal.frame.reachFrom, temporal.frame.stood], [stood, stood + 5])
  // Its images reach further than a run begun as the camera stopped: it forgets later.
  const stopped = Object.assign(createTaaFrameState(), { phases: temporal.frame.phases })
  assert.ok(taaForgettingImages(temporal.frame, 64, 64) > taaForgettingImages(stopped, 64, 64))
})
