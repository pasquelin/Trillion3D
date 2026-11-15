// The movers' clusters as the screen probes' kernels bind them (`moversWgsl.ts` `SpMovers`), built in JavaScript for the tests of the mover's
// level: a box each, the eye at the world's origin and the probes' frame the world's.
import { f32Bits } from '../../../../math/src/float/bits.ts'

/** A world box. */
export interface Box {
  low: number[]
  high: number[]
}

/** The blue column of the colour-bounce room, its sizes binary-exact: 0.75 wide, 1.5 tall, 0.625 deep, its low z face 1.75 m behind the eye's plane. */
export const COLUMN: Box = { low: [-0.375, 0, -1.75], high: [0.375, 1.5, -1.125] }

/** The greatest finite float's bits: the record's nearest mover where no box is near (`SP_LEVEL_FAR`). */
export const FAR = 0x7f7fffff

/** The float of 32 bits. */
export const f32Of = (word: number) => new Float32Array(new Uint32Array([word]).buffer)[0]!

/** The word a coordinate is kept as in the list: its float's order as a word's (`moverOrder`). */
const order = (x: number) => {
  const bits = f32Bits(x)
  return (bits & 0x80000000 ? 0xffffffff ^ bits : bits | 0x80000000) >>> 0
}

/** The list's uniform over `boxes`, box `c` the cluster `c`: its bit held, its low corner's words complemented, its high corner's kept. */
export function clusters(boxes: readonly Box[]) {
  const words: number[][] = Array.from({ length: 64 }, () => [0, 0, 0, 0])
  let held = 0
  boxes.forEach(({ low, high }, c) => {
    held |= 1 << c
    words[2 * c] = [c + 1, ...low.map((x) => (0xffffffff ^ order(x)) >>> 0)]
    words[2 * c + 1] = [0, ...high.map(order)]
  })
  return { held: [held, 0, 0, 0], clusters: words }
}

/** The parameters' words of an eye at the world's origin (`sp.eyeXY`, `sp.eyeZ`). */
export const moverBits = { eyeXY: [0, 0, 0, 0], eyeZ: [0, 0, 0, 0] }

/** A hit word at `distance`, a still one (`spHitWord`). */
export const hitWord = (distance: number) => (f32Bits(distance) & 0x7ffffffe) >>> 0
