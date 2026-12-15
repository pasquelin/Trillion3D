// The wind's settings read by their rules, and their family in the world's registry, which no
// quality level writes.
import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveSetting, resolveSettings } from './settingRules.ts'
import { WIND_RULES } from './windOptions.ts'
import { familyOfSetting, SETTING_FAMILIES } from '../runtime/settingFamilies.ts'
import { QUALITY_LEVELS } from '../runtime/qualityLevels.ts'
import { QUALITY_GROUPS } from '../runtime/renderSettings.ts'

test('the wind blows toward +X at 3 m/s by default, a gust every five seconds on average adding up to half of it, swirls 30 m across', () => {
  assert.deepEqual(resolveSettings(WIND_RULES, {}), {
    windDirection: 0,
    windSpeed: 3,
    windGustStrength: 0.5,
    windGustFrequency: 0.2,
    windScale: 30,
  })
})

test('each wind setting refuses a value out of its range by its name', () => {
  const refused: [keyof typeof WIND_RULES, unknown][] = [
    ['windDirection', -1],
    ['windDirection', 361],
    ['windSpeed', -0.5],
    ['windSpeed', Number.NaN],
    ['windGustStrength', 1.5],
    ['windGustStrength', -0.1],
    ['windGustFrequency', -1],
    ['windGustFrequency', Infinity],
    ['windGustFrequency', 10.5],
    ['windGustFrequency', 1e300],
    ['windScale', 0],
    ['windScale', 'wide'],
  ]
  for (const [field, value] of refused)
    assert.throws(
      () => resolveSetting(WIND_RULES[field], value as never),
      new RegExp(field),
      `${field}: ${String(value)}`,
    )
  // The ends of each range are taken: still air, no gust, a full gust, a full turn, ten gusts a
  // second.
  assert.equal(resolveSetting(WIND_RULES.windDirection, 360), 360)
  assert.equal(resolveSetting(WIND_RULES.windSpeed, 0), 0)
  assert.equal(resolveSetting(WIND_RULES.windGustStrength, 1), 1)
  assert.equal(resolveSetting(WIND_RULES.windGustFrequency, 0), 0)
  assert.equal(resolveSetting(WIND_RULES.windGustFrequency, 10), 10)
})

test("the wind is a scene family of the world's registry that no quality level writes", () => {
  assert.equal(SETTING_FAMILIES.wind.rules, WIND_RULES)
  assert.equal(SETTING_FAMILIES.wind.world, 'scene')
  for (const field of Object.keys(WIND_RULES)) {
    assert.equal(familyOfSetting(field), 'wind')
    for (const group of QUALITY_GROUPS)
      for (const values of Object.values(QUALITY_LEVELS[group]))
        assert.ok(!Object.hasOwn(values, field), `${group} writes ${field}`)
  }
})
