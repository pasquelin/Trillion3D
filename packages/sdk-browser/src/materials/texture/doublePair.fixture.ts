// A double as the shaders' double arithmetic holds it (`math/src/wgsl/double.ts`): its high word,
// then its low word.
import { f64WordsInto, fromF64Words } from '../../../../math/src/float/bits.ts'

export type Pair = number[]

const held = new Uint32Array(2)
/** The words of `x`: high word, low word. */
export const toPair = (x: number): Pair => (f64WordsInto(held, 0, x), [held[0], held[1]])
export const fromPair = ([high, low]: Pair) => fromF64Words(high, low)
/** What the CPU computes, as the GPU must answer it: a NaN as the one all-ones pattern. */
export const expected = (x: number): Pair => (x !== x ? [0xffffffff, 0xffffffff] : toPair(x))
/** A double of two random words drawn from `next`, the high word first. */
export const randomBits = (next: () => number) =>
  fromF64Words(Math.floor(next() * 2 ** 32), Math.floor(next() * 2 ** 32))
