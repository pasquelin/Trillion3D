import { fromHalf, toHalf } from '../../../../math/src/float/half.ts'
import { clamp, mix } from '../../../../math/src/scalar/reals.ts'

/**
 * A profile's texels (half floats, `from` along a side) laid on a square of `to` texels a side, as the atlas takes a
 * profile of another size in: each texel of the result is the source read at its centre, bilinear between the four
 * source texels about it and held to the edge.
 */
export function resampleProfile(texels: Uint16Array<ArrayBuffer>, from: number, to: number) {
  const source = Float32Array.from(texels, fromHalf)
  const out = new Uint16Array(to * to)
  const scale = from / to
  // The source texels about each result column — the rows alike, the square's two sides being one —: the first and the second,
  // held to the edge, and the weight of the second.
  const first = new Int32Array(to),
    second = new Int32Array(to),
    weight = new Float64Array(to)
  for (let at = 0; at < to; at++) {
    const position = (at + 0.5) * scale - 0.5
    const floor = Math.floor(position)
    first[at] = clamp(floor, 0, from - 1)
    second[at] = clamp(floor + 1, 0, from - 1)
    weight[at] = position - floor
  }
  for (let y = 0; y < to; y++) {
    const row0 = first[y]! * from,
      row1 = second[y]! * from,
      ty = weight[y]!
    for (let x = 0; x < to; x++) {
      const x0 = first[x]!,
        x1 = second[x]!,
        tx = weight[x]!
      const top = mix(source[row0 + x0]!, source[row0 + x1]!, tx)
      const bottom = mix(source[row1 + x0]!, source[row1 + x1]!, tx)
      out[y * to + x] = toHalf(mix(top, bottom, ty))
    }
  }
  return out
}
