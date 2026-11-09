/**
 * The schema of the sky module's fields (`scene.sky`), part by part — the atmosphere, the sun,
 * the sky light, the height fog, the clouds —, each field by its name with its kind, default,
 * bounds or names and meaning: the one way the families of settings are published
 * (`ruleProperties`), here for the parts declared by rule, and its twin for the two declared by
 * their defaults. The meanings live in this folder, not in the parts: a bundle that never reads the
 * schema drops them.
 */
import type { JsonSchemaProperty } from './types.ts'
import { ruleProperties } from './settingProperties.ts'
import { colourFormat } from './schemaParts.ts'
import { lightShaftProperties } from './lightShaftSchema.ts'
import { CLOUD_SHADOW_LIGHT_MEANINGS, SUN_LIGHT_MEANINGS } from './skySunMeanings.ts'
import { SKY_LIGHT_MEANINGS } from './skyLightMeanings.ts'
import { CLOUD_MEANINGS } from './cloudMeanings.ts'
import { CLOUD_MATERIAL_MEANINGS } from './cloudMaterialMeanings.ts'
import {
  ATMOSPHERE_MEANINGS,
  FOG_DIRECTIONAL_MEANINGS,
  FOG_SKY_LIGHT_MEANINGS,
  HEIGHT_FOG_MEANINGS,
  OZONE_LAYER_MEANINGS,
} from './atmosphereMeanings.ts'
import { SUN_LEVEL_FIELDS, SUN_LIGHT_RULES } from '../modules/sky/sunPart.ts'
import { CLOUD_SHADOW_LIGHT_RULES } from '../modules/sky/cloudShadow.ts'
import { LIGHT_SHAFT_LIGHT_RULES } from '../modules/sky/lightShafts.ts'
import type { SettingRule } from '../contracts/settingRules.ts'
import { SKY_LIGHT_RULES } from '../modules/sky/skyLight.ts'
import { CLOUD_RULES } from '../modules/sky/clouds.ts'
import { CLOUD_MATERIAL_RULES } from '../modules/sky/cloudMaterial.ts'
import { ATMOSPHERE_DEFAULTS } from '../scene/core/atmosphere.ts'
import { HEIGHT_FOG_DEFAULTS } from '../scene/core/fogHeight.ts'

/** The meanings of a field written as an object of its own, by the field. */
type PartMeanings = Readonly<Record<string, Readonly<Record<string, string>>>>

/** The field of default `value` meaning `description`: a switch, a number, a word, a list of
 *  numbers — of three, a linear colour (`LinearRgb`, the only three-number fields of the two
 *  parts declared by their defaults) — or an object whose fields `parts` give the meanings of. */
function valueProperty(
  value: unknown,
  description: string,
  parts?: Readonly<Record<string, string>>,
): JsonSchemaProperty {
  if (typeof value === 'boolean') return { type: 'boolean', default: value, description }
  if (typeof value === 'number') return { type: 'number', default: value, description }
  if (typeof value === 'string') return { type: 'string', default: value, description }
  if (Array.isArray(value)) {
    const colour = value.length === 3
    return {
      type: 'array',
      ...(colour ? { format: 'color' as const } : {}),
      items: { type: 'number', description: colour ? 'A linear channel.' : 'One component.' },
      minItems: value.length,
      maxItems: value.length,
      default: value as readonly number[],
      description,
    }
  }
  return { type: 'object', properties: valueProperties(value as object, parts ?? {}), description }
}

/** The fields `meanings` name of the defaults `defaults`, each a property (`valueProperty`); a
 *  field written as an object takes the meanings `parts` holds under its name. */
function valueProperties(
  defaults: object,
  meanings: Readonly<Record<string, string>>,
  parts: PartMeanings = {},
): Record<string, JsonSchemaProperty> {
  const held = defaults as Readonly<Record<string, unknown>>
  return Object.fromEntries(
    Object.entries(meanings).map(([field, description]) => [
      field,
      valueProperty(held[field], description, parts[field]),
    ]),
  )
}

/** The schema of the rules by field `rules` (`ruleProperties`), each colour marked one
 *  (`colourFormat`). */
const ruled = <F extends string>(
  rules: Readonly<Record<F, SettingRule>>,
  meanings: Readonly<Record<F, string>>,
) => colourFormat(rules, ruleProperties(rules, meanings))

/** The sun's fields: its light's, its light shafts' and its cloud shadow's, the two switches the
 *  level turns on (`SUN_LEVEL_FIELDS`) at the level's value. */
function sunProperties(): Record<string, JsonSchemaProperty> {
  const sun: Record<string, JsonSchemaProperty> = {
    ...ruled(SUN_LIGHT_RULES, SUN_LIGHT_MEANINGS),
    ...colourFormat(LIGHT_SHAFT_LIGHT_RULES, lightShaftProperties()),
    ...ruled(CLOUD_SHADOW_LIGHT_RULES, CLOUD_SHADOW_LIGHT_MEANINGS),
  }
  for (const [field, value] of Object.entries(SUN_LEVEL_FIELDS))
    sun[field] = { ...sun[field], default: value }
  return sun
}

/** The sky module's fields, part by part, each by its name: kind, default, bounds or names, and
 *  meaning; a linear colour marked `format: 'color'`. Built by a call marked pure: a bundle that
 *  never reads it drops it and its meanings. */
export const SKY_SCHEMA: Readonly<
  Record<
    'atmosphere' | 'sun' | 'skyLight' | 'heightFog' | 'clouds',
    Record<string, JsonSchemaProperty>
  >
> = /* @__PURE__ */ (() => ({
  atmosphere: valueProperties(ATMOSPHERE_DEFAULTS, ATMOSPHERE_MEANINGS, {
    ozoneLayer: OZONE_LAYER_MEANINGS,
  }),
  sun: sunProperties(),
  skyLight: ruled(SKY_LIGHT_RULES, SKY_LIGHT_MEANINGS),
  heightFog: valueProperties(HEIGHT_FOG_DEFAULTS, HEIGHT_FOG_MEANINGS, {
    directional: FOG_DIRECTIONAL_MEANINGS,
    skyLightScattering: FOG_SKY_LIGHT_MEANINGS,
  }),
  clouds: {
    ...ruled(CLOUD_RULES, CLOUD_MEANINGS),
    ...ruled(CLOUD_MATERIAL_RULES, CLOUD_MATERIAL_MEANINGS),
  },
}))()
