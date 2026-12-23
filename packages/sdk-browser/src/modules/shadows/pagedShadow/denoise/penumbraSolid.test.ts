// The suns' penumbra on a trunk, whose normals turn from a pixel to the next, and on gravel, whose normals are its stones'
// (`penumbraScene.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { unit } from '../../../../../../math/src/vector/vectorTuple.ts'
import { mean } from './penumbra.fixture.ts'
import { gravel, sceneErrors, trunk } from './penumbraScene.fixture.ts'

const RADII = [5, 14, 24]
for (const [name, surfaces, light, part, most] of [
  ['a trunk of 8 pixels', trunk(4), unit([0.5, 0.6, 1]), 0.75, 16],
  ['a trunk of 24 pixels', trunk(12), unit([0.5, 0.6, 1]), 0.75, 20],
  ['fine gravel', gravel(0.2, 1), unit([0.4, 1, 0.4]), 0.9, 32],
  ['rough gravel of 3 pixels', gravel(0.4, 3), unit([0.4, 1, 0.4]), 0.98, 39],
] as const)
  test(`on ${name}, the penumbra is nearer the exact one than before`, () => {
    const errors = RADII.map((radius) => sceneErrors(surfaces, light, radius, 0.3))
    const [now, before] = (['now', 'before'] as const).map((of) =>
      mean(errors.map((error) => error[of])),
    )
    assert.ok(now! < part * before!, `${now}, ${before} before`)
    assert.ok(now! < most, `${now}`)
  })
