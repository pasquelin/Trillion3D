// An arena's room (`arenaSpace.ts`) walked through hundreds of takes, gives and resizes drawn from
// a seed — a pool placed, given back, grown in place, grown by moving, shrunk, another joining the
// hole one left, the room growing past its end —: after every step no two ranges in use share a
// unit, each starts and ends on its alignment, and each take is the first fit of the room as the
// ranges in use leave it — the lowest gap that holds it, else the end of the last in use —: every
// range given back is seen at once, joined with its neighbours. A range told never held (`fresh`)
// holds no unit a range held before: its zeros are its buffer's, no clear owed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'
import { alignUp } from '../../../../../math/src/scalar/integers.ts'
import { createArenaSpace, type Range } from './arenaSpace.ts'

/** Where the first fit of `units` lies among the ranges in use `live`: the lowest gap between them
 *  that holds it, else the end of the last. */
function firstFit(live: readonly Range[], units: number) {
  const sorted = [...live].sort((a, b) => a.start - b.start)
  let end = 0
  for (const { start, size } of sorted) {
    if (start - end >= units) return end
    end = Math.max(end, start + size)
  }
  return end
}

/** Asserts that no two of `live` share a unit and that each lies on `align`. */
function apart(live: readonly Range[], align: number, what: string) {
  const sorted = [...live].sort((a, b) => a.start - b.start)
  for (let at = 0; at < sorted.length; at++) {
    const { start, size } = sorted[at]
    assert.ok(start % align === 0 && size % align === 0 && size > 0, `${what}: aligned`)
    if (at > 0) {
      const before = sorted[at - 1]
      assert.ok(
        before.start + before.size <= start,
        `${what}: ${before.start}+${before.size} over ${start}`,
      )
    }
  }
}

test('an arena’s room hands each take the first fit, no two ranges over one unit, through hundreds of takes, gives and resizes', () => {
  for (const align of [1, 64]) {
    const random = lcgRandom(1286 + align),
      space = createArenaSpace(align),
      live: Range[] = []
    /** Each unit a range ever held. */
    const held: boolean[] = []
    let fresh = 0
    /** A take of up to 300 units, checked against the first fit of the room as `live` leaves it,
     *  and against the units held before where it is told never held. */
    const take = (what: string) => {
      const size = 1 + Math.floor(random() * 300),
        units = alignUp(size, align),
        want = firstFit(live, units),
        got = space.take(size)
      assert.deepEqual([got.start, got.size], [want, units], what)
      for (let unit = got.start; unit < got.start + got.size; unit++) {
        assert.ok(!(got.fresh && held[unit]), `${what}: told never held, unit ${unit} was`)
        held[unit] = true
      }
      fresh += +got.fresh
      return got
    }
    let moved = 0,
      inPlace = 0
    for (let step = 0; step < 600; step++) {
      const roll = random(),
        what = `align ${align}, step ${step}`
      if (live.length > 0 && roll < 0.35) {
        // A pool given back: its range joins the free ones at once.
        space.give(live.splice(Math.floor(random() * live.length), 1)[0])
      } else if (live.length > 0 && roll < 0.6) {
        // A pool reshaped (`arenas.ts`, `resize`): its range given back, another of its size taken.
        const at = Math.floor(random() * live.length),
          was = live[at]
        space.give(was)
        live.splice(at, 1)
        const now = take(what)
        if (now.start === was.start) inPlace++
        else moved++
        live.push(now)
      } else live.push(take(what))
      apart(live, align, what)
    }
    const counts = `${moved} moved, ${inPlace} in place, ${fresh} never held`
    assert.ok(moved > 0 && inPlace > 0 && fresh > 0, counts)
  }
})
