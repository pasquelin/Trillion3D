// A reference's depth and the camera it was drawn from (#1598), what a disocclusion mask is built
// from (`../ghost/disocclusion.ts`): the engine's opaque depth as the reference's last sample drew
// it (`../capture/depth.ts`), turned into metres ahead of the camera, written beside the
// reference's image, and read back with the camera's view and its projection — the engine's own,
// jitter of that last sample included (`../capture/cameraRecord.ts`).
import { readFileSync, writeFileSync } from 'node:fs'
import { cameraMatrices, type CameraRecord } from '../capture/cameraRecord.ts'
import type { DepthView } from '../ghost/disocclusion.ts'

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
