import { halton } from '../../../../math/src/sequence/halton.ts'
import type { SampleOffset } from './referenceStand.ts'

/**
 * The offsets of the `factor²` samples of a pixel, `factor` a power of two: the Hammersley set, a
 * (0, m, 2)-net in base 2 — sample `i` of `N` at `x = (i + ½) / N` and `y` the radical inverse of `i`
 * in base 2 plus `½ / N`, both centred on the pixel. Every interval of the net of area `1 / N` holds
 * exactly one sample: each of the `N` columns and rows of width `1 / N`, and each cell, sub-row and
 * sub-column of the `factor × factor` grid. So an edge parallel to a pixel side crossing the pixel is
 * met by the share of samples it covers within `1 / N` (`½ / N` at most).
 */
export function sampleOffsets(factor: number): SampleOffset[] {
  const samples = factor * factor
  return Array.from({ length: samples }, (_, i) => ({
    x: (i + 0.5) / samples - 0.5,
    y: halton(i, 2) + 0.5 / samples - 0.5,
  }))
}
