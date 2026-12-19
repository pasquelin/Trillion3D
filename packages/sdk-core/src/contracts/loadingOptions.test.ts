// The loading's settings read by their rules, and their family in the world's registry, which no
// quality level writes (#1677).
import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveSetting, resolveSettings } from './settingRules.ts'
import { LOADING_RULES } from './loadingOptions.ts'
import { familyOfSetting, SETTING_FAMILIES } from '../runtime/settingFamilies.ts'
import { QUALITY_LEVELS } from '../runtime/qualityLevels.ts'
import { QUALITY_GROUPS } from '../runtime/renderSettings.ts'
import { WORLD_SETTINGS_SCHEMA } from '../llm/worldSettingsSchema.ts'

test('a world waits for the view ahead, dithers what arrives and mists the far world by default', () => {
  assert.deepEqual(resolveSettings(LOADING_RULES, {}), {
    loadingVeil: true,
    loadingDither: true,
    loadingMist: true,
  })
  assert.deepEqual(resolveSettings(LOADING_RULES, { loadingVeil: false, loadingMist: null }), {
    loadingVeil: false,
    loadingDither: true,
    loadingMist: true,
  })
})

test('each loading setting refuses a value that is not true or false by its name', () => {
  for (const field of Object.keys(LOADING_RULES) as (keyof typeof LOADING_RULES)[])
    for (const value of [1, 'yes', {}])
      assert.throws(
        () => resolveSetting(LOADING_RULES[field], value as never),
        new RegExp(field),
        `${field}: ${String(value)}`,
      )
})

test("the loading is a scene family of the world's registry that no quality level writes, each setting in the schema", () => {
  assert.equal(SETTING_FAMILIES.loading.rules, LOADING_RULES)
  assert.equal(SETTING_FAMILIES.loading.world, 'scene')
  for (const field of Object.keys(LOADING_RULES)) {
    assert.equal(familyOfSetting(field), 'loading')
    assert.equal(WORLD_SETTINGS_SCHEMA[field]?.property.type, 'boolean', field)
    assert.ok(WORLD_SETTINGS_SCHEMA[field]!.property.description, field)
    for (const group of QUALITY_GROUPS)
      for (const values of Object.values(QUALITY_LEVELS[group]))
        assert.ok(!Object.hasOwn(values, field), `${group} writes ${field}`)
  }
})
