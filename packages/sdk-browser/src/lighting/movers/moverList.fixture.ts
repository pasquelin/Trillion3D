// The movers' list as its readers bind it (`moverListWgsl.ts` `MoverList`), built in JavaScript: a box each, now and at the last drawn image.
import { f32Bits } from '../../../../math/src/float/bits.ts'

/** A world box: its low and high corners. */
type Box = { low: readonly number[]; high: readonly number[] }

/** The word a coordinate is kept as in the list: its float's order as a word's (`moverOrder`). */
const moverOrderOf = (x: number) => {
  const bits = f32Bits(x)
  return (bits & 0x80000000 ? 0xffffffff ^ bits : bits | 0x80000000) >>> 0
}

/** The list's uniform over `boxes`, box `c` the cluster `c`, its box before `before[c]` (its box now where none is given): its bit held, the
 *  low corners' words complemented, the high corners' kept, four `vec4u` a cluster. */
export function moverListOf(boxes: readonly Box[], before: readonly (Box | undefined)[] = []) {
  const words: number[][] = Array.from({ length: 128 }, () => [0, 0, 0, 0])
  let held = 0
  boxes.forEach((now, c) => {
    const then = before[c] ?? now
    held |= 1 << c
    words[4 * c] = [c + 1, ...now.low.map((x) => (0xffffffff ^ moverOrderOf(x)) >>> 0)]
    words[4 * c + 1] = [0, ...now.high.map(moverOrderOf)]
    words[4 * c + 2] = [0, ...then.low.map((x) => (0xffffffff ^ moverOrderOf(x)) >>> 0)]
    words[4 * c + 3] = [0, ...then.high.map(moverOrderOf)]
  })
  return { held: [held, 0, 0, 0], clusters: words }
}
