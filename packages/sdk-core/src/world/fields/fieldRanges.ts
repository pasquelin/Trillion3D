/**
 * The rules each type's own code holds a number field to, by type (`FieldOwner`): the one table a
 * maker's options and a write by name are refused past (`fieldCheck.ts`) and the LLM kit's schema
 * publishes the bounds of (`OBJECT_DEFAULTS_SCHEMA.fields`,
 * `scripts/build/shared-rules/objectMakers.ts`) — never a copy of a bound, each the rule the engine
 * itself reads.
 */
import {
  positiveSetting,
  type SettingRule,
  type SettingRules,
} from '../../contracts/settingRules.ts'
import {
  MATERIAL_TRANSLUCENT_SHADOW_RULES,
  OBJECT_TRANSLUCENT_SHADOW_RULES,
} from '../../contracts/translucentObjectShadowOptions.ts'
import { VOLUME_MATERIAL_RULES } from '../../contracts/volumeMaterial.ts'
import { OBJECT_BODY_SHADOW_RULES } from '../../contracts/bodyShadowOptions.ts'
import { LIGHT_SHADOW_RULES } from '../../contracts/lightShadowOptions.ts'
import { LIGHT_CONTACT_SHADOW_RULES } from '../../contracts/lightContactShadowOptions.ts'
import { LIGHT_SHAFT_LIGHT_RULES } from '../../scene/light/lightShaftRules.ts'
import { CLOUD_SHADOW_LIGHT_RULES } from '../../modules/sky/engine.ts'
import { LIGHT_NUMBER_RULES } from '../../scene/light/lightNumberRules.ts'
import { LIGHT_PATTERN_RULES } from '../../scene/light/lightPattern.ts'
import { BARN_DOOR_RULES } from '../../scene/light/lightBarnDoor.ts'
import { LIGHT_PROFILE_RULES } from '../../scene/light/lightProfile.ts'
import { OBJECT_SWITCH_RULES } from '../../contracts/objectAbi.ts'
import { BLOOM_PASS_RULES } from '../../contracts/bloomOptions.ts'
import {
  DEPTH_OF_FIELD_VOLUME_RULES,
  PETZVAL_EXCLUSION_BOX_RULE,
} from '../../contracts/depthOfFieldOptions.ts'
import { MOTION_BLUR_PASS_RULES } from '../../contracts/motionBlurOptions.ts'
import { OUTLINE_RULES } from '../../contracts/outlineOptions.ts'
import { MATTER_SHARE_RULES } from '../../contracts/matterShares.ts'
import type { FieldOwner } from './fieldTypes.ts'

/** A node's own: its switches' (`OBJECT_SWITCH_RULES`), its body shadow's
 *  (`OBJECT_BODY_SHADOW_RULES`) and its translucent shadow's
 *  (`OBJECT_TRANSLUCENT_SHADOW_RULES`). */
const NODE = [OBJECT_SWITCH_RULES, OBJECT_BODY_SHADOW_RULES, OBJECT_TRANSLUCENT_SHADOW_RULES]

/** A light's own numbers' rules: its validation's (`LIGHT_NUMBER_RULES`) but for its cones, which
 *  the light takes as it records them (`lightRecord.ts`) — an outer one any above 0, one past a
 *  right angle the widest; an inner one any number, held from 0 to the widest —: one rule, the
 *  member's, what a write by name takes and the LLM kit publishes. */
const LIGHT_OWN = /* @__PURE__ */ (() => {
  const { outerConeAngle, innerConeAngle: _inner, ...rest } = LIGHT_NUMBER_RULES
  return { ...rest, outerConeAngle: positiveSetting('outerConeAngle', outerConeAngle.default) }
})()

/** Each type's rules, by field: a material's its translucent shadow's, a volume's extinction and
 *  its matter's shares of what a tyre leaves (`MATTER_SHARE_RULES`); a
 *  light's own first (`LIGHT_OWN`, and its groups'), then a node's; an effect pass's, the ones its
 *  members resolve each write by — a depth of field's swirl box its pair's
 *  (`PETZVAL_EXCLUSION_BOX_RULE`). */
export const FIELD_RANGES: Readonly<Record<FieldOwner, readonly SettingRules[]>> = {
  Material: [MATERIAL_TRANSLUCENT_SHADOW_RULES, VOLUME_MATERIAL_RULES, MATTER_SHARE_RULES],
  Light: [
    LIGHT_OWN,
    LIGHT_PATTERN_RULES,
    BARN_DOOR_RULES,
    LIGHT_PROFILE_RULES,
    LIGHT_SHADOW_RULES,
    LIGHT_CONTACT_SHADOW_RULES,
    LIGHT_SHAFT_LIGHT_RULES,
    CLOUD_SHADOW_LIGHT_RULES,
    ...NODE,
  ],
  Mesh: NODE,
  Bloom: [BLOOM_PASS_RULES],
  DepthOfField: [DEPTH_OF_FIELD_VOLUME_RULES, { petzvalExclusionBox: PETZVAL_EXCLUSION_BOX_RULE }],
  MotionBlur: [MOTION_BLUR_PASS_RULES],
  Outline: [OUTLINE_RULES],
}

/** The rules of `tables` by field, the first table that holds a field giving its rule: the rule a
 *  maker's option and a write by name are held to (`fieldCheck.ts`) and the LLM kit's schema reads
 *  (`objectDefaults`). */
export function mergedRules(
  tables: readonly Readonly<Record<string, SettingRule>>[],
): Readonly<Record<string, SettingRule>> {
  const merged: Record<string, SettingRule> = {}
  for (const table of tables)
    for (const field of Object.keys(table)) merged[field] ??= table[field]!
  return merged
}
