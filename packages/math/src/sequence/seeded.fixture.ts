/**
 * The test inputs' seeded generators of the recurrence `x · 1103515245 + 12345`, kept as the tests
 * and fixtures drew them, so their streams stay the same numbers: on `Math.imul` (wrapped), in
 * doubles (the product rounds above 2⁵³) or masked to 31 bits. Test inputs only; the engine's
 * generators are `random.ts`.
 */
import { WORD_RANGE } from '../constants.ts'
import { lcgRandom } from './random.ts'
import { lerp } from '../scalar/reals.ts'

/** One step of the recurrence `x · 1103515245 + 12345` on `Math.imul`, wrapping: the state moved, as
 *  an unsigned word. */
const lcgImulStep = (state: number) => (Math.imul(state, 1103515245) + 12345) >>> 0

/** The same recurrence in doubles: the product passes 2⁵³ and rounds, so its low word is not the
 *  wrapped one of `lcgImulStep`; the streams the fixtures drew this way are kept bit for bit. */
const lcgFloatStep = (state: number) => (state * 1103515245 + 12345) >>> 0

/** The doubles recurrence masked to 31 bits instead of wrapped to 32. */
const lcgMaskedStep = (state: number) => (state * 1103515245 + 12345) & 0x7fffffff

/** The words of `step` from `seed`: each draw is the stepped state. */
const run = (step: (state: number) => number, seed: number) => {
  let state = seed
  return () => (state = step(state))
}

/** A word source over `[0, 1)`. */
const unit = (word: () => number) => () => word() / WORD_RANGE

/** The `x · 1103515245 + 12345` words from `seed`, on `Math.imul`: each draw is the stepped word. */
export const lcgImulWord = (seed: number) => run(lcgImulStep, seed >>> 0)

/** The lcgImulWord sequence over `[0, 1)`. */
export const lcgImulRandom = (seed: number) => unit(lcgImulWord(seed))

/** The `x · 1103515245 + 12345` words from `seed`, the product in doubles (it rounds above 2⁵³). */
export const lcgFloatWord = (seed: number) => run(lcgFloatStep, seed)

/** The lcgFloatWord sequence over `[0, 1)`. */
export const lcgFloatRandom = (seed: number) => unit(lcgFloatWord(seed))

/** The doubles recurrence masked to 31 bits, over `[0, 1]`: the masked word over `0x7fffffff`. */
export function lcgMaskedRandom(seed: number) {
  const word = run(lcgMaskedStep, seed)
  return () => word() / 0x7fffffff
}

/** The words of `lcgRandom` from `seed` (`x · 1664525 + 1013904223`, wrapping): each draw the stepped
 *  state, read back whole from its fraction. */
export function lcgWord(seed: number) {
  const random = lcgRandom(seed)
  return () => random() * WORD_RANGE
}

/** `list` shuffled in place by `random` (Fisher–Yates, from the end: each place `i` swapped with a
 *  draw of `0 … i`), and given back. */
export function shuffleInPlace<T>(list: T[], random: () => number) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const kept = list[i]!
    list[i] = list[j]!
    list[j] = kept
  }
  return list
}

/**
 * The two distributions the correctness campaigns draw from a generator: `between(a, b)` uniform on
 * the interval, `log(a, b)` uniform on a log scale — the one that covers the decades of a distance,
 * a radius or an error equally.
 */
export function draws(draw: () => number): {
  between: (a: number, b: number) => number
  log: (a: number, b: number) => number
} {
  return {
    between: (a: number, b: number) => lerp(a, b, draw()),
    log: (a: number, b: number) => a * (b / a) ** draw(),
  }
}
