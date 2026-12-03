// How far a still pixel's history reaches as its view stands (`stillReachOf`, `TaaView.layers.w`):
// the images the camera stood counted in a row (`standCamera`), none past a move or a dropped
// history; the reach none until a history has filled, whole once it has forgotten the view before,
// in proportion between — the softer samples the camera's motion left are forgotten as a history of
// one forgets them —, told on an image where something moves alone (`Velocity.still`, the verdict
// the still images are counted by): a still image weighs one whole history, and its view is held at
// a history of one's count whatever the camera stood.
// Mutants, each red here: `standCamera` counting a moved camera (`frame.stood + 1` always);
// `cameraStood` not asking a history (`frame.hasHistory &&` dropped); `dropTaaHistory` keeping the
// count (`frame.stood = 0` dropped); the reach grown from the first image stood (`frame.stood` for
// `frame.stood - filled`); the velocity stage not counting (`standCamera` dropped from
// `encodeVelocity`); the pass not telling the reach (`layerTerms.reach` left 0 in `layersOf`), or
// telling it on a still image
// (`s/layerTerms\.reach = layerTerms\.still \? 0 : stillReachOf/layerTerms.reach = stillReachOf/` in
// `frame.ts`).
import { commitSubmitted } from '../../gpu/core/frameRetire.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { TAA_VIEW } from './bindingsWgsl.ts'
import { runtime } from './frame.fixture.ts'
import { createTaaFrameState } from './frameState.ts'
import { STILL_HISTORIES } from './historyWgsl.ts'
import { upscalePhases } from './jitter.ts'
import {
  dropTaaHistory,
  standCamera,
  stillReachOf,
  taaForgettingImages,
  taaHistoryImages,
} from './landing.ts'

/** An image's camera counted, its encoder submitted as the frame entry submits it (`standCamera`). */
function stand(frame: Parameters<typeof standCamera>[0], cam: Parameters<typeof standCamera>[1]) {
  const encoder = {} as GPUCommandEncoder
  standCamera(frame, cam, encoder)
  commitSubmitted(encoder)
}

/** A camera whose view-projection moves it `x` along its first axis. */
const camera = (x: number) => {
  const viewProjection = Float64Array.from(IDENTITY_MATRIX4)
  viewProjection[12] = x
  return { viewProjection, eye: Float64Array.from([x, 0, 0]) } as unknown as EngineCamera
}

test('the images a camera stood are counted in a row: none past a move, nor with no history', () => {
  const frame = createTaaFrameState()
  const still = camera(0),
    moved = camera(1)
  frame.hasHistory = true
  // The camera of the image the history holds, which the velocity stage keeps for this image.
  frame.before = {
    viewProjection: Float64Array.from(still.viewProjection),
    eye: new Float64Array(3),
    image: 7,
  }
  stand(frame, still)
  stand(frame, still)
  assert.equal(frame.stood, 2)
  stand(frame, moved)
  assert.equal(frame.stood, 0, 'moved')
  stand(frame, still)
  assert.equal(frame.stood, 1)
  dropTaaHistory(frame)
  assert.equal(frame.stood, 0, 'dropped')
  stand(frame, still)
  assert.equal(frame.stood, 0, 'no history')
})

test("a still pixel's reach grows from a history filled to a history forgotten, as the camera stands; the hold's count is a history of one's whatever it stood", () => {
  // Half the display's side: 37 phases, a quarter of a sample a display pixel an image, 9.25 a cycle.
  const frame = createTaaFrameState()
  frame.phases = upscalePhases(960, 1920)
  const filled = taaHistoryImages(frame, 960, 1920),
    forgotten = taaForgettingImages(frame, 960, 1920)
  // 92 samples forget the view before under a display step (`imagesToForget(16)`): 10 cycles.
  assert.deepEqual([filled, forgotten], [74, 370])
  const reachAt = (stood: number) => {
    frame.stood = stood
    return stillReachOf(frame, 960, 1920)
  }
  assert.equal(reachAt(0), 0)
  assert.equal(reachAt(filled), 0, 'filled')
  assert.ok(Math.abs(reachAt((filled + forgotten) / 2) - (STILL_HISTORIES - 1) / 2) < 1e-12)
  assert.equal(reachAt(forgotten), STILL_HISTORIES - 1, 'forgotten')
  assert.equal(reachAt(10 * forgotten), STILL_HISTORIES - 1)
  // A still image weighs one whole history: its view forgets as a history of one, the camera's
  // standing aside.
  assert.equal(taaForgettingImages(frame, 960, 1920), 370, 'a camera that stood long')
})

test('an image where something moves under a camera that stood tells the pass the reach grown; a still image and a moved camera none', () => {
  const { rt, cam, temporal, frame } = runtime()
  const selection = rt.run.gpuSelection as unknown as { posesMoving: boolean }
  const reachOf = (uniform: Float32Array | null) => uniform![TAA_VIEW.at.layers + 3]
  // A placement moves by itself at every image: none is still.
  selection.posesMoving = true
  const reaches = Array.from({ length: 140 }, () => reachOf(frame(true)))
  const filled = taaHistoryImages(temporal.frame, 64, 64),
    forgotten = taaForgettingImages(temporal.frame, 64, 64)
  assert.ok(forgotten < reaches.length, `${forgotten} images to forget`)
  assert.ok(
    reaches.slice(0, filled).every((reach) => reach === 0),
    'none until a history fills',
  )
  assert.ok(
    reaches.every((reach, i) => i === 0 || reach >= reaches[i - 1]),
    'growing',
  )
  assert.equal(reaches.at(-1), STILL_HISTORIES - 1, 'whole once a history forgot the view before')
  // Nothing moves: a still image weighs one whole history, its view held once a history of one
  // forgot the view before.
  selection.posesMoving = false
  assert.equal(reachOf(frame(true)), 0, 'a still image')
  // Something moves again: the reach the camera's standing grew, at once.
  selection.posesMoving = true
  assert.equal(reachOf(frame(true)), STILL_HISTORIES - 1, 'moving again')
  // The camera moves: the count starts again.
  selection.posesMoving = true
  cam.viewProjection = Float64Array.from(IDENTITY_MATRIX4, (v, i) => (i === 12 ? 0.25 : v))
  assert.equal(reachOf(frame(true)), 0, 'a moved camera')
  assert.equal(temporal.frame.stood, 0)
})
