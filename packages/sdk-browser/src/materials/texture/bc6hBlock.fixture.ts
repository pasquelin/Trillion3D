// The CPU twin of the GPU's BC6H encoder (`bc6hWgsl.ts`), line for line: what the tests read the
// blocks' layout against, through the engine's own BC6H decoder.
import { HALF_MAX } from '../../../../math/src/constants.ts'
import { toHalf } from '../../../../math/src/float/half.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'

type Rgb = readonly [number, number, number]

const clampTo = (x: number, low: number, high: number) => Math.min(Math.max(x, low), high)
const halfBits = (x: number) => toHalf(clampTo(x, 0, HALF_MAX))
const quantised = (c: Rgb) => c.map((x) => Math.floor((halfBits(x) * 1024) / 31744)) as number[]
const dot = (a: Rgb, b: Rgb) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

function indexOf(c: Rgb, axis: Rgb, p0: number, p1: number) {
  if (p1 === p0) return 0
  const along = clampTo((halfBits(dot(c, axis)) - p0) / (p1 - p0), 0, 1)
  return Math.floor(clampTo(along * 14.93333 + 0.03333 + 0.5, 0, 15))
}

/** The mode 11 block of sixteen texels, row by row, as four words. */
export function bc6hBlockOf(texels: readonly Rgb[]): [number, number, number, number] {
  const held = texels.map((c) => c.map((x) => clampTo(x, 0, HALF_MAX)) as unknown as Rgb)
  const least = [0, 1, 2].map((k) => minOf(held.map((c) => c[k]))) as unknown as Rgb
  const most = [0, 1, 2].map((k) => maxOf(held.map((c) => c[k]))) as unknown as Rgb
  const span = [0, 1, 2].map((k) => most[k] - least[k])
  const sum = span[0] + span[1] + span[2]
  const axis = span.map((x) => (sum > 0 ? x / sum : 0)) as unknown as Rgb
  let e0 = quantised(least),
    e1 = quantised(most),
    p0 = halfBits(dot(least, axis)),
    p1 = halfBits(dot(most, axis))
  if (indexOf(held[0], axis, p0, p1) > 7) {
    ;[e0, e1] = [e1, e0]
    ;[p0, p1] = [p1, p0]
  }
  const index = (t: number) => indexOf(held[t], axis, p0, p1)
  const block = [
    3 | (e0[0] << 5) | (e0[1] << 15) | (e0[2] << 25),
    (e0[2] >>> 7) | (e1[0] << 3) | (e1[1] << 13) | (e1[2] << 23),
    (e1[2] >>> 9) | (index(0) << 1),
    0,
  ]
  for (let t = 1; t < 8; t++) block[2] |= index(t) << (t * 4)
  for (let t = 8; t < 16; t++) block[3] |= index(t) << ((t - 8) * 4)
  return block.map((word) => word >>> 0) as [number, number, number, number]
}
