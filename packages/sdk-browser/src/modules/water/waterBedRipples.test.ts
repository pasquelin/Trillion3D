// A bed under water, an image drawn at half its display's side, seen on both axes (#1774): the read the water's shading makes of the bed
// (`waterBedColor`, `waterSole`, as shipped), then a history that takes each sample where it was read, follows the bed, and is held to
// the colours about the sample, as the temporal pass's is. Level water is dotted less than when it is read between four texels, and ripples
// no more: read at the nearest texel everywhere they are dotted twice as much, for a ripple makes texels beside each other skip or repeat
// a place of the bed, and colours of the edges are missing about the sample. The history is a model of the pass's; its
// kernel's own text is run in one row by `samplePlace.test.ts`.
// Mutant, red here: the nearest texel read whatever the spread.
import test from 'node:test'
import assert from 'node:assert/strict'
import { type BedRipples, rippledBedDots } from './waterBedRipples.fixture.ts'

/** The bent offsets' waves: how far they reach, texels. */
const LEVEL = 0
const RIPPLED = 1
const dots = (run: BedRipples) => rippledBedDots(run)

test('level water is dotted less than when its bed is read between four texels', () => {
  const four = dots({ height: LEVEL, read: 'four' })
  const shipped = dots({ height: LEVEL, read: 'shipped' })
  assert.ok(shipped < 0.8 * four, `${shipped} dots an image, ${four} between four texels`)
})

test('ripples are dotted no more than when the bed is read between four texels, and twice as much at the nearest one', () => {
  const four = dots({ height: RIPPLED, read: 'four' })
  const shipped = dots({ height: RIPPLED, read: 'shipped' })
  const nearest = dots({ height: RIPPLED, read: 'nearest' })
  assert.ok(nearest > 1.5 * four, `${nearest} at the nearest texel, ${four} between four`)
  assert.ok(shipped <= 1.1 * four, `${shipped} dots an image, ${four} between four texels`)
})
