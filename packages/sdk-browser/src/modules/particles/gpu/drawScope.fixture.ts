// The scope the shipped draw program runs in on the processor (`shaderRun`), as a pool alone in its
// arena binds it (`webgpuParticleDraw.ts`): its words, its window its arena's first head, its
// particles its arena's slots from the first; and what its stages give, rounded to read.
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../../../math/src/matrix/matrix4.ts'

/** The identity matrix, as the draws' view-projection and world. */
export const IDENTITY = Array.from(IDENTITY_MATRIX4)

/** A view whose clip space is the world's: right x, up y, looking down −z — the draw words' axes. */
export const viewAxes = () => ({
  clip: new Mat(IDENTITY),
  right: [1, 0, 0],
  up: [0, 1, 0],
  forward: [0, 0, -1],
})

/**
 * The scope of the one pool whose words are `draw` — its member, first slot and table rows 0 unless
 * given —, its window from slot 0 its arena's first head, `particles` its arena's slots, and the
 * rest of `more` (its arena's `tables`, a sorted pool's list, the depth and a picture): the scope
 * its vertex and fragment stages read.
 */
export function drawScope(draw: object, particles: readonly unknown[], more: object = {}) {
  return {
    draw: { member: 0, base: 0, curves: 0, corners: 0, ...draw },
    state: { heads: [{ first: 0 }], particles },
    tables: [],
    ...more,
  }
}

/** `values` rounded to five decimals, a negative zero made positive: what a vertex stage gives,
 *  compared. */
export const rounded = (values: readonly number[]) =>
  values.map((n) => Math.round(n * 1e5) / 1e5 + 0)
