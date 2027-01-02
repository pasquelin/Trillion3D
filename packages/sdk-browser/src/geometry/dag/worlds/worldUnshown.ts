/**
 * THE SLOTS WISHED AND NOT SHOWN, counted as they switch: the HLOD cells (`worldFollow.ts`) and the
 * cell files (`worldFiles.ts`), listed so the ones that hold the session's first image are found
 * among them alone (`some`, `../../../frame/loop/firstImage.ts`).
 *
 * Cost: O(1) per switch, O(slots listed) per `some`, no allocation.
 */

/** The count over `slots` slots, none counted at first. */
export function createUnshown(slots: number) {
  const flags = new Uint8Array(slots)
  /** The slots counted, `count` of them, and where each lies in that list. */
  const list = new Int32Array(slots),
    place = new Int32Array(slots)
  let count = 0
  return {
    /** Slot `at` wished and not shown (`short`), or not; whether that moved. */
    set(at: number, short: boolean) {
      const bit = short ? 1 : 0
      if (flags[at] === bit) return false
      flags[at] = bit
      if (short) {
        place[at] = count
        list[count++] = at
      } else {
        const last = list[--count]
        list[place[at]] = last
        place[last] = place[at]
      }
      return true
    },
    /** Whether slot `at` is wished and not shown. */
    has: (at: number) => flags[at] === 1,
    /** Whether no slot is wished and not shown. */
    get none() {
      return count === 0
    },
    /** Whether `test` holds for a slot wished and not shown. */
    some(test: (at: number) => boolean) {
      for (let k = 0; k < count; k++) if (test(list[k])) return true
      return false
    },
    /** Bytes of its host tables. */
    get byteLength() {
      return flags.byteLength + list.byteLength + place.byteLength
    },
  }
}
