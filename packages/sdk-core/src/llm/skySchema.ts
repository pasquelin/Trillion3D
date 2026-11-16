/**
 * The schema of the sky module's fields (`scene.sky`), part by part — the atmosphere, the sun,
 * the sky light, the height fog, the clouds, the backdrop's settings (its picture is a texture) —, each field by its name with its kind, default,
 * bounds or names and meaning: the one way the families of settings are published
 * (`ruleProperties`), every part declared by rule, so a field's kind is its rule's, never guessed
 * from its value. The meanings live in this folder, not in the parts: a bundle that never reads the
 * schema drops them.
 */
import type { JsonSchemaProperty } from './types.ts'
import { ruleProperties } from './settingProperties.ts'
import { ruleFormats, withUnits } from './schemaParts.ts'
import { SKY_UNITS } from './skyUnits.ts'
import { lightShaftProperties } from './lightShaftSchema.ts'
import { CLOUD_SHADOW_LIGHT_MEANINGS, SUN_LIGHT_MEANINGS } from './skySunMeanings.ts'
import { SKY_LIGHT_MEANINGS } from './skyLightMeanings.ts'
import { BACKDROP_MEANINGS } from './backdropMeanings.ts'
import { BACKDROP_RULES } from '../modules/sky/backdrop.ts'
import { CLOUD_MEANINGS } from './cloudMeanings.ts'
import { CLOUD_MATERIAL_MEANINGS } from './cloudMaterialMeanings.ts'
import {
  ATMOSPHERE_MEANINGS,
  FOG_CUBEMAP_MEANINGS,
  FOG_DIRECTIONAL_MEANINGS,
  FOG_SCREEN_SPACE_MEANINGS,
  FOG_SECOND_LAYER_MEANINGS,
  FOG_SKY_LIGHT_MEANINGS,
  HEIGHT_FOG_MEANINGS,
  OZONE_LAYER_MEANINGS,
  VOLUMETRIC_FOG_MEANINGS,
} from './atmosphereMeanings.ts'
import { SUN_LEVEL_FIELDS, SUN_LIGHT_RULES } from '../modules/sky/sunPart.ts'
import { CLOUD_SHADOW_LIGHT_RULES } from '../modules/sky/cloudShadow.ts'
import { LIGHT_SHAFT_LIGHT_RULES } from '../scene/light/lightShaftRules.ts'
import type { SettingRule } from '../contracts/settingRules.ts'
import { SKY_LIGHT_RULES } from '../modules/sky/skyLight.ts'
import { CLOUD_RULES } from '../modules/sky/clouds.ts'
import { CLOUD_MATERIAL_RULES } from '../modules/sky/cloudMaterial.ts'
import { ATMOSPHERE_RULES, OZONE_LAYER_RULES } from '../scene/core/atmosphere.ts'
import {
  FOG_DIRECTIONAL_RULES,
  FOG_SKY_LIGHT_RULES,
  HEIGHT_FOG_LEVEL,
  HEIGHT_FOG_RULES,
} from '../scene/core/fogHeight.ts'
import { SECOND_LAYER_RULES } from '../scene/core/fogSecond.ts'
import { FOG_CUBEMAP_RULES } from '../scene/core/fogCubemap.ts'
import { VOLUMETRIC_FOG_RULES } from '../scene/core/fogVolumetric.ts'
import { FOG_SCREEN_SPACE_RULES } from '../scene/core/fogScreenSpace.ts'

/** Rules by field. */
type Rules = Readonly<Record<string, SettingRule>>

/** The schema of the rules by field `rules` (`ruleProperties`), each colour and each linear
 *  quantity per channel marked what it is (`ruleFormats`). */
const ruled = <F extends string>(
  rules: Readonly<Record<F, SettingRule>>,
  meanings: Readonly<Record<F, string>>,
) => ruleFormats(rules, ruleProperties(rules, meanings))

/** A part's fields in the order of their meanings `meanings`: each its rule's schema (`ruled`), or,
 *  written as an object of its own, an object of the rules and meanings `parts` holds under its
 *  name. */
function partProperties<F extends string>(
  rules: Readonly<Record<F, SettingRule>>,
  meanings: Readonly<Record<NoInfer<F>, string>> & Readonly<Record<string, string>>,
  parts: Readonly<Record<string, readonly [Rules, Readonly<Record<string, string>>]>>,
): Record<string, JsonSchemaProperty> {
  const own: Record<string, JsonSchemaProperty> = ruled(rules, meanings)
  return Object.fromEntries(
    Object.entries(meanings).map(([field, description]) => {
      const part = parts[field]
      const property: JsonSchemaProperty = part
        ? { type: 'object', properties: ruled(...part), description }
        : own[field]!
      return [field, property]
    }),
  )
}

/** `fields`, each one `level` names at the value it gives: what the sky's level holds where its
 *  component's rule says otherwise. */
function atLevel(
  fields: Record<string, JsonSchemaProperty>,
  level: Readonly<Record<string, JsonSchemaProperty['default']>>,
): Record<string, JsonSchemaProperty> {
  for (const [field, value] of Object.entries(level))
    fields[field] = { ...fields[field], default: value }
  return fields
}

/** The sun's fields: its light's, its light shafts' and its cloud shadow's, the two switches the
 *  level turns on (`SUN_LEVEL_FIELDS`) at the level's value. */
const sunProperties = () =>
  atLevel(
    {
      ...ruled(SUN_LIGHT_RULES, SUN_LIGHT_MEANINGS),
      ...ruleFormats(LIGHT_SHAFT_LIGHT_RULES, lightShaftProperties()),
      ...ruled(CLOUD_SHADOW_LIGHT_RULES, CLOUD_SHADOW_LIGHT_MEANINGS),
    },
    SUN_LEVEL_FIELDS,
  )

/** The sky module's fields, part by part, each by its name: kind, default, bounds or names, and
 *  meaning; a colour a person picks marked `format: 'color'`, a coefficient or a scale per channel
 *  `format: 'linear-rgb'`, a number counted in a unit marked it (`unit`, `SKY_UNITS`). Built by a
 *  call marked pure: a bundle that never reads it drops it and its meanings. */
export const SKY_SCHEMA = /* @__PURE__ */ (() =>
  ({
    // Typed by the object itself, never a `Record` of the part names: each keeps its comment here.
    /** The atmosphere part's fields: the planet and its ground, the air's scattering and
     *  absorption that colour the sky and the light through it, and the ozone layer, an object of
     *  its own (`ozoneLayer`); lengths in kilometres but the ground's height and place, in metres,
     *  and angles in degrees. */
    atmosphere: withUnits(
      partProperties(ATMOSPHERE_RULES, ATMOSPHERE_MEANINGS, {
        ozoneLayer: [OZONE_LAYER_RULES, OZONE_LAYER_MEANINGS],
      }),
      SKY_UNITS.atmosphere,
    ),
    /** The sun part's fields: its directional light — its illuminance in lux, its colour or
     *  temperature, its disk's angle and its rotation in degrees, its shadows —, its light shafts
     *  and its cloud shadow map, their defaults the default level's sun's, which also turns on the
     *  shafts' occlusion and the shadows on the clouds (`SUN_LEVEL_FIELDS`). */
    sun: withUnits(sunProperties(), SKY_UNITS.sun),
    /** The sky light part's fields: the light the sky casts on the world, its source and capture,
     *  its colour below the horizon, its distance-field occlusion, the clouds' occlusion of it and
     *  what its ray-traced lighting reads. */
    skyLight: withUnits(ruled(SKY_LIGHT_RULES, SKY_LIGHT_MEANINGS), SKY_UNITS.skyLight),
    /** The height fog part's fields, with its sun lobe (`directional`), its second layer
     *  (`secondLayer`), its cubemap's settings (`cubemap`, its picture apart), its volume
     *  (`volumetric`), its screen-space scattering (`screenSpaceScattering`) and its sky light
     *  scattering (`skyLightScattering`) each an object of its own; their defaults are the default
     *  level's fog, denser and lower than the fog component's (`HEIGHT_FOG_LEVEL`), what a part that
     *  names no other law of fog draws. Heights and distances in metres. */
    heightFog: withUnits(
      atLevel(
        partProperties(HEIGHT_FOG_RULES, HEIGHT_FOG_MEANINGS, {
          directional: [FOG_DIRECTIONAL_RULES, FOG_DIRECTIONAL_MEANINGS],
          secondLayer: [SECOND_LAYER_RULES, FOG_SECOND_LAYER_MEANINGS],
          cubemap: [FOG_CUBEMAP_RULES, FOG_CUBEMAP_MEANINGS],
          volumetric: [VOLUMETRIC_FOG_RULES, VOLUMETRIC_FOG_MEANINGS],
          screenSpaceScattering: [FOG_SCREEN_SPACE_RULES, FOG_SCREEN_SPACE_MEANINGS],
          skyLightScattering: [FOG_SKY_LIGHT_RULES, FOG_SKY_LIGHT_MEANINGS],
        }),
        HEIGHT_FOG_LEVEL,
      ),
      SKY_UNITS.heightFog,
    ),
    /** The clouds part's fields: the layer, a shell round the planet ray marched from the eye —
     *  its altitude and thickness, how far and with how many samples it is traced —, and its
     *  cloud material; distances in kilometres. */
    clouds: withUnits(
      {
        ...ruled(CLOUD_RULES, CLOUD_MEANINGS),
        ...ruled(CLOUD_MATERIAL_RULES, CLOUD_MATERIAL_MEANINGS),
      },
      SKY_UNITS.clouds,
    ),
    /** The backdrop part's settings: what its picture's light is multiplied by, its turn about the
     *  up axis in degrees and whether it is shown; the picture itself, a texture, is no setting. */
    backdrop: withUnits(ruled(BACKDROP_RULES, BACKDROP_MEANINGS), SKY_UNITS.backdrop),
  }) as const)()
