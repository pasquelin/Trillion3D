import { PALETTE_FLOATS } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { POSE_AT } from './sceneTracePoseLayout.ts'

/** The palettes of the poses (`sceneTracePoses.ts`) an animation bank's pass poses into the float pool: where each lies there, its place in
 *  the table and its words, three words a copy. The poses' words, the table's word their index begins at and its length. */
interface PaletteCopies {
  readonly poses: Uint32Array
  readonly at: number
  readonly placements: number
  readonly copies: Uint32Array
  copied: number
}

/** Notes the copy of the palette of the pose at `used`, which the GPU poses into the float pool from `from`: over its zeros (`copyPalettes`). */
export function notePalette(held: PaletteCopies, used: number, from: number) {
  const { poses, copies } = held,
    k = 3 * held.copied++
  copies[k] = from
  copies[k + 1] = held.at + 2 * held.placements + used + POSE_AT.palette
  // The palette alone: the weights after it are the CPU's.
  copies[k + 2] = poses[used + POSE_AT.joints] * PALETTE_FLOATS
}

/** Copies on `encoder` the palettes the GPU posed into the float pool `pool` into their poses in `table`, as many as `held` noted last. */
export function copyPalettes(
  { copies, copied }: PaletteCopies,
  table: GPUBuffer,
  encoder: GPUCommandEncoder,
  pool: GPUBuffer,
) {
  for (let k = 0; k < copied; k++)
    encoder.copyBufferToBuffer(
      pool,
      copies[3 * k] * 4,
      table,
      copies[3 * k + 1] * 4,
      copies[3 * k + 2] * 4,
    )
}
