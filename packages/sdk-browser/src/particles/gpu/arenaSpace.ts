// The room of an arena (`arena.ts`): ranges of its slots or of its tables' rows handed out and given
// back, first fit, the ranges given back joined with their neighbours, past the end of those in use
// a room that grows.

/** A range of an arena's room: its first unit and its units. */
export type Range = { start: number; size: number }

/**
 * A room of units handed out in ranges: `take(size)` the first free range that holds `size` — one
 * given back, else from the end, which grows past `size`'s room (`room`, what the arena's buffer
 * must hold, then) —, `give(range)` gives one back, joined with the free ones beside it, the end
 * drawn back when it is the last. Ranges start on a multiple of `align` and hold a multiple of it.
 */
export function createArenaSpace(align = 1) {
  const free: Range[] = []
  let end = 0
  const rounded = (size: number) => Math.ceil(size / align) * align
  return {
    /** Units past the last range in use. */
    get end() {
      return end
    },
    /** A range of `size` units: the first free one that holds it, else from the end. */
    take(size: number): Range {
      const units = rounded(Math.max(size, 1))
      for (let at = 0; at < free.length; at++) {
        const hole = free[at]
        if (hole.size < units) continue
        const range = { start: hole.start, size: units }
        hole.start += units
        hole.size -= units
        if (!hole.size) free.splice(at, 1)
        return range
      }
      const range = { start: end, size: units }
      end += units
      return range
    },
    /** Gives `range` back: joined with the free ones it touches, the end drawn back to the last
     *  range in use. */
    give(range: Range) {
      let at = 0
      while (at < free.length && free[at].start < range.start) at++
      free.splice(at, 0, { ...range })
      // The next one first, then the one before, each folded into the range before it.
      for (const i of [at, at - 1])
        if (i >= 0 && i + 1 < free.length && free[i].start + free[i].size === free[i + 1].start) {
          free[i].size += free[i + 1].size
          free.splice(i + 1, 1)
        }
      const last = free[free.length - 1]
      if (last && last.start + last.size === end) {
        end = last.start
        free.pop()
      }
    },
  }
}
