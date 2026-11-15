// The block reading of a ghost proof (#1598, `tolerance.ts`, b): round each pixel a reading reads,
// the block of `side` × `side` display pixels centred on it — cut by the image's border —, the
// signed mean of each channel of the moved world's image less the one it is read against, over the
// pixels of the block the reading reads. What a pixel holds alone averages out over a block; what
// its neighbours share does not: a veil. A block is read where half its pixels are, at least: a
// mean of a few pixels is theirs alone. Each block sums the pixels of the columns it spans, each
// column the pixels of the block's rows, both slid one step at a time.
import type { Tolerance } from './tolerance.ts'

/** What a block reading found: the blocks it read, those a channel's mean of which passes the levels
 *  (`over`), and the largest mean of a channel among those read, levels (`most`). */
export type Blocks = { read: number; over: number; most: number }

/** A block reading's two images. */
type Pair = { live: Uint8Array; against: Uint8Array }

/** The words a column of sums takes: red, green, blue and the count of the pixels read. */
const WORDS = 4

/** Row `y` of the pixels `read` holds, of `pair`, `width` pixels to a row, added `sign` times into
 *  `columns`, its sums a column; a row outside the image adds nothing. */
function addRow(
  columns: Int32Array,
  { live, against }: Pair,
  read: Uint8Array,
  width: number,
  y: number,
  sign: number,
) {
  if (y < 0 || y >= read.length / width) return
  for (let x = 0, p = y * width; x < width; x++, p++) {
    if (!read[p]) continue
    for (let c = 0; c < 3; c++)
      columns[WORDS * x + c]! += sign * (live[4 * p + c]! - against[4 * p + c]!)
    columns[WORDS * x + 3]! += sign
  }
}

/** Column `x` of `columns` added `sign` times into `sums`; a column outside the image adds
 *  nothing. */
function addColumn(sums: Int32Array, columns: Int32Array, x: number, sign: number) {
  if (x < 0 || x >= columns.length / WORDS) return
  for (let k = 0; k < WORDS; k++) sums[k]! += sign * columns[WORDS * x + k]!
}

/** The largest mean of a channel of the block summed in `sums`, levels. */
const largestMean = (sums: Int32Array) =>
  Math.max(Math.abs(sums[0]!), Math.abs(sums[1]!), Math.abs(sums[2]!)) / sums[3]!

/** The blocks of row `y`, `columns` summing its block's rows: each pixel read whose block holds
 *  enough of them (`least`) counts in `found`, and past `levels` is told `over`. */
function readRow(
  columns: Int32Array,
  read: Uint8Array,
  y: number,
  { levels, side }: Tolerance['block'],
  found: Blocks,
  over?: (p: number) => void,
) {
  const width = columns.length / WORDS,
    half = (side - 1) / 2,
    least = (side * side) / 2
  const sums = new Int32Array(WORDS)
  for (let x = -half; x < half; x++) addColumn(sums, columns, x, 1)
  for (let x = 0, p = y * width; x < width; x++, p++) {
    addColumn(sums, columns, x + half, 1)
    if (read[p] && sums[3]! >= least) {
      const mean = largestMean(sums)
      found.read++
      found.most = Math.max(found.most, mean)
      if (mean > levels) {
        found.over++
        over?.(p)
      }
    }
    addColumn(sums, columns, x - half, -1)
  }
}

/** The blocks round each pixel `read` holds of `live` less `against`, `width` pixels to a row, read
 *  as `block` says — none where its side is 0 —, each block past its levels told `over` by its
 *  pixel. */
export function blocksOf(
  live: Uint8Array,
  against: Uint8Array,
  read: Uint8Array,
  width: number,
  block: Tolerance['block'],
  over?: (p: number) => void,
): Blocks {
  const found = { read: 0, over: 0, most: 0 }
  if (block.side === 0) return found
  const pair = { live, against },
    height = read.length / width,
    half = (block.side - 1) / 2
  const columns = new Int32Array(WORDS * width)
  for (let y = -half; y < half; y++) addRow(columns, pair, read, width, y, 1)
  for (let y = 0; y < height; y++) {
    addRow(columns, pair, read, width, y + half, 1)
    readRow(columns, read, y, block, found, over)
    addRow(columns, pair, read, width, y - half, -1)
  }
  return found
}
