import { fromUnorm8, linearToSrgb8, srgbToLinear } from '../../../../math/src/color/color.ts'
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

/** sRGB byte to linear light, once for the 256 values. */
const LINEAR = Float32Array.from({ length: 256 }, (_, byte) => srgbToLinear(fromUnorm8(byte)))

/**
 * The mean of RGBA images in linear light: colour summed as light and re-encoded to sRGB, alpha
 * as is. Rows keep their order. The one box filter of the reference.
 */
export function createLinearMean(pixels: number) {
  const sum = new Float32Array(pixels * 4)
  let count = 0
  return {
    /** Adds one image of `pixels` pixels. */
    add(rgba: Uint8Array) {
      for (let i = 0; i < sum.length; i += 4) {
        sum[i] += LINEAR[rgba[i]]
        sum[i + 1] += LINEAR[rgba[i + 1]]
        sum[i + 2] += LINEAR[rgba[i + 2]]
        sum[i + 3] += rgba[i + 3]
      }
      count++
    },
    /** The mean of the images added, as sRGB bytes. */
    result() {
      const out = new Uint8Array(sum.length)
      for (let i = 0; i < sum.length; i += 4) {
        out[i] = linearToSrgb8(sum[i] / count)
        out[i + 1] = linearToSrgb8(sum[i + 1] / count)
        out[i + 2] = linearToSrgb8(sum[i + 2] / count)
        out[i + 3] = Math.round(sum[i + 3] / count)
      }
      return out
    },
  }
}
