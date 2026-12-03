import { createMarkedList } from '../../../../math/src/sequence/markedList.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'

/**
 * The pixels each texture of an atlas filled in a feedback, by slot: `named.list[0, named.count)`
 * the slots it named, in the order it first named them (`createMarkedList`), and `pixels[slot]`
 * each one's sum. What the residency bias weighs the textures by (`residencyBias.ts`). Kept from
 * feedback to feedback and grown with the slots named: a feedback makes nothing, where a map
 * emptied and filled again each frame grows its table again.
 */
export type SlotCoverage = {
  readonly named: { readonly list: Int32Array; readonly count: number }
  readonly pixels: Float64Array
}

/** A coverage to fill: `begin` a feedback, `add` each slot's pixels. */
export function createSlotCoverage() {
  const named = createMarkedList()
  const coverage = {
    named,
    pixels: new Float64Array(16),
    /** A feedback is about to be read: no slot named. */
    begin() {
      named.clear()
    },
    /** `pixels` more for slot `slot`, listed at its first. */
    add(slot: number, pixels: number) {
      if (slot >= coverage.pixels.length) coverage.pixels = resized(coverage.pixels, slot + 1)
      if (named.add(slot)) coverage.pixels[slot] = 0
      coverage.pixels[slot] += pixels
    },
  }
  return coverage
}
