// The view's body shadow settings: on by default, half resolution, the reach of the shadows in metres, each read by its rule.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BODY_SHADOW_MEANINGS } from '../llm/bodyShadowMeanings.ts'
import { resolveSetting, resolveSettings } from './settingRules.ts'
import {
  BODY_SHADOW_RULES,
  OBJECT_BODY_SHADOW_RULES,
  capsuleDirectOn,
  capsuleIndirectOn,
} from './bodyShadowOptions.ts'

test('the body shadows are on at half resolution, with the reference reach', () => {
  const defaults = resolveSettings(BODY_SHADOW_RULES, {})
  assert.equal(defaults.bodyShadows, true)
  assert.equal(defaults.capsuleDirectShadows, true)
  assert.equal(defaults.capsuleIndirectShadows, true)
  assert.equal(defaults.bodyShadowsFullResolution, false)
  // 400 and 200 centimetres, 60 degrees and 22.5 degrees in radians, as the reference's cvars.
  assert.equal(defaults.capsuleMaxDirectOcclusionDistance, 4)
  assert.equal(defaults.capsuleMaxIndirectOcclusionDistance, 2)
  assert.equal(defaults.bodyShadowFadeAngleFromVertical, Math.PI / 3)
  assert.equal(defaults.capsuleIndirectConeAngle, Math.PI / 8)
  assert.equal(defaults.capsuleSkyAngleScale, 0.6)
  assert.equal(defaults.capsuleMinSkyAngle, 15)
  assert.equal(defaults.capsuleIndirectSelfShadowingIntensity, 0.8)
})

test('each takes what its rule says, and nothing else', () => {
  for (const field of [
    'bodyShadows',
    'capsuleDirectShadows',
    'capsuleIndirectShadows',
    'bodyShadowsFullResolution',
  ] as const)
    assert.throws(() => resolveSetting(BODY_SHADOW_RULES[field], 1 as never), /true or false/)
  // A reach divides: above 0. So does an angle that is a cone's: above 0.
  for (const field of [
    'capsuleMaxDirectOcclusionDistance',
    'capsuleMaxIndirectOcclusionDistance',
    'capsuleIndirectConeAngle',
    'capsuleMinSkyAngle',
  ] as const) {
    assert.equal(resolveSetting(BODY_SHADOW_RULES[field], 3), 3, field)
    assert.throws(() => resolveSetting(BODY_SHADOW_RULES[field], 0), /above 0/, field)
    assert.throws(() => resolveSetting(BODY_SHADOW_RULES[field], -1), /above 0/, field)
  }
  assert.equal(resolveSetting(BODY_SHADOW_RULES.capsuleSkyAngleScale, 0), 0)
  assert.throws(() => resolveSetting(BODY_SHADOW_RULES.capsuleSkyAngleScale, -0.1))
  assert.equal(resolveSetting(BODY_SHADOW_RULES.bodyShadowFadeAngleFromVertical, 0), 0)
  assert.throws(() =>
    resolveSetting(BODY_SHADOW_RULES.bodyShadowFadeAngleFromVertical, Math.PI + 0.1),
  )
})

test('the master switch gates both kinds', () => {
  const on = resolveSettings(BODY_SHADOW_RULES, {})
  assert.ok(capsuleDirectOn(on) && capsuleIndirectOn(on))
  const off = resolveSettings(BODY_SHADOW_RULES, { bodyShadows: false })
  assert.ok(!capsuleDirectOn(off) && !capsuleIndirectOn(off))
  const direct = resolveSettings(BODY_SHADOW_RULES, { capsuleIndirectShadows: false })
  assert.ok(capsuleDirectOn(direct) && !capsuleIndirectOn(direct))
})

test('each says what it means, and none speaks of the reference', () => {
  for (const { field } of Object.values(BODY_SHADOW_RULES)) {
    const text = BODY_SHADOW_MEANINGS[field]
    assert.ok(text.length > 20, field)
    assert.doesNotMatch(text, /reference/i, field)
  }
})

test('an object casts none until it asks, and leaves a tenth of the indirect light under its shadow', () => {
  const object = resolveSettings(OBJECT_BODY_SHADOW_RULES, {})
  assert.equal(object.castCapsuleDirectShadow, false)
  assert.equal(object.castCapsuleIndirectShadow, false)
  assert.equal(object.capsuleIndirectShadowMinVisibility, 0.1)
  assert.equal(resolveSetting(OBJECT_BODY_SHADOW_RULES.capsuleIndirectShadowMinVisibility, 1), 1)
  assert.throws(() =>
    resolveSetting(OBJECT_BODY_SHADOW_RULES.capsuleIndirectShadowMinVisibility, 1.5),
  )
  assert.throws(
    () => resolveSetting(OBJECT_BODY_SHADOW_RULES.castCapsuleDirectShadow, 1 as never),
    /true or false/,
  )
})
