import { writeDividedVector3From } from '../../../math/src/vector/vector.ts'

/** The unit vector a camera looks along — the third column of its world matrix, negated, made
 *  unit — written into `out`, which it returns. The column is read where it is divided, its three
 *  numbers never handed (docs/engine/rules-across-files.md, "No garbage in a frame"). */
export function cameraForward<T extends { [i: number]: number }>(
  out: T,
  world: ArrayLike<number>,
): T {
  writeDividedVector3From(out, 0, world, 8, true)
  return out
}
