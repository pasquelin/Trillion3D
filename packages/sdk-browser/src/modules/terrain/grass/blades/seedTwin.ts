// The seeding twins' arithmetic the blade's own twin reads too (`blade.ts`): the hash, WGSL's
// `smoothstep` and a word's unit fraction, kept apart so the seeding and the blade never import
// each other.
import { saturate, smoothstep as smooth } from '../../../../../../math/src/scalar/reals.ts'

/** `rand4dPcg32`'s twin: four 32-bit words of a 4D integer point. */
export function rand4dPcg32(p: readonly number[]) {
  const v = p.map((c) => (Math.imul(c >>> 0, 1664525) + 1013904223) >>> 0)
  const round = () => {
    v[0] = (v[0]! + Math.imul(v[1]!, v[3]!)) >>> 0
    v[1] = (v[1]! + Math.imul(v[2]!, v[0]!)) >>> 0
    v[2] = (v[2]! + Math.imul(v[0]!, v[1]!)) >>> 0
    v[3] = (v[3]! + Math.imul(v[1]!, v[2]!)) >>> 0
  }
  round()
  for (let k = 0; k < 4; k++) v[k] = (v[k]! ^ (v[k]! >>> 16)) >>> 0
  round()
  return v
}

/** WGSL's `smoothstep`, from `e0` to `e1`: what the twins of the seeding and of the raster
 *  (`blade.ts`) read. */
export const smoothstepBetween = (e0: number, e1: number, x: number) =>
  smooth(saturate((x - e0) / (e1 - e0)))

/** A hash word's top 24 bits, as a fraction of 1. */
export const bladeUnit = (w: number) => (w >>> 8) * (1 / 16777216)
