import type { PlacementRows } from '../../../placement/rows/rows.ts'
import type { RowRunsSend } from './poseState.ts'

/** A `send` telling `told` each run alone. */
export const eachRun =
  (told: (rows: PlacementRows, from: number, to: number) => void): RowRunsSend =>
  (rows, pairs, runs) => {
    for (let r = 0; r < runs; r++) told(rows, pairs[r * 2], pairs[r * 2 + 1])
  }
