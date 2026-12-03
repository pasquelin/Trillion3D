// The clear coat in the real WebGPU engine (`physicalLobesPage.ts`): over a matte base with no
// highlight of its own, a sharp coat draws the lamp's mirror highlight and lets a little less of the
// base through away from it; a coat map at zero draws the uncoated image, within a display step
// (`assertWithinAStep`).
//
//   node bench/dawn/proofs.ts tests/gpu/visibility/clearcoat.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { assertWithinAStep, lobeReadings } from '../../kit/device/enginePageProof.ts'

test('a clear coat draws its highlight over the base, and its map zeroes it', async () => {
  const { none, coat, coatMapZero } = await lobeReadings(
    resolve(import.meta.dirname, 'physicalLobesPage.ts'),
    'physicalLobes',
    'clearcoat',
  )
  assert.ok(
    coat.centre > none.centre + 30,
    `the coat's highlight: ${coat.centre} over ${none.centre}`,
  )
  assert.ok(
    coat.corner <= none.corner,
    `the coat lets less through: ${coat.corner} ≤ ${none.corner}`,
  )
  assert.ok(none.corner > 10, `the base is lit: ${none.corner}`)
  assertWithinAStep(coatMapZero.pixels, none.pixels, 'a zero coat map: the uncoated image')
})
