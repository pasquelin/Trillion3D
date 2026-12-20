// #263: `world.raycast` meets a sprite on its quad turned to the world's camera, as the rasters turn
// it (`raycastSpritePage.ts`): a ray through its centre or near a corner of its quad meets it at the
// distance the oracle finds, a ray beyond a corner meets nothing — for a sprite turned by its
// rotation that shrinks with distance, one that keeps its size on screen, which no box of the
// placement tree bounds, and one stretched to `scale(10, 10, 1)` seen edge-on of its plane, whose
// bounds grow by its turn's reach; and for a rotation written at run time, which its record follows.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  runPageProof,
  assertSoundProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'

type Reading = {
  name: string
  got: { object: string; distance: number } | null
  expected: { object: string; distance: number } | null
}

test('a ray meets a sprite on its quad turned to the camera, and passes beyond it', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'raycastSpritePage.ts'),
    'raycastSprite',
  )) as PageProofResult & { readings: Reading[] }
  assertSoundProof(result)
  // Three sprites and the turned one again, nine rays each.
  assert.equal(result.readings.length, 36, 'every ray cast')
  for (const { name, got, expected } of result.readings) {
    if (!expected) {
      assert.equal(got, null, `${name}: nothing met`)
      continue
    }
    assert.ok(got, `${name}: a hit`)
    assert.equal(got.object, expected.object, `${name}: the sprite`)
    // The quad's corners are turned in single precision from the ray's origin, the oracle's in
    // doubles: a millimetre bounds both on this scene of a few metres.
    const bound = 1e-3 + 1e-5 * expected.distance
    assert.ok(Math.abs(got.distance - expected.distance) <= bound, `${name}: the distance`)
  }
})
