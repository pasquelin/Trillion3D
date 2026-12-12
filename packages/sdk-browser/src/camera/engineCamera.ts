import {
  createCameraFrame,
  perspectiveField,
  perspectiveNear,
  updateCameraFrame,
  type CameraFrame,
} from '../../../math/src/projection/camera.ts'
import { IDENTITY_MATRIX4 } from '../../../math/src/matrix/matrix4.ts'
import { opticsProjection } from '../../../sdk-core/src/world/camera/referenceProjection.ts'
import {
  createRenderOriginFrame,
  holdRenderOriginFrame,
  updateRenderOriginFrame,
  type RenderOriginFrame,
} from './renderOrigin.ts'
import { NO_VIEW_SET, type ViewSet } from '../../../sdk-core/src/world/camera/viewSet.ts'
import { length3 } from '../../../math/src/vector/vector.ts'

/**
 * The engine camera: the numbers of a frame, in owned buffers rewritten in place.
 * No host-library structure crosses a signature downstream of `readCameraWorld`
 * (`world.ts`, the only translation from a host camera).
 */
export interface EngineCamera extends CameraFrame, RenderOriginFrame {
  /** World matrix of the camera, column-major. */
  world: Float64Array
  /** Engine projection, composed from the optics the host declared: reversed depth, infinite
   *  far plane (`depthConvention.ts`). This is NOT the host camera's matrix. */
  projection: Float64Array
  /** Eye position in the world: the translation of `world`. It is not named `position`,
   *  which everywhere else means the LOCAL pose the contract forbids reading. */
  eye: Float64Array
  /** The point the camera frames, as its offset from the eye in the world's frame (`Camera.viewTarget`
   *  turned by the camera's world matrix): all zeros frames none. */
  viewTarget: Float64Array
  /** Nearest distance drawn. */
  near: number
  /** Farthest distance an orthographic camera draws; a perspective one has no far plane. */
  far: number
  /** Vertical field in degrees and aspect ratio, as the host declares them. */
  fov: number
  /** Width over height. */
  aspect: number
  /** The projection's clip-w weight: a point at view depth d has w = perspective·d +
   *  (1 − perspective) — 1 under a perspective projection, 0 under an orthographic one. What
   *  a screen error divides by (`screenErrorBound.ts`). */
  perspective: number
  /** The camera as ONE homogeneous point: `(eye, 1)` under a perspective projection, `(back, 0)`
   *  — the unit direction toward the camera — under an orthographic one. The vector from a
   *  point P toward the camera is `viewPoint.xyz − P·viewPoint.w` for both: the view vector of
   *  the shading reads it, never the eye alone. */
  viewPoint: Float64Array
  /** The clip plane and the lists of hidden and shown objects the host's camera carries: the
   *  object it was last read as, replaced at each write, so its identity is its revision
   *  (`ViewSet`). */
  viewSet: ViewSet
}

/** The box an orthographic camera sees, in its own frame, before its zoom. */
export type OrthographicBox = {
  /** Left edge. */ left: number
  /** Right edge. */ right: number
  /** Top edge. */ top: number
  /** Bottom edge. */ bottom: number
  /** An orthographic box as high as declared and as wide as the picture's shape makes it. */
  fitAspect?: boolean
}
/** The optics a camera declares: what the projection is composed from. An `orthographic` box
 *  makes the projection orthographic; `fov` then still sizes what reads a field of view. */
export type CameraOptics = {
  /** Field of view, in degrees. */
  fov: number
  /** Width over height. */
  aspect: number
  /** Nearest distance drawn. */
  near: number
  /** Farthest distance an orthographic camera draws; a perspective one has no far plane. */
  far: number
  /** Magnification. */
  zoom: number
  /** The view box of an orthographic camera. */
  orthographic?: OrthographicBox | null
}
/** Optics of a camera nobody has set: the fallback of oracles called before the first frame. */
const DEFAULT_OPTICS: CameraOptics = { fov: 50, aspect: 1, near: 0.1, far: 2000, zoom: 1 }
/** A new engine camera at its default pose and optics. */
export function createEngineCamera(): EngineCamera {
  return {
    ...createCameraFrame(),
    ...createRenderOriginFrame(),
    world: new Float64Array(16),
    projection: new Float64Array(16),
    eye: new Float64Array(3),
    viewTarget: new Float64Array(3),
    near: 0,
    far: 0,
    fov: 0,
    aspect: 1,
    perspective: 1,
    viewPoint: new Float64Array(4),
    viewSet: NO_VIEW_SET,
  }
}

/**
 * Derives everything a frame reads from `into.world`, already set, and the declared optics:
 * the projection in the engine's depth convention, then the view, the view-projection and
 * the six frustum planes (`updateCameraFrame`), the render frame (`renderOrigin.ts`)
 * and the eye. A perspective camera reads its field and near plane as `perspectiveProjection`
 * does (at least a thousandth of a degree, a default near plane where none is above zero), and
 * holds them so. `far` is kept for what still depends on it (shadow range); it enters no depth
 * and no frustum plane.
 */
export function writeEngineCamera(into: EngineCamera, optics: CameraOptics): EngineCamera {
  const { aspect, far, zoom, orthographic: box } = optics
  const near = box ? optics.near : perspectiveNear(optics.near),
    fov = perspectiveField(optics.fov)
  into.near = near
  into.far = far
  into.fov = fov
  into.aspect = aspect
  opticsProjection(into.projection, fov, aspect, near, far, zoom, box)
  updateCameraFrame(into, into.projection, into.world)
  // The render frame is set here, in the same pass: what leaves in single precision will read
  // the view without translation, never an absolute view accompanied by relative worlds.
  updateRenderOriginFrame(into, into.view, into.projection)
  into.eye[0] = into.world[12]
  into.eye[1] = into.world[13]
  into.eye[2] = into.world[14]
  writeViewPoint(into, box ? 0 : 1)
  return into
}

/** `perspective` and `viewPoint` of a camera whose world and eye are set: the eye, or the
 *  camera's own +z — the way back toward it —, weighted by the projection. */
function writeViewPoint(into: EngineCamera, perspective: number) {
  const w = into.world,
    length = length3(w[8], w[9], w[10]) || 1,
    flat = (1 - perspective) / length
  into.perspective = perspective
  for (let axis = 0; axis < 3; axis++)
    into.viewPoint[axis] = into.eye[axis] * perspective + w[8 + axis] * flat
  into.viewPoint[3] = perspective
}

/** A new engine camera of the world matrix `world` (column-major) and the optics `optics`, everything a frame reads derived
 *  (`writeEngineCamera`). */
export function engineCameraAt(world: ArrayLike<number>, optics: CameraOptics): EngineCamera {
  const camera = createEngineCamera()
  camera.world.set(world)
  return writeEngineCamera(camera, optics)
}

let defaultEngine: EngineCamera | undefined
/** Engine camera at the origin with `DEFAULT_OPTICS`: the fallback of oracles the host calls
 *  before the first frame, where the engine has not yet copied any camera. */
export function defaultEngineCamera() {
  return (defaultEngine ??= engineCameraAt(IDENTITY_MATRIX4, DEFAULT_OPTICS))
}

/**
 * Copies an engine camera into another, which then keeps the view bit for bit. A view a caller
 * holds from frame to frame or renders aside thus describes the view actually drawn, even when
 * the source is the child of a rig. Nothing is recomputed: derived matrices are already set on
 * the source.
 */
export function holdCameraWorld(into: EngineCamera, from: EngineCamera): EngineCamera {
  into.world.set(from.world)
  into.projection.set(from.projection)
  into.view.set(from.view)
  into.viewProjection.set(from.viewProjection)
  into.planes.set(from.planes)
  holdRenderOriginFrame(into, from)
  into.eye.set(from.eye)
  into.viewTarget.set(from.viewTarget)
  into.near = from.near
  into.far = from.far
  into.fov = from.fov
  into.aspect = from.aspect
  into.perspective = from.perspective
  into.viewPoint.set(from.viewPoint)
  return into
}
