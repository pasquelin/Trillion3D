import { OUT_SELECTED_TRIANGLES, OUT_TRANSPARENT_TRIANGLES } from './layout.ts'
import { infoOfPacked } from '../selection/placements.ts'
import type { PackedDag } from './types.ts'

/**
 * One of the two residency columns returned to the oracle, one word per packed page: what the
 * buffer doubles read in the same cold buffer as the shader, instead of a rank copied on their
 * side. A packed page reads its share's bit, at its cluster record (`readiness.ts`); a page no
 * placement holds reads none.
 */
export function residentFlags(
  bits: Uint32Array,
  packed: Pick<PackedDag, 'pageCount' | 'pageIndex' | 'infoShift'>,
  base = 0,
) {
  const flags = new Uint32Array(packed.pageCount)
  for (let page = 0; page < flags.length; page++) {
    const n = infoOfPacked(packed.pageIndex, packed.infoShift, page)
    flags[page] = n >= 0 && residentBit(bits, base, n) ? 1 : 0
  }
  return flags
}

/**
 * The two triangle totals placed in the header, in the order THIS file fixes. `dagWanted`
 * writes them on the GPU (`shader/totalsWgsl.ts`); anything that stands in for the GPU
 * must write them the same way, or else adoption — which reads the GPU first — would
 * take an empty header for a frame without triangles.
 */
export function writeTriangleTotals(
  ints: Uint32Array,
  totals: {
    selectedTriangles?: number
    transparentTriangles?: number
  },
) {
  ints[OUT_SELECTED_TRIANGLES] = totals.selectedTriangles ?? 0
  ints[OUT_TRANSPARENT_TRIANGLES] = totals.transparentTriangles ?? 0
}

const residentBit = (bits: Uint32Array, base: number, page: number) =>
  (bits[base + (page >>> 5)] & (1 << (page & 31))) !== 0
