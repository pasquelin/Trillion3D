import { createPlacementInfo, type PlacementInfoSource } from './placementInfo.ts'
import type { PlacementOf } from '../../placement/rows/rows.ts'
import type { objectOffsetRow } from '../rows/page/offsetRow.ts'
import {
  PLACEMENT_INFO,
  PLACEMENT_INFO_BYTES,
  PLACEMENT_INFO_WORDS,
} from '../dag/info/placementInfoLayout.ts'

/** The `word` of the records the placements write for `rows`, by rank — the `offset`-th past it —:
 *  each placement reading the row `copies` names for its rank, none by default, its bounds centred
 *  at `centres[rank]` (the origin by default), on coplanar layer `layers[rank]` (0 by default), drawn
 *  by a world's switch where `switched[rank]` says so (none by default). */
export function placementWords(
  rows: (ReturnType<typeof objectOffsetRow> | undefined)[],
  word: keyof typeof PLACEMENT_INFO.at,
  copies: readonly (PlacementOf | undefined)[] = [],
  centres: readonly (readonly number[] | undefined)[] = [],
  offset = 0,
  layers: readonly number[] = [],
  switched: readonly boolean[] = [],
) {
  const info = createPlacementInfo()
  const source: PlacementInfoSource = {
    deformWord: () => 0,
    offsets: (rank) => rows[rank],
    hlod: () => 0,
    switched: (rank) => switched[rank] === true,
    infoShift: () => 0,
    pageBase: () => 0,
    outputs: () => undefined,
    pageCount: () => 0,
    row: (rank) => copies[rank],
    centre: (rank, into) => into.set(centres[rank] ?? [0, 0, 0]),
    drawsCopy: () => {},
    cullMoved: () => {},
    layer: (rank) => layers[rank] ?? 0,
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
            data[k * PLACEMENT_INFO_WORDS + PLACEMENT_INFO.at[word] + offset]
      },
    },
  } as unknown as GPUDevice
  info.flush(device, buffer, { size: 0 } as GPUBuffer, true)
  return written
}
