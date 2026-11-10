/**
 * The rules each type's own code holds a number field to, by type (`FieldOwner`): the one table a
 * write by name refuses past (`fieldWrite.ts`) and the LLM kit's schema publishes the bounds of
 * (`OBJECT_DEFAULTS_SCHEMA.fields`, `scripts/build/shared-rules/objectMakers.ts`) — never a copy of
 * a bound, each the rule the engine itself reads.
 */
import type { SettingRule, SettingRules } from '../../contracts/settingRules.ts'
import { MATERIAL_TRANSLUCENT_SHADOW_RULES } from '../../contracts/translucentObjectShadowOptions.ts'
import type { FieldOwner } from './fieldTypes.ts'

/** Each type's rules, by field. */
export const FIELD_RANGES: Readonly<Record<FieldOwner, readonly SettingRules[]>> = {
  Material: [MATERIAL_TRANSLUCENT_SHADOW_RULES],
  Light: [],
  Mesh: [],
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
