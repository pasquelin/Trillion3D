import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { placedSphere } from '../../../../math/src/geometry/sphere.ts'
import { framingFromBounds } from '../../camera/framing.ts'
import { readySessionOf } from '../../session/world/session.ts'
import type { Engine } from '../../session/engine/types.ts'
import { topRowFirst } from './index.ts'

/** A model's box in its own frame, as a loaded model holds it (`LoadedModel.bounds`). */
type Boxed = Object3D & {
  readonly bounds: {
    readonly min: { x: number; y: number; z: number }
    readonly max: { x: number; y: number; z: number }
  }
}

/** What `capture.model` may be told; every field is optional. */
export interface ModelCaptureOptions {
  /** The image's width and height in pixels: 256 a side by default, the height the width's. */
  width?: number
  height?: number
  /** The way the camera looks, in the world: by default the reference's thumbnail orbit, 11.25°
   *  from above and 22.5° from the side of the model's front (−z). Need not be unit. */
  direction?: { x: number; y: number; z: number }
}

/** The reference's thumbnail: a field of 30° and its sphere 1.15 times as wide, seen from its orbit
 *  (`FThumbnailPreviewScene`, `USceneThumbnailInfo`: pitch −11.25°, yaw −157.5°). */
const THUMBNAIL_FOV = 30,
  THUMBNAIL_MARGIN = 1.15,
  ORBIT_PITCH = 11.25 * DEG2RAD,
  ORBIT_SIDE = 22.5 * DEG2RAD
const ORBIT = [
  -Math.cos(ORBIT_PITCH) * Math.sin(ORBIT_SIDE),
  -Math.sin(ORBIT_PITCH),
  -Math.cos(ORBIT_PITCH) * Math.cos(ORBIT_SIDE),
]

/** Scratch: a model's sphere. */
const sphere = [0, 0, 0, 0]

/**
 * The camera a model's image is taken by: its sphere — its box placed in the world
 * (`placedSphere`) — 1.15 times as wide framed by the one framing of a sphere (`framingFromBounds`:
 * whole in the narrower side of a field of 30°, its near and far planes about it), looking along
 * `direction` at its centre, as the reference frames a thumbnail; showing the model alone
 * (`Camera.showOnly`). Refused by name (`INVALID_CAPTURE`): a model with no box, a direction of no
 * length.
 */
export function framingCamera(model: Boxed, aspect: number, direction = ORBIT) {
  const { min, max } = model.bounds
  const [x, y, z, radius] = placedSphere(sphere, model.matrixWorld.elements, [
    ...[min.x, min.y, min.z],
    ...[max.x, max.y, max.z],
  ])
  const length = length3(direction[0], direction[1], direction[2])
  if (!(radius! > 0) || !Number.isFinite(radius))
    throw new EngineError('INVALID_CAPTURE', 'the model has no box to frame', { radius })
  if (!(length > 0) || !Number.isFinite(length))
    throw new EngineError('INVALID_CAPTURE', 'a direction has a length', { direction })
  const framing = framingFromBounds(THUMBNAIL_MARGIN * radius!, aspect, THUMBNAIL_FOV),
    distance = length3(...framing.offset)
  const centre = [x!, y!, z!]
  const eye = centre.map((at, a) => at - (direction[a]! / length) * distance)
  const camera = new Camera('perspective', {
    fov: THUMBNAIL_FOV,
    aspect,
    near: framing.near,
    far: framing.far,
  })
  camera.set({
    position: eye as [number, number, number],
    target: centre as [number, number, number],
    fov: THUMBNAIL_FOV,
  })
  camera.showOnly = [model]
  camera.updateMatrixWorld(true)
  return camera
}

/**
 * An image of `model` alone, taken in the world that holds it without changing its view
 * (`capture.model`, the reference's thumbnail of a mesh): drawn offscreen by a camera of its own
 * (`framingCamera`), lit as the world lights it — its sun, its sky, its probes —, every other object
 * left out of the image and of its shadows; top row first. The world's view, its canvas and its
 * history are untouched. A model the world does not show (`visible`, a camera's `hidden` list
 * apart) draws nothing: a page keeps a model out of its own view by its camera's `hidden` list.
 */
export async function captureModel(world: object, model: Boxed, options: ModelCaptureOptions = {}) {
  const width = options.width ?? 256,
    height = options.height ?? width
  const session = await readySessionOf(world)
  const engine = (session as unknown as { engine?: Engine }).engine
  if (!engine) throw new EngineError('INVALID_CAPTURE', 'the world draws with no engine', {})
  const d = options.direction
  const camera = framingCamera(model, width / height, d && [d.x, d.y, d.z])
  await session.frameWaits()
  ;(world as { render?: () => void }).render?.()
  const bottomUp = await engine.captureColorView(camera, { width, height })
  return { width, height, data: topRowFirst(bottomUp, width, height) }
}
