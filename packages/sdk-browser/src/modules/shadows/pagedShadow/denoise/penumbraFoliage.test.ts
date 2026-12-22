// The suns' penumbra on foliage (`penumbraScene.fixture.ts`): leaves of a few pixels, each a plane of its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { unit } from '../../../../../../math/src/vector/vectorTuple.ts'
import { mean } from './penumbra.fixture.ts'
import { foliage, sceneErrors } from './penumbraScene.fixture.ts'

const LEAVES = [foliage(1.5, 3000, 1), foliage(3, 900, 0.7), foliage(6, 260, 1)]

for (const [radius, most] of [
  [3, 29],
  [5, 35],
  [8, 41],
  [14, 45],
] as const)
  test(`on leaves of 1.5 to 6 pixels, a penumbra of ${radius} pixels is nearer the exact one than before`, () => {
    const errors = LEAVES.map((leaves) =>
      sceneErrors(leaves, unit([0.3, 1, 0.8]), radius, Math.min(1, 3 / radius)),
    )
    const [now, before, mask] = (['now', 'before', 'mask'] as const).map((of) =>
      mean(errors.map((error) => error[of])),
    )
    assert.ok(now! < before!, `${now}, ${before} before`)
    assert.ok(now! < most && now! < mask!, `${now}, ${mask} in the mask`)
  })
