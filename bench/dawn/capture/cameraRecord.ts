// The camera a picture was drawn from (#1598), as a record keeps it, and its view and projection
// as the engine composes them — the jitter of the picture's last sample included: what a
// reference's depth is read back with (`../truth/depthView.ts`) and a view log projects by
// (`viewLog.ts`). Light enough for the page harness the site reads: it reaches the engine's
// packages alone.
import { invertMatrix4 } from '../../../packages/math/src/matrix/matrix4Inverse.ts'
import {
  drawnZoom,
  perspectiveNear,
  perspectiveProjection,
} from '../../../packages/math/src/projection/camera.ts'
import { jitterViewProjection } from '../../../packages/sdk-browser/src/post/taa/jitter.ts'
import { sampleOffsets } from '../../../packages/sdk-browser/src/frame/reference/referenceSamples.ts'

/** The camera a reference was drawn from: its world matrix (column-major), its vertical field in
 *  degrees, its near plane and zoom as the engine draws them, the picture's aspect, and the jitter
 *  of the sample the depth is the last of, pixels (x right, y up). */
export interface CameraRecord {
  matrixWorld: number[]
  fov: number
  near: number
  zoom: number
  aspect: number
  jitter: [number, number]
}

/** A world's camera as a record reads it. */
type WorldCamera = {
  projection?: string
  matrixWorld: { elements: ArrayLike<number> }
  fov: number
  near: number
  zoom: number
  overscan: number
}

/**
 * The record of `camera`, drawn at `aspect`, its reference the mean of `factor²` samples: the depth
 * is the last sample's, drawn at its offset (`sampleOffsets`). Refused by name for an orthographic
 * camera: the pages a ghost measure plays look through a perspective.
 */
export function cameraRecord(camera: WorldCamera, aspect: number, factor: number): CameraRecord {
  if (camera.projection === 'orthographic')
    throw new Error('BENCH_GHOST_DEPTH: an orthographic camera: a mask reads a perspective')
  const last = sampleOffsets(factor).at(-1)!
  return {
    matrixWorld: Array.from(camera.matrixWorld.elements),
    fov: camera.fov,
    near: perspectiveNear(camera.near),
    zoom: drawnZoom(camera),
    aspect,
    jitter: [last.x, last.y],
  }
}

/** The view (world to view) and the projection (view to clip, the last sample's jitter in it) of
 *  `camera` drawing `width × height` pixels, as the engine composes them. */
export function cameraMatrices(camera: CameraRecord, width: number, height: number) {
  const view = invertMatrix4(new Float64Array(16), camera.matrixWorld)
  const plain = perspectiveProjection(
    new Float64Array(16),
    camera.fov,
    camera.aspect,
    camera.near,
    camera.zoom,
  )
  const [jx, jy] = camera.jitter
  const projection = jitterViewProjection(new Float64Array(16), plain, jx, jy, width, height)
  return { view, projection }
}
