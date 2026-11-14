// Whether the layers' motion the set's target holds is, at each pixel of this image, the motion of its own the layer covering it drew
// (`layersOwnMotion`, #1598): the reflections' accumulation, which runs before this image's blend pass draws it, reads the image
// before's, the camera standing since the image before that, on the same grid. What the front surface, which has no vector, is told
// still by pixel by pixel (`frontStillAt`): a tower's pane beside a car's window that drives.
// Mutants, each red here: the drawing's image compared with the frame before (`run.frame - 1`) instead of the view's last image
// (`TaaFrameState.seen`), or not compared (`drawnAt >= 0`); the camera's stand asked one image (`stood >= 1`), or not asked; the
// grid not compared; an image the velocity stage did not measure taken.
import test from 'node:test'
import assert from 'node:assert/strict'
import { IDENTITY_MATRIX4 } from '../../../math/src/matrix/matrix4.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { runtime } from '../post/taa/frame.fixture.ts'
import { layersOwnMotion } from './layerMotionHeld.ts'

/** Image 9's verdict, the view's last image 7 (a mirror drew image 8): the image the target was drawn at, the images the camera
 *  stood, the grid image 7 was drawn on (this one's, 64 × 32), whether the velocity stage measured this image. */
const verdict = ({ drawnAt = 7, stood = 2, render = [64, 32], measured = true } = {}) =>
  layersOwnMotion({
    gpu: {
      velocity: { measured, frame: { seen: 7, stood, previousRender: Float64Array.from(render) } },
      layerMotion: { drawnAt },
      targetSize: [64, 32],
    },
    run: { frame: 9 },
  } as unknown as WebgpuPagesRuntime)

test('the layers’ motion is their own where the view’s last image drew it, the camera standing two images, on this grid, the image measured', () => {
  assert.equal(verdict(), true, 'drawn by the view’s last image, a mirror drawn between')
  assert.equal(verdict({ drawnAt: 6 }), false, 'drawn an image earlier')
  assert.equal(verdict({ drawnAt: -1 }), false, 'never drawn')
  assert.equal(verdict({ stood: 1 }), false, 'the camera moved at the image that drew it')
  assert.equal(verdict({ stood: 0 }), false, 'the camera moved at this image')
  assert.equal(verdict({ render: [48, 32] }), false, 'drawn on another grid')
  assert.equal(verdict({ render: [64, 24] }), false, 'drawn on another grid, down')
  assert.equal(verdict({ measured: false }), false, 'this image not measured')
})

test('through the images: told from the third the camera stands, an image after the one that drew; none after an image that drew none, nor for two images after the camera moved', () => {
  const { rt, cam, frame } = runtime()
  const selection = rt.run.gpuSelection as unknown as { posesMoving: boolean }
  // A car drives at every image: none is still.
  selection.posesMoving = true
  const target = { drawnAt: -1 }
  Object.assign(rt.gpu, { layerMotion: target })
  const told: boolean[] = []
  // What the reflections read, between the velocity stage and the temporal pass, then the blend pass drawing every layer's motion.
  const image = (draws = true) =>
    frame(true, () => {
      told.push(layersOwnMotion(rt))
      if (draws) target.drawnAt = rt.run.frame
    })
  for (let k = 0; k < 4; k++) image()
  image(false)
  image()
  image()
  cam.viewProjection = Float64Array.from(IDENTITY_MATRIX4, (v, i) => (i === 12 ? 0.25 : v))
  for (let k = 0; k < 3; k++) image()
  assert.deepEqual(told, [false, false, true, true, true, false, true, false, false, true])
})
