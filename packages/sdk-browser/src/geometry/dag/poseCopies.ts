import type { RecordTexture } from '../../gpu/core/recordTexture.ts'
import { WORLD_TABLE } from './worlds/worldTable.ts'

/**
 * THE COPIES OF POSES from the worlds' table (`worlds/worldTable.ts`) into a table of its layout,
 * on the GPU: the poses the last drawn frame drew (`previousPoses.ts`) and those the instances that
 * took another slot follow (`poseFollows.ts`) are taken by these alone.
 */

/** The fields of a placement's record that make its pose: its matrix and its exact translation. Its
 *  instance is no pose: the previous poses' copy of it is never written, nor read. */
export const POSE_FIELDS = ['Matrix', 'Origin'] as const

/** The poses of placements `[from, from + n)` copied, in `encoder`, from the worlds' table to those
 *  of placements `[at, at + n)` in `table` — the same placements by default —: the two tables lay a
 *  record alike, so a piece lies at one place in both. */
export function copyPoses(
  encoder: GPUCommandEncoder,
  worlds: RecordTexture,
  table: RecordTexture,
  from: number,
  n: number,
  at = from,
) {
  for (const field of POSE_FIELDS) {
    const texels = WORLD_TABLE.fields[field]
    worlds.copyTexels(encoder, table, field, from * texels, at * texels, n * texels)
  }
}

/** A command buffer of the copies `fill` encodes, submitted at once: behind every write the queue
 *  holds, ahead of every one asked after it. */
export function submitCopies(device: GPUDevice, fill: (encoder: GPUCommandEncoder) => void) {
  const encoder = device.createCommandEncoder({ label: 'Trillion3D DAG previous poses' })
  fill(encoder)
  device.queue.submit([encoder.finish()])
}
