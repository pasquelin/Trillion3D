/**
 * The schema of the world's settings registry, by the names `world.quality.levels()` gives them:
 * each setting with the family it belongs to, the quality group whose levels write it, the module
 * through which alone its family acts, if one, and its kind, default, bounds and meaning — a
 * family's settings as the explorer's options publish them (`EXPLORER_OPTIONS_SCHEMA`,
 * `ruleProperties`), each with its unit where it counts in one (`SETTING_FIELD_UNITS`), the three
 * the registry declares outside the families (`WORLD_SETTING_PLACES`) with their own. Built by a
 * call marked pure: a bundle that never reads the schema drops it.
 */
import type { JsonSchemaProperty } from './types.ts'
import { EXPLORER_OPTIONS_SCHEMA } from './explorerOptionsSchema.ts'
import { settingProperty } from './settingUnits.ts'
import { DEFAULT_TEMPORAL_AA_LEVEL, TEMPORAL_AA_LEVELS } from '../contracts/compilerAbi.ts'
import { MODULE_SETTING_FAMILIES } from '../modules/settingFamilies.ts'
import type { EngineModuleName } from '../modules/table.ts'
import {
  SETTING_FAMILIES,
  WORLD_SETTING_PLACES,
  type FamilyName,
  type FamilyTable,
  type SettingPlace,
} from '../runtime/settingFamilies.ts'

/** One setting of the registry: where it stands, and its schema. */
export interface WorldSettingSchema extends SettingPlace {
  /** The module through which alone its family acts (`MODULE_SETTING_FAMILIES`): while that module
   *  is off, the setting changes nothing, and an editor may hide it. None for a family that acts
   *  whatever module runs. */
  readonly module?: EngineModuleName
  /** Its kind, default, bounds or names, and meaning, as the explorer's options publish it, and
   *  the unit it is counted in (`unit`, `SETTING_FIELD_UNITS`) where it counts in one. */
  readonly property: JsonSchemaProperty
}

/** The schema of the three settings the registry declares outside the families: the geometric
 *  error and the bounce as the explorer's options publish them, the temporal anti-aliasing's
 *  level as the registry holds it — one of its levels, where the option also takes a switch. */
const ownProperties = (): Record<keyof typeof WORLD_SETTING_PLACES, JsonSchemaProperty> => ({
  pixelError: EXPLORER_OPTIONS_SCHEMA.properties.pixelError!,
  bounce: EXPLORER_OPTIONS_SCHEMA.properties.bounce!,
  antialiasing: {
    type: 'string',
    enum: TEMPORAL_AA_LEVELS,
    default: DEFAULT_TEMPORAL_AA_LEVEL,
    description: `The temporal anti-aliasing's level, as the world option temporalAntialiasing sets it: ${TEMPORAL_AA_LEVELS.join(', ')}; 'off' draws each pixel at its centre with no history. The edge smoothing's quality levels write it.`,
  },
})

/** Every setting of the world's registry by its name: its family, its quality group and its
 *  schema. */
export const WORLD_SETTINGS_SCHEMA: Readonly<Record<string, WorldSettingSchema>> =
  /* @__PURE__ */ (() => {
    const schema: Record<string, WorldSettingSchema> = {}
    for (const [family, { rules, group, groups }] of Object.entries(
      SETTING_FAMILIES as FamilyTable,
    )) {
      const byGroup: Readonly<Record<string, object>> = groups ?? { [group!]: rules }
      const owner: EngineModuleName | undefined =
        MODULE_SETTING_FAMILIES[family as keyof typeof MODULE_SETTING_FAMILIES]
      // A family that spreads over several groups (the sky's quality) places each rule in its own.
      for (const [named, own] of Object.entries(byGroup))
        for (const field of Object.keys(own))
          schema[field] = {
            family: family as FamilyName,
            group: named as SettingPlace['group'],
            ...(owner && { module: owner }),
            property: settingProperty(field),
          }
    }
    const own = ownProperties()
    for (const [name, place] of Object.entries(WORLD_SETTING_PLACES))
      schema[name] = { ...place, property: own[name as keyof typeof own] }
    return schema
  })()
