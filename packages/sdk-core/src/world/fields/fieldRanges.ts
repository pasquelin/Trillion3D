/**
 * The rules each type's own code holds a number field to, by type (`FieldOwner`): the one table a
 * write by name refuses past (`fieldWrite.ts`) and the LLM kit's schema publishes the bounds of
 * (`OBJECT_DEFAULTS_SCHEMA.fields`, `scripts/build/shared-rules/objectMakers.ts`) — never a copy of
 * a bound, each the rule the engine itself reads.
 */
import {
  positiveSetting,
  type SettingRule,
  type SettingRules,
} from '../../contracts/settingRules.ts'
import { MATERIAL_RULES } from '../material/material.ts'
import { OBJECT_CAPSULE_SHADOW_RULES } from '../../contracts/capsuleShadowOptions.ts'
import { LIGHT_SHADOW_RULES } from '../../contracts/lightShadowOptions.ts'
import { LIGHT_CONTACT_SHADOW_RULES } from '../../contracts/lightContactShadowOptions.ts'
import { LIGHT_SHAFT_LIGHT_RULES } from '../../modules/sky/lightShafts.ts'
import { CLOUD_SHADOW_LIGHT_RULES } from '../../modules/sky/cloudShadow.ts'
import { LIGHT_NUMBER_RULES } from '../../scene/light/lightNumberRules.ts'
import { LIGHT_FUNCTION_RULES } from '../../scene/light/lightFunction.ts'
import { BARN_DOOR_RULES } from '../../scene/light/lightBarnDoor.ts'
import { LIGHT_PROFILE_RULES } from '../../scene/light/lightProfile.ts'
import { OBJECT_SWITCH_RULES } from '../object/offsetSwitches.ts'
import type { FieldOwner } from './fieldTypes.ts'

/** A node's own: its switches' and its capsule shadow's (`offsetSwitches.ts`). */
const NODE = [OBJECT_SWITCH_RULES, OBJECT_CAPSULE_SHADOW_RULES]

/** A light's own numbers' rules: its validation's (`LIGHT_NUMBER_RULES`) but for its cones, which
 *  the light takes as it records them (`lightRecord.ts`) — an outer one any above 0, one past a
 *  right angle the widest; an inner one any number, held from 0 to the widest —: one rule, the
 *  member's, what a write by name takes and the LLM kit publishes. */
const LIGHT_OWN = /* @__PURE__ */ (() => {
  const { outerConeAngle, innerConeAngle: _inner, ...rest } = LIGHT_NUMBER_RULES
  return { ...rest, outerConeAngle: positiveSetting('outerConeAngle', outerConeAngle.default) }
})()

/** Each type's rules, by field: a material's its member holds its numbers to (`MATERIAL_RULES`); a
 *  light's own first (`LIGHT_OWN`, and its groups'), then a node's. */
export const FIELD_RANGES: Readonly<Record<FieldOwner, readonly SettingRules[]>> = {
  Material: [MATERIAL_RULES],
  Light: [
    LIGHT_OWN,
    LIGHT_FUNCTION_RULES,
    BARN_DOOR_RULES,
    LIGHT_PROFILE_RULES,
    LIGHT_SHADOW_RULES,
    LIGHT_CONTACT_SHADOW_RULES,
    LIGHT_SHAFT_LIGHT_RULES,
    CLOUD_SHADOW_LIGHT_RULES,
    ...NODE,
  ],
  Mesh: NODE,
}

/** The rules of `tables` by field, the first table that holds a field giving its rule: the rule a
 *  write by name holds a field to (`fieldWrite.ts`) and the LLM kit's schema reads (`objectDefaults`). */
export function mergedRules(
  tables: readonly Readonly<Record<string, SettingRule>>[],
): Readonly<Record<string, SettingRule>> {
  const merged: Record<string, SettingRule> = {}
  for (const table of tables)
    for (const field of Object.keys(table)) merged[field] ??= table[field]!
  return merged
}
