/**
 * THE DRAWN VIEW AS THE WARM-UPS READ IT (`hlodWarm.ts`, `heldWarm.ts`): whether world bounds are
 * seen, how many pixels they cover and how far they lie from the eye, measured each image on the
 * view drawn then — every view drawn is an image of its own, its uniforms and its size the
 * runtime's while it is drawn.
 */
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { boxPointDistance } from '../../../../math/src/geometry/boxDistance.ts'
import { frustumExcludesBox } from '../../../../math/src/geometry/frustum/box.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { FRUSTUM_PLANE_VALUES } from '../../../../math/src/geometry/frustum/frustum.ts'

/** The nearest distance, metres, the pixels world bounds cover are measured from: a centimetre. */
const NEAREST = 0.01

/** The drawn view as `pixelsOf` reads it, taken once an image (`seeView`): its eye in the render
 *  frame, its frustum, and half the projection's scale per axis (`multiple`) and the view's pixels
 *  per unit of it (`scale`). */
export function createViewPixels(rt: WebgpuPagesRuntime) {
  const planes = new Float64Array(FRUSTUM_PLANE_VALUES)
  let eye: readonly number[] = [0, 0, 0],
    multiple = 0,
    scale = 0
  const seeView = () => {
    const uniforms = rt.run.selectionUniforms,
      { pixelScale } = uniforms,
      [width, height] = rt.setup.viewport
    eye = uniforms.cameraWorld
    planes.set(rt.run.gate.cam.planesRelative) // the camera's own, never the cut's: no jitter
    multiple = Math.max(pixelScale[0] / width, pixelScale[1] / height)
    scale = Math.max(pixelScale[0], pixelScale[1])
  }
  /** The pixels the drawn view sees world bounds `box` cover: the diameter of the sphere around
   *  them, projected at their centre's distance — a centimetre at least —, at the view's scale,
   *  twice; none out of its frustum. Read in the render frame, the eye at its origin. */
  const pixelsOf = (box: Float64Array) => {
    const x0 = box[0] - eye[0],
      y0 = box[1] - eye[1],
      z0 = box[2] - eye[2],
      x1 = box[3] - eye[0],
      y1 = box[4] - eye[1],
      z1 = box[5] - eye[2]
    if (frustumExcludesBox(planes, x0, y0, z0, x1, y1, z1)) return 0
    const radius = length3(x1 - x0, y1 - y0, z1 - z0) / 2,
      distance = length3(x0 + x1, y0 + y1, z0 + z1) / 2
    return ((2 * multiple * radius) / Math.max(NEAREST, distance)) * scale * 2
  }
  /** How far world bounds `box` lie from the drawn view's eye: to their nearest point, none from
   *  within. */
  const distanceTo = (box: Float64Array) => boxPointDistance(box, 0, eye[0], eye[1], eye[2])
  return { seeView, pixelsOf, distanceTo }
}

export type ViewPixels = ReturnType<typeof createViewPixels>
