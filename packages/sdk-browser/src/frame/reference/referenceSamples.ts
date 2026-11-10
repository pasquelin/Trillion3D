import { fromUnorm8, linearToSrgb8, srgbToLinear } from '../../../../math/src/color/color.ts'
import type { ViewTile } from '../../camera/engineCamera.ts'

/** Where one sample of a pixel is taken, in pixels from its centre, x right and y up. */
export interface SampleOffset {
  x: number
  y: number
}

/**
 * The offsets of the `factor²` samples of a pixel: a `factor × factor` grid over the pixel, each
 * sample at its cell's centre, row by row from the bottom left. Every cell holds one sample, so an
 * edge crossing the pixel is met by the share of cells it covers, within `1 / factor²`.
 */
export function sampleOffsets(factor: number): SampleOffset[] {
  const offsets: SampleOffset[] = []
  for (let j = 0; j < factor; j++)
    for (let i = 0; i < factor; i++)
      offsets.push({ x: (i + 0.5) / factor - 0.5, y: (j + 0.5) / factor - 0.5 })
  return offsets
}

/**
 * The projection window that draws a `width × height` image shifted by `offset`: scale 1 and an NDC
 * shift of the offset, so every pixel shows what lies `offset` pixels from its centre
 * (`../../camera/engineCamera.ts`, the clip window `x' = x − offsetX·w`). Null for the centre, the
 * view drawn whole.
 */
export function sampleTile(offset: SampleOffset, width: number, height: number): ViewTile | null {
  if (offset.x === 0 && offset.y === 0) return null
  return {
    scaleX: 1,
    scaleY: 1,
    offsetX: (2 * offset.x) / width,
    offsetY: (2 * offset.y) / height,
  }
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
