import { createPlacementInfo, type PlacementInfoSource } from './placementInfo.ts'
import type { PlacementOf } from '../../placement/rows/rows.ts'
import type { objectOffsetRow } from '../rows/page/offsetRow.ts'
import {
  PLACEMENT_INFO,
  PLACEMENT_INFO_BYTES,
  PLACEMENT_INFO_WORDS,
} from '../dag/info/placementInfoLayout.ts'

/** The `word` of the records the placements write for `rows`, by rank: each placement reading
 *  the row `copies` names for its rank, none by default, at the instances' distance scale `scale`. */
export function placementWords(
  rows: (ReturnType<typeof objectOffsetRow> | undefined)[],
  word: keyof typeof PLACEMENT_INFO.at,
  copies: readonly (PlacementOf | undefined)[] = [],
  scale = 1,
) {
  const info = createPlacementInfo()
  const source: PlacementInfoSource = {
    deformWord: () => 0,
    offsets: (rank) => rows[rank],
    hlod: () => 0,
    infoShift: () => 0,
    pageBase: () => 0,
    outputs: () => undefined,
    pageCount: () => 0,
    row: (rank) => copies[rank],
    instanceDistanceScale: () => scale,
  }
  info.bind(source)
  info.markAll(rows.length)
  const written: number[] = []
  const buffer = { size: rows.length * PLACEMENT_INFO_BYTES } as GPUBuffer
  const device = {
    queue: {
      writeBuffer: (_: GPUBuffer, at: number, data: Uint32Array) => {
        for (let k = 0; k * PLACEMENT_INFO_WORDS < data.length; k++)
          written[at / PLACEMENT_INFO_BYTES + k] =
            data[k * PLACEMENT_INFO_WORDS + PLACEMENT_INFO.at[word]]
      },
    },
  } as unknown as GPUDevice
  info.flush(device, buffer, { size: 0 } as GPUBuffer, true)
  return written
}
