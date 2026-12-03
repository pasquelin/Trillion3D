// The sun's view settings each say what they do, in the words a model reads
// (`trillion3d_set_shadows`), and none promises a shadow the engine never draws.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SUN_SHADOW_RULES } from '../contracts/sunShadowOptions.ts'
import { SHADOW_SUN_MEANINGS } from './shadowSunMeanings.ts'
import { SHADOW_VIEW_MEANINGS } from './shadowViewMeanings.ts'

test('every sun setting has a meaning, and the view counts no far level, which nothing draws', () => {
  for (const { field } of Object.values(SUN_SHADOW_RULES))
    assert.ok(SHADOW_SUN_MEANINGS[field as keyof typeof SHADOW_SUN_MEANINGS]?.length > 20, field)
  const fields: readonly string[] = Object.keys(SUN_SHADOW_RULES)
  for (const gone of ['shadowMaxFarCascades', 'shadowFarDistanceOverride'])
    assert.ok(!fields.includes(gone), gone)
})

test('no shadow setting’s meaning sends its reader to a reference it cannot look at: it says what the setting does', () => {
  const texts = { ...SHADOW_VIEW_MEANINGS, ...SHADOW_SUN_MEANINGS }
  for (const [field, text] of Object.entries(texts)) assert.doesNotMatch(text, /reference/i, field)
})
