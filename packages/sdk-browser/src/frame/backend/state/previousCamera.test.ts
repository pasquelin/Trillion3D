// The camera of the image before (`beginCamera`, `cameraSeen`) is counted in the images drawn or held
// still (`run.images`), never the frames (#1618): a frame asked and not drawn — a loading's, a
// refused submit — is no image, and its retry is the same image, so a history the image before drew
// still reprojects with that image's camera; the retry draws with the camera it holds now.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  beginCamera,
  cameraSeen,
  previousCameraOf,
  previousViewProjectionOf,
} from './previousCamera.ts'
import { framesNotDrawn, imageCounted } from '../../loop/imageCount.fixture.ts'
import type { WebgpuPagesRuntime } from '../runtime.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'

/** A camera at `x`: its view-projection and eye tell it apart. */
const at = (x: number) =>
  ({
    viewProjection: new Float64Array(16).fill(x),
    eye: new Float64Array([x, 0, 0]),
  }) as unknown as EngineCamera

test('a frame not drawn leaves the camera of the image before, and its retry draws with its own', () => {
  const view = {}
  const run = {
    frame: 0,
    images: 0,
    viewFrames: 0,
    viewImages: 0,
    frameHeld: false,
    heldEmpty: false,
  }
  const rt = { views: { active: view }, run } as unknown as WebgpuPagesRuntime
  framesNotDrawn(run, 3)
  // Image 0 drawn at camera 1; a history drawn at it notes its number.
  beginCamera(rt, at(1))
  const seen = run.images
  imageCounted(run)
  // Image 1 asked at camera 2 and not drawn; its retry, the same image, at camera 3.
  beginCamera(rt, at(2))
  framesNotDrawn(run)
  beginCamera(rt, at(3))
  beginCamera(rt, at(4))
  const before = cameraSeen(previousCameraOf(rt), seen)
  assert.ok(before, 'the history the image before drew reprojects with its camera')
  assert.equal(before.eye[0], 1, 'the image before’s camera, not the frame not drawn’s')
  imageCounted(run)
  // The next image: the one before is the retry, drawn at camera 3 (a second call of its frame
  // changed nothing).
  beginCamera(rt, at(5))
  assert.equal(previousCameraOf(rt).eye[0], 3)
})

// The first image is number 0: a pass that reprojects by the camera of the image before reads its
// camera at image 1, never the zeros of none.
test('the camera of image 0 is the image before of image 1', () => {
  const run = {
    frame: 0,
    images: 0,
    viewFrames: 0,
    viewImages: 0,
    frameHeld: false,
    heldEmpty: false,
  }
  const rt = { views: { active: {} }, run } as unknown as WebgpuPagesRuntime
  beginCamera(rt, at(1))
  assert.equal(previousViewProjectionOf(rt)[0], 0, 'none before the first image')
  imageCounted(run)
  beginCamera(rt, at(2))
  assert.equal(previousViewProjectionOf(rt)[0], 1)
})
