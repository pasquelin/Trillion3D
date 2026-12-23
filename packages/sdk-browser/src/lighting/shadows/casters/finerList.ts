/** An error every map shows. */
export const ANY_ERROR = 1e30

/**
 * THE BOXES OF THE FINER GROUPS THAT CAME IN, a frame's: `capacity` at most, entered by
 * `shadowsFollowFiner` (`finerBoxes.ts`), read by the plan, then emptied (`settled`).
 */
export function createFinerList(capacity: number) {
  const boxes = new Float64Array(capacity * 6),
    /** Of each box: its error, and the radius it is judged in. */
    facts = new Float64Array(capacity * 2),
    reaches = new Uint8Array(capacity)
  let count = 0
  const read = { min: boxes, max: boxes, reach: false, error: 0, radius: 0 }
  return {
    /** Whether arrivals are still named that a later frame tells (`shadowsFollowFiner`): a view that
     *  stands still is drawn till none is. */
    owed: false,
    count: () => count,
    /** The boxes it still takes. */
    room: () => capacity - count,
    /** The flat box `box` entered, where there is `room`: its error over the maps' tolerance, judged
     *  within `radius` of its centre; the finer shapes' that `reach` out of the coarser, or a coarser's. */
    enter(box: Float64Array, error: number, radius: number, reach: boolean) {
      boxes.set(box, count * 6)
      facts[count * 2] = Math.min(error, ANY_ERROR)
      facts[count * 2 + 1] = radius
      reaches[count++] = reach ? 1 : 0
    },
    /** Box `k`: its bounds, and its facts as `enter` took them. */
    read(k: number) {
      read.min = boxes.subarray(k * 6, k * 6 + 3)
      read.max = boxes.subarray(k * 6 + 3, k * 6 + 6)
      read.error = facts[k * 2]
      read.radius = facts[k * 2 + 1]
      read.reach = reaches[k] === 1
      return read
    },
    settled() {
      count = 0
    },
  }
}

/** The frame's list (`createFinerList`). */
export type FinerList = ReturnType<typeof createFinerList>
