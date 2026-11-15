// A reference's depth and the camera it was drawn from (#1598), what a disocclusion mask is built
// from (`../ghost/disocclusion.ts`): the engine's opaque depth as the reference's last sample drew
// it (`../capture/depth.ts`), turned into metres ahead of the camera, written beside the
// reference's image, and read back with the camera's view and its projection — the engine's own,
// jitter of that last sample included.
import { readFileSync, writeFileSync } from 'node:fs'
import { invertMatrix4 } from '../../../packages/math/src/matrix/matrix4Inverse.ts'
import {
  drawnZoom,
  perspectiveNear,
  perspectiveProjection,
} from '../../../packages/math/src/projection/camera.ts'
import { jitterViewProjection } from '../../../packages/sdk-browser/src/post/taa/jitter.ts'
import { sampleOffsets } from '../../../packages/sdk-browser/src/frame/reference/referenceSamples.ts'
import type { DepthView } from '../ghost/disocclusion.ts'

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

/** The engine's reversed infinite depth (`near / distance`, 0 at the sky) as metres ahead of the
 *  camera, `Infinity` where no surface was drawn. */
export function depthMetres(reversed: Float32Array, near: number) {
  const metres = new Float32Array(reversed.length)
  for (let i = 0; i < reversed.length; i++)
    metres[i] = reversed[i] > 0 ? near / reversed[i] : Infinity
  return metres
}

/** Writes `metres` as the depth of the reference at `stem`, beside its image (`<stem>.depth.f32`:
 *  32-bit floats, rows top first); returns the file. */
export function writeDepth(stem: string, metres: Float32Array) {
  const file = `${stem}.depth.f32`
  writeFileSync(file, new Uint8Array(metres.buffer, metres.byteOffset, metres.byteLength))
  return file
}

/** The depth of a reference of `width × height` drawn by `camera`, read from `file`: what a mask is
 *  built from. Refused by name where the file holds another number of pixels. */
export function readDepthView(
  file: string,
  camera: CameraRecord,
  width: number,
  height: number,
): DepthView {
  const bytes = readFileSync(file)
  if (bytes.byteLength !== width * height * 4)
    throw new Error(
      `BENCH_GHOST_DEPTH: ${file} holds ${bytes.byteLength / 4} depths, not ${width}×${height}`,
    )
  const depth = new Float32Array(width * height)
  new Uint8Array(depth.buffer).set(bytes)
  return { width, height, depth, ...cameraMatrices(camera, width, height) }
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
