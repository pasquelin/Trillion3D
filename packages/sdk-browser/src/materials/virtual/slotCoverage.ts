import { resized } from '../../../../math/src/sequence/resized.ts'

/**
 * The pixels each texture of an atlas filled in a feedback, by slot: `slots[0, count)` the slots
 * it named, in the order it first named them, and `pixels[slot]` each one's sum. What the residency
 * bias weighs the textures by (`residencyBias.ts`). Kept from feedback to feedback and grown with
 * the slots named: a feedback makes nothing, where a map emptied and filled again each frame
 * grows its table again.
 */
export type SlotCoverage = {
  readonly count: number
  readonly slots: Int32Array
  readonly pixels: Float64Array
}

/** A coverage to fill: `begin` a feedback, `add` each slot's pixels. */
export function createSlotCoverage() {
  /** Whether a slot is named by the feedback being read: 1 from its first `add` to `begin`. */
  let named = new Uint8Array(16)
  const coverage = {
    count: 0,
    slots: new Int32Array(16),
    pixels: new Float64Array(16),
    /** A feedback is about to be read: no slot named. */
    begin() {
      for (let i = 0; i < coverage.count; i++) named[coverage.slots[i]] = 0
      coverage.count = 0
    },
    /** `pixels` more for slot `slot`, listed at its first. */
    add(slot: number, pixels: number) {
      if (slot >= named.length) {
        named = resized(named, slot + 1)
        coverage.pixels = resized(coverage.pixels, slot + 1)
      }
      if (!named[slot]) {
        named[slot] = 1
        coverage.pixels[slot] = 0
        coverage.slots = resized(coverage.slots, coverage.count + 1)
        coverage.slots[coverage.count++] = slot
      }
      coverage.pixels[slot] += pixels
    },
  }
  return coverage
}
