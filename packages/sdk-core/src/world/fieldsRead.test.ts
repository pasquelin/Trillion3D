// A field the engine publishes is one it reads: those nothing could honour are gone from the
// objects and refused by the parts, and a sun's near levels are what its classic cascades read
// (`modules/shadows/pagedShadow/clipmapShadow.test.ts` proves that reading).
import test from 'node:test'
import assert from 'node:assert/strict'
import { light } from './light/light.ts'
import { Material } from './material/material.ts'
import { SKY_QUALITY_RULES } from '../modules/sky/engine.ts'
import { resolveCloudPart } from '../modules/sky/kit.fixture.ts'
import { resolveSettings } from '../contracts/settingRules.ts'
import { resolveLightShadow } from '../contracts/lightShadowOptions.ts'

test('a light falls off by its inverse square or its exponent, and has no decay of its own', () => {
  const lamp = light.point({ inverseSquared: false, radialExponent: 4 })
  assert.equal('decay' in lamp, false)
  assert.deepEqual([lamp.inverseSquared, lamp.radialExponent], [false, 4])
})

test('a material has no depth test nor depth write: no pass reads either', () => {
  const surface = new Material('meshStandard')
  assert.equal('depthTest' in surface, false)
  assert.equal('depthWrite' in surface, false)
})

test('the clouds refuse an underside loss, and a sun far levels: nothing draws them', () => {
  const quality = resolveSettings(SKY_QUALITY_RULES, {})
  assert.doesNotThrow(() => resolveCloudPart({ thicknessKm: 4 }, quality))
  assert.throws(() => resolveCloudPart({ undersideSkyLoss: 0.5 }, quality), /undersideSkyLoss/)
  for (const far of ['farShadowCascades', 'farShadowDistance'])
    assert.throws(() => resolveLightShadow({ [far]: 1 }), new RegExp(far))
})
