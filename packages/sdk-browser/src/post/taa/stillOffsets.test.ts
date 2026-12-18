// The image's stillness (`imageStill`, `velocityFrame.ts`) counts the offsets that read a clock: a
// placement at rest whose offsets sway with the world's time moves its vertices, and the velocity stage
// writes their vectors; a class whose colour alone reads the clock moves none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { WORLD_TIME } from '../../materials/graph/clocks.ts'
import { createPresentClasses, noteClass } from '../../gpu/core/presentClasses.ts'
import { imageMovers, imageStill } from './velocityFrame.ts'
import { offsetClocksOf } from '../../materials/graph/offsetClocks.ts'
import { classReadingTime } from '../../materials/graph/offsetClocks.fixture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { TaaFrameState } from './frameState.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

test("a class's offsets that read the world's time move its vertices with it; its colour reading it moves none", () => {
  assert.equal(offsetClocksOf([classReadingTime('worldPositionOffset')]), WORLD_TIME)
  assert.equal(offsetClocksOf([classReadingTime('emissive')]), 0)
  // The time times zero: the product drops the clock from the code (`usesKept`), no vertex moves with it.
  assert.equal(offsetClocksOf([classReadingTime('worldPositionOffset', 0)]), 0)
})

/** A view whose drawn class's offset reads the world's time times `amplitude` (its default where
 *  none), the clock at `clock` and the last image drawn at `drawn`: its run, its frame state with a
 *  history of the same projection, and its camera. */
function swayingView(clock: number, drawn: number, amplitude?: number) {
  const drawnClasses = createPresentClasses()
  noteClass(drawnClasses, classReadingTime('worldPositionOffset', amplitude), 1)
  const viewProjection = IDENTITY_MATRIX4.slice()
  const rt = {
    run: { gate: { revisions: { resources: 0 } }, drawnTime: drawn },
    context: { worldClock: Float64Array.from([clock]) },
    vis: { drawnClasses },
  } as unknown as WebgpuPagesRuntime
  const state = {
    hasHistory: true,
    resourcesSeen: 0,
    before: { image: 1, viewProjection },
  } as unknown as TaaFrameState
  const cam = { viewProjection } as unknown as EngineCamera
  return { rt, state, cam }
}

// A still view whose drawn offset reads the time times zero stays still image after image while the
// world's clock runs: no motion to measure, the layers' motion pass drawn on none of them
// (`layerMotionPass` returns at `Velocity.still`), the motion blur none, the history converging.
test('a still view whose offset reads the time times zero is still at every image while the clock runs', () => {
  for (const [amplitude, still] of [
    [0, true],
    [1, false],
  ] as const) {
    const { rt, state, cam } = swayingView(0, 0, amplitude)
    for (let image = 1; image <= 60; image++) {
      rt.context.worldClock![0] = image / 60
      assert.equal(
        imageStill(rt, state, cam, false, false),
        still,
        `amplitude ${amplitude}, image ${image}`,
      )
      rt.run.drawnTime = image / 60
    }
  }
})

test('an image whose drawn offsets sway with a moving clock is not still; the clock standing, it is', () => {
  const { rt, state, cam } = swayingView(2, 0)
  assert.equal(imageStill(rt, state, cam, false, false), false, "the world's time moved")
  rt.run.drawnTime = 2
  assert.equal(imageStill(rt, state, cam, false, false), true, 'the time the last image drew at')
})

test('something moves by itself where a placement moved or an offset sways with a moving clock; a camera that moved alone moves nothing', () => {
  const { rt } = swayingView(2, 2)
  assert.equal(imageMovers(rt, false), false, 'the clock standing: nothing')
  assert.equal(imageMovers(rt, true), true, 'a placement moved')
  rt.context.worldClock![0] = 3
  assert.equal(imageMovers(rt, false), true, 'the offsets sway')
})
