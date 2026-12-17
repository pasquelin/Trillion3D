import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import type { TerrainSamples } from '../../samples.ts'

/**
 * A TERRAIN'S HEIGHTS BY BLOCKS: the least and the most of each block of `GROUND_BLOCK` ×
 * `GROUND_BLOCK` samples, kept by the samples and made again where a write reached them alone
 * (`TerrainSamples.revisions`, a component's samples), so the least and the most heights over a
 * rectangle of samples read its whole blocks once each and its edges sample by sample — the same
 * words a scan of every sample row by row answers, to the bit (`groundRangeOfSamples`). A zero's
 * sign is that of the first zero such a scan meets: a block says which zeros it holds, and a
 * rectangle that holds both is scanned whole.
 */

/** Samples a side of a block. */
const GROUND_BLOCK = 8

/** Bits of a block's zeros: a `+0` among its samples, a `-0`. */
const POSITIVE_ZERO = 1,
  NEGATIVE_ZERO = 2

interface Blocks {
  revision: number
  readonly seen: Uint32Array
  readonly side: number
  readonly low: Float32Array
  readonly high: Float32Array
  readonly zeros: Uint8Array
}
const held = new WeakMap<TerrainSamples, Blocks>()

/** What a scan answers, written in place — the least, the most (`range`) and the zeros met
 *  (`zeros[0]`) —: typed words, so a number written allocates nothing. */
const range = new Float64Array(2),
  zeros = new Uint8Array(1)

/** The scan begun again: nothing met. */
function restart() {
  range[0] = Infinity
  range[1] = -Infinity
  zeros[0] = 0
}

/** Sample `h` met by the scan, as `groundRangeOfSamples` meets it. */
function meet(h: number) {
  if (h < range[0]!) range[0] = h
  if (h > range[1]!) range[1] = h
  if (h === 0) zeros[0] = zeros[0]! | (1 / h < 0 ? NEGATIVE_ZERO : POSITIVE_ZERO)
}

/** The samples `[i0, i1] × [j0, j1]` met row by row. */
function meetRect(data: TerrainSamples, i0: number, i1: number, j0: number, j1: number) {
  const { heights } = data,
    width = data.grid.samplesX
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) meet(heights[j * width + i]!)
}

/** `data`'s blocks, those of the components written since the last call made again. */
function blocksOf(data: TerrainSamples) {
  const { grid } = data,
    count = grid.componentsX * grid.componentsZ
  let blocks = held.get(data)
  if (!blocks) {
    const side = ceilDiv(grid.samplesX, GROUND_BLOCK),
      rows = ceilDiv(grid.samplesZ, GROUND_BLOCK)
    blocks = {
      revision: -1,
      seen: new Uint32Array(count).fill(0xffffffff),
      side,
      low: new Float32Array(side * rows),
      high: new Float32Array(side * rows),
      zeros: new Uint8Array(side * rows),
    }
    held.set(data, blocks)
  }
  if (blocks.revision === data.revision) return blocks
  blocks.revision = data.revision
  for (let k = 0; k < count; k++) {
    if (blocks.seen[k] === data.revisions[k]) continue
    blocks.seen[k] = data.revisions[k]!
    const cx = k % grid.componentsX,
      cz = (k - cx) / grid.componentsX
    // The component's samples, its edges shared with its neighbours: the blocks they lie in.
    const x1 = Math.min((cx + 1) * grid.grain, grid.samplesX - 1),
      z1 = Math.min((cz + 1) * grid.grain, grid.samplesZ - 1)
    for (let bz = Math.floor((cz * grid.grain) / GROUND_BLOCK); bz <= z1 / GROUND_BLOCK; bz++)
      for (let bx = Math.floor((cx * grid.grain) / GROUND_BLOCK); bx <= x1 / GROUND_BLOCK; bx++)
        makeBlock(data, blocks, bx, bz)
  }
  return blocks
}

/** Block `(bx, bz)` of `blocks` made from `data`'s samples. */
function makeBlock(data: TerrainSamples, blocks: Blocks, bx: number, bz: number) {
  const { grid } = data
  restart()
  const i0 = bx * GROUND_BLOCK,
    j0 = bz * GROUND_BLOCK
  meetRect(
    data,
    i0,
    Math.min(i0 + GROUND_BLOCK, grid.samplesX) - 1,
    j0,
    Math.min(j0 + GROUND_BLOCK, grid.samplesZ) - 1,
  )
  const at = bz * blocks.side + bx
  blocks.low[at] = range[0]!
  blocks.high[at] = range[1]!
  blocks.zeros[at] = zeros[0]!
}

/**
 * Into `out[0]` and `out[1]`, the least and the most of `data`'s heights over the samples
 * `[i0, i1] × [j0, j1]` (inclusive, in the grid), as a scan of them row by row answers
 * (`groundRangeOfSamples`): `Infinity` and `-Infinity` over none but NaNs. Its whole blocks read
 * once each, its edges sample by sample. Allocates nothing once the terrain's blocks are made.
 */
export function groundRangeOfBlocks(
  data: TerrainSamples,
  i0: number,
  i1: number,
  j0: number,
  j1: number,
  out: Float64Array,
) {
  const blocks = blocksOf(data)
  restart()
  // The whole blocks: `[bx0, bx1) × [bz0, bz1)`.
  const bx0 = ceilDiv(i0, GROUND_BLOCK),
    bx1 = Math.floor((i1 + 1) / GROUND_BLOCK),
    bz0 = ceilDiv(j0, GROUND_BLOCK),
    bz1 = Math.floor((j1 + 1) / GROUND_BLOCK)
  if (bx0 >= bx1 || bz0 >= bz1) meetRect(data, i0, i1, j0, j1)
  else {
    const x0 = bx0 * GROUND_BLOCK,
      x1 = bx1 * GROUND_BLOCK,
      z0 = bz0 * GROUND_BLOCK,
      z1 = bz1 * GROUND_BLOCK
    // The rows above and below the blocks, then the columns beside them.
    if (j0 < z0) meetRect(data, i0, i1, j0, z0 - 1)
    if (z1 <= j1) meetRect(data, i0, i1, z1, j1)
    if (i0 < x0) meetRect(data, i0, x0 - 1, z0, z1 - 1)
    if (x1 <= i1) meetRect(data, x1, i1, z0, z1 - 1)
    for (let bz = bz0; bz < bz1; bz++)
      for (let bx = bx0; bx < bx1; bx++) {
        const at = bz * blocks.side + bx
        const low = blocks.low[at]!,
          high = blocks.high[at]!
        if (low < range[0]!) range[0] = low
        if (high > range[1]!) range[1] = high
        zeros[0] = zeros[0]! | blocks.zeros[at]!
      }
  }
  // A zero's sign is the first zero's of the scan: one sign alone met, else the scan itself.
  const low = range[0]!,
    high = range[1]!,
    met = zeros[0]!
  if (met === (POSITIVE_ZERO | NEGATIVE_ZERO) && (low === 0 || high === 0)) {
    groundRangeOfSamples(data, i0, i1, j0, j1, out)
    return
  }
  const zero = met === NEGATIVE_ZERO ? -0 : 0
  out[0] = low === 0 ? zero : low
  out[1] = high === 0 ? zero : high
}

/** Into `out[0]` and `out[1]`, the least and the most of `data`'s heights over the samples
 *  `[i0, i1] × [j0, j1]`, every one read row by row: the reference `groundRangeOfBlocks` answers.
 *  @internal */
export function groundRangeOfSamples(
  data: TerrainSamples,
  i0: number,
  i1: number,
  j0: number,
  j1: number,
  out: Float64Array,
) {
  const { grid, heights } = data
  let low = Infinity,
    high = -Infinity
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const h = heights[j * grid.samplesX + i]!
      if (h < low) low = h
      if (h > high) high = h
    }
  out[0] = low
  out[1] = high
}
