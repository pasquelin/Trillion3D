// The room of an arena (`arena.ts`): ranges of its slots or of its tables' rows handed out and given
// back on the engine's one allocator of runs of indices (`createSpanAllocator`), first fit, a range
// given back joined with its neighbours at once, past the end of those in use a room that grows; a
// range no pool held before is told apart, its slots still the zeros they were made with.
import { alignUp } from '../../../../math/src/scalar/integers.ts'
import { createSpanAllocator } from '../../../../math/src/sequence/spanAllocator.ts'

/** A range of an arena's room: its first unit and its units. */
export type Range = { start: number; size: number }

/**
 * A room of units handed out in ranges: `take(size)` the first free range that holds `size` — one
 * given back, else from the end, which grows, the arena's buffer then made to hold it
 * (`roomForSlots`, `roomForRows`) —, `give(range)` gives one back, joined with the free ones beside
 * it, the end drawn back when it is the last. Ranges start on a multiple of `align` and hold a
 * multiple of it, one unit at least. A range given back is joined at once (`consolidate`): the next
 * `take` sees every free range, the lowest that holds it first.
 */
export function createArenaSpace(align = 1) {
  const spans = createSpanAllocator()
  const space = {
    /** A range of `size` units: the first free one that holds it, else from the end. */
    take(size: number): Range {
      const units = alignUp(Math.max(size, 1), align),
        start = spans.allocate(units)
      space.fresh = start >= space.reach
      space.reach = Math.max(space.reach, start + units)
      return { start, size: units }
    },
    /** Gives `range` back: joined with the free ones it touches, the end drawn back to the last
     *  range in use. */
    give(range: Range) {
      spans.release(range.start, range.size)
      spans.consolidate()
    },
    /** One past the last unit a range ever held: the room past it was never handed out. */
    reach: 0,
    /** Whether the last range taken lies past every range taken before it (`reach`): no pool
     *  wrote it, its buffer's zeros as made. */
    fresh: false,
  }
  return space
}
