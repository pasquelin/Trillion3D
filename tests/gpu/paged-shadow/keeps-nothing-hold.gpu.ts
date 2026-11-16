// A still world whose shadow maps draw on without anything moving is held, as a still world whose
// maps keep their pages is: the page (`keepsNothingHoldPage.ts`) opens a floor and a box in a fresh
// world a case and draws each until its view holds. Under a casting sun: the defaults, a box standing
// for a first-person one (the sun's first-person clipmap), `shadowPrefilteredDistant`,
// `shadowForceInvalidateDirectional`, `shadowCache` off — red at 507fb06799's parent for the
// first-person, prefiltered and forced cases: such a map, drawn uncached on every frame, was a cause
// of the maps' settle on every frame. Under a distant spot (`shadowDistantLightMode` 2) — red before
// the distant turn's cure: its turn in the schedule drew it again on every frame —, and that spot with
// a second view drawn beside (`world.addView`) — red before each view's own revision was read apart:
// the two views' revisions flipped one word at every plan. Then that spot's box
// moves: the world holds again, and its image is a fresh world's of the box where it moved to — the
// moved box's shadow drawn anew, never the one its last turn left — beyond the noise of two worlds of
// one pose, while it differs from the image before the move.
//
//   node bench/dawn/proofs.ts tests/gpu/paged-shadow/keeps-nothing-hold.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'

/** Levels two worlds of one pose may differ by: the order of the sums over the frames' own noise
 *  (`../lighting/perLightShadowReading.ts` `NOISE_LEVELS`, 3, and one). */
const BOUND_LEVELS = 4

test('a still world whose maps draw on without anything moving is held: a first-person stand-in, the prefiltered distant shadow, the forced invalidation, the cache off, a distant spot, with a second view too', async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'keepsNothingHoldPage.ts'),
    'keepsNothingHold',
  )) as typeof import('./keepsNothingHoldPage.ts')
  const errors: string[] = []
  const read = await runOnDawn(page.run, undefined, errors)
  console.log(JSON.stringify(read))
  assert.deepEqual(errors, [])
  const { readings, distantMoved } = read
  // The stand-in gives the sun its first-person clipmap: more maps than the witness plans.
  assert.ok(
    (readings.firstPerson.maps ?? 0) > (readings.witness.maps ?? 0),
    `the first-person clipmap planned: ${readings.firstPerson.maps} maps, ${readings.witness.maps} without`,
  )
  for (const [name, reading] of Object.entries(readings))
    assert.equal(
      reading.held,
      true,
      `${name}: drawn ${reading.drawn} images, the last for ${reading.lastBecause}`,
    )
  // The view beside drew before the hold was read: the two views were drawn in turn.
  assert.ok(
    (readings.distantTwoViews.sideImages ?? 0) > 0,
    `the side view drew ${readings.distantTwoViews.sideImages} images`,
  )
  // The distant spot's box moved: held again, its shadow the fresh one.
  const { still, moved, freshHeld, againstBefore, againstFresh } = distantMoved
  assert.deepEqual([still.held, moved.held, freshHeld.held], [true, true, true])
  assert.ok(againstBefore.maxChannelError > BOUND_LEVELS, 'the box and its shadow moved')
  assert.ok(
    againstFresh.maxChannelError <= BOUND_LEVELS,
    `the moved box's shadow is a fresh world's: ${againstFresh.differing} pixels differ, by up to ${againstFresh.maxChannelError}`,
  )
})
