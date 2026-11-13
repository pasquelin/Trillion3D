// The image's stillness (`imageStill`, `velocityFrame.ts`) counts the offsets that read a clock: a
// placement at rest whose offsets sway with the world's time moves its vertices, and the velocity stage
// writes their vectors; a class whose colour alone reads the clock moves none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { WORLD_TIME } from '../../materials/graph/clocks.ts'
import { createPresentClasses, noteClass } from '../../gpu/core/presentClasses.ts'
import { imageStill } from './velocityFrame.ts'
import { offsetClocksOf } from '../../materials/graph/offsetClocks.ts'
import { classReadingTime } from '../../materials/graph/offsetClocks.fixture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { TaaFrameState } from './frameState.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

test("a class's offsets that read the world's time move its vertices with it; its colour reading it moves none", () => {
  assert.equal(offsetClocksOf([classReadingTime('worldPositionOffset')]), WORLD_TIME)
  assert.equal(offsetClocksOf([classReadingTime('emissive')]), 0)
})

test('an image whose drawn offsets sway with a moving clock is not still; the clock standing, it is', () => {
  const drawnClasses = createPresentClasses()
  noteClass(drawnClasses, classReadingTime('worldPositionOffset'), 1)
  const viewProjection = Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  const rt = {
    run: { gate: { revisions: { resources: 0 } }, drawnTime: 0 },
    context: { worldClock: Float64Array.from([2]) },
    vis: { drawnClasses },
  } as unknown as WebgpuPagesRuntime
  const state = {
    hasHistory: true,
    resourcesSeen: 0,
    before: { image: 1, viewProjection },
  } as unknown as TaaFrameState
  const cam = { viewProjection } as unknown as EngineCamera
  assert.equal(imageStill(rt, state, cam, false, false), false, "the world's time moved")
  rt.run.drawnTime = 2
  assert.equal(imageStill(rt, state, cam, false, false), true, 'the time the last image drew at')
})
