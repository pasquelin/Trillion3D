// A still world whose sun's shadow maps keep no page from one frame to the next is held, as a still
// world whose maps keep theirs is: the page (`keepsNothingHoldPage.ts`) opens a floor and a box under a
// casting sun in a fresh world a case — the defaults, a box standing for a first-person one (the sun's
// first-person clipmap), `shadowPrefilteredDistant`, `shadowForceInvalidateDirectional`, `shadowCache`
// off — and draws each until its view holds. Red at the base for the first-person, prefiltered and
// forced cases: such a map, drawn uncached on every frame, was a cause of the maps' settle on every
// frame, and the view was drawn at the display's rate for ever (`shadowsPending`).
//
//   node bench/dawn/proofs.ts tests/gpu/vsm/keeps-nothing-hold.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'

test('a still world whose sun keeps no page is held: a first-person stand-in, the prefiltered distant shadow, the forced invalidation, the cache off', async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'keepsNothingHoldPage.ts'),
    'keepsNothingHold',
  )) as typeof import('./keepsNothingHoldPage.ts')
  const errors: string[] = []
  const read = await runOnDawn(page.run, undefined, errors)
  console.log(JSON.stringify(read))
  assert.deepEqual(errors, [])
  // The stand-in gives the sun its first-person clipmap: more maps than the witness plans.
  assert.ok(
    (read.firstPerson.maps ?? 0) > (read.witness.maps ?? 0),
    `the first-person clipmap planned: ${read.firstPerson.maps} maps, ${read.witness.maps} without`,
  )
  for (const [name, reading] of Object.entries(read))
    assert.equal(
      reading.held,
      true,
      `${name}: drawn ${reading.drawn} images, the last for ${reading.lastBecause}`,
    )
})
