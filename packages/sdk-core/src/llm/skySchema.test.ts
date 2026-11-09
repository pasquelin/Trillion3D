// The sky module's schema names every field of every part with a meaning and the part's own
// default, and marks a linear colour as one; a colour rule says so in any schema it is read into.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SKY_SCHEMA } from './skySchema.ts'
import { colourFormat, ruleSchema } from './schemaParts.ts'
import { ruleProperties } from './settingProperties.ts'
import {
  colourSetting,
  resolveSetting,
  vectorSetting,
  type SettingRule,
} from '../contracts/settingRules.ts'
import { SUN_LIGHT_RULES } from '../modules/sky/sunPart.ts'
import { LIGHT_SHAFT_LIGHT_RULES } from '../modules/sky/lightShafts.ts'
import { CLOUD_SHADOW_LIGHT_RULES } from '../modules/sky/cloudShadow.ts'
import { SKY_LIGHT_RULES } from '../modules/sky/skyLight.ts'
import { CLOUD_RULES } from '../modules/sky/clouds.ts'
import { CLOUD_MATERIAL_RULES } from '../modules/sky/cloudMaterial.ts'
import { ATMOSPHERE_DEFAULTS } from '../scene/core/atmosphere.ts'
import { HEIGHT_FOG_DEFAULTS } from '../scene/core/fogHeight.ts'
import type { JsonSchemaProperty } from './types.ts'

const RULED = {
  sun: [SUN_LIGHT_RULES, LIGHT_SHAFT_LIGHT_RULES, CLOUD_SHADOW_LIGHT_RULES],
  skyLight: [SKY_LIGHT_RULES],
  clouds: [CLOUD_RULES, CLOUD_MATERIAL_RULES],
} as const

const MEANT = { tint: 'A tint.', weights: 'Weights.' }

/** Every property of `fields`, nested ones by their path. */
const everyField = (
  fields: Record<string, JsonSchemaProperty>,
  at = '',
): [string, JsonSchemaProperty][] =>
  Object.entries(fields).flatMap(([name, field]) => [
    [`${at}${name}`, field] as [string, JsonSchemaProperty],
    ...everyField(field.properties ?? {}, `${at}${name}.`),
  ])

test('a colour rule is a linear vector of three, and a schema marks it a colour', () => {
  const tint = colourSetting('tint', [1, 0.5, 0])
  assert.equal(tint.kind, 'vector')
  assert.equal(tint.colour, 'linear')
  assert.deepEqual(resolveSetting(tint, [0, 0, 1]), [0, 0, 1])
  assert.throws(() => resolveSetting(tint, [0, 0] as never), /tint/)
  const schema = ruleSchema(tint, 'A tint.')
  // A tool's parameters stay plain JSON Schema: the words say it, a form's schema marks it.
  assert.equal(schema.format, undefined)
  assert.equal(schema.minItems, 3)
  assert.match(schema.description, /linear RGB colour/)
  const weights = vectorSetting('weights', [1, 2, 3])
  const marked = colourFormat({ tint, weights }, ruleProperties({ tint, weights }, MEANT))
  assert.equal(marked.tint!.format, 'color')
  assert.deepEqual(marked.tint!.default, [1, 0.5, 0])
  assert.equal(marked.weights!.format, undefined)
})

test('every field of every sky part has a meaning, its kind and the part’s default', () => {
  for (const [part, fields] of Object.entries(SKY_SCHEMA))
    for (const [name, field] of everyField(fields)) {
      assert.ok(field.description.length > 8, `${part}.${name} has a meaning`)
      if (field.type !== 'object') assert.notEqual(field.default, undefined, `${part}.${name}`)
    }
  for (const [part, tables] of Object.entries(RULED)) {
    const rules: Record<string, SettingRule> = Object.assign({}, ...tables)
    assert.deepEqual(
      Object.keys(SKY_SCHEMA[part as keyof typeof RULED]).sort(),
      Object.keys(rules).sort(),
    )
  }
  // The level's sun turns on what the light component leaves off.
  assert.equal(SKY_SCHEMA.sun.shaftOcclusion!.default, true)
  assert.equal(SKY_SCHEMA.sun.shadowsClouds!.default, true)
  assert.equal(SKY_SCHEMA.sun.intensity!.default, SUN_LIGHT_RULES.intensity.default)
  assert.equal(SKY_SCHEMA.atmosphere.planetRadius!.default, ATMOSPHERE_DEFAULTS.planetRadius)
  assert.equal(
    SKY_SCHEMA.atmosphere.ozoneLayer!.properties!.peak!.default,
    ATMOSPHERE_DEFAULTS.ozoneLayer.peak,
  )
  assert.equal(SKY_SCHEMA.heightFog.falloff!.default, HEIGHT_FOG_DEFAULTS.falloff)
  assert.equal(
    SKY_SCHEMA.heightFog.directional!.properties!.exponent!.default,
    HEIGHT_FOG_DEFAULTS.directional.exponent,
  )
})

test('the sky’s colours are marked colours, and nothing else is', () => {
  const colours = Object.entries(SKY_SCHEMA).flatMap(([part, fields]) =>
    everyField(fields)
      .filter(([, field]) => field.format === 'color')
      .map(([name]) => `${part}.${name}`),
  )
  assert.deepEqual(colours.sort(), [
    'atmosphere.groundAlbedo',
    'atmosphere.mieAbsorption',
    'atmosphere.mieScattering',
    'atmosphere.ozoneAbsorption',
    'atmosphere.rayleighScattering',
    'atmosphere.skyAndAerialPerspectiveLuminanceFactor',
    'atmosphere.skyLuminanceFactor',
    'clouds.albedo',
    'clouds.groundAlbedo',
    'clouds.stormAlbedo',
    'heightFog.color',
    'heightFog.directional.color',
    'heightFog.skyContribution',
    'skyLight.color',
    'skyLight.lowerHemisphereColor',
    'skyLight.occlusionTint',
    'sun.cloudScatteredLuminanceScale',
    'sun.color',
    'sun.shaftBloomTint',
    'sun.sunDiskTint',
  ])
})
