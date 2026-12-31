// The size under which no imprint is kept, which the reflections seek the sun under (`leastImprintSize`), is the resolution law's own (`imprintResLevel`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { SURFACE_ATLAS_RULES } from '../../contracts/surfaceAtlasOptions.ts'
import { resolveSettings } from '../../contracts/settingRules.ts'
import { imprintLimits, imprintResLevel, leastImprintSize } from './imprintResolution.ts'

test('an object just under the least size holds no imprint, one just over holds one, near and far, whatever the settings', () => {
  for (const asked of [
    {},
    { surfaceAtlasImprintMinResolution: 8 },
    { surfaceAtlasImprintTexelDensityScale: 25 },
  ]) {
    const settings = resolveSettings(SURFACE_ATLAS_RULES, asked)
    const limits = imprintLimits(settings, false, 20000)
    const { perDistance, side } = leastImprintSize(settings)
    for (const distance of [100, 15000]) {
      const level = (extent: number) =>
        imprintResLevel(distance, extent, 1, limits.minResolution, limits)
      const least = Math.max(perDistance * distance, side)
      assert.equal(level(least * 0.99), -1, `${JSON.stringify(asked)} at ${distance}`)
      assert.ok(level(least * 1.01) >= 0, `${JSON.stringify(asked)} at ${distance}`)
    }
  }
})
