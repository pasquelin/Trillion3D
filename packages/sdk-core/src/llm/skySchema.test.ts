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
import {
  ATMOSPHERE_RULES,
  OZONE_LAYER_RULES,
  validateSceneAtmosphere,
} from '../scene/core/atmosphere.ts'
import {
  FOG_DIRECTIONAL_RULES,
  FOG_SKY_LIGHT_RULES,
  HEIGHT_FOG_DEFAULTS,
  HEIGHT_FOG_RULES,
  heightFogOf,
  type SceneHeightFog,
} from '../scene/core/fogHeight.ts'
import { validateSceneFog } from '../scene/core/fog.ts'
import { resolveSky, SKY_MODULE } from '../modules/sky/descriptor.ts'
import { DEFAULT_SKY_QUALITY } from '../modules/sky/quality.ts'
import { mergeModuleParts, resolveModuleOption } from '../modules/descriptor.ts'
import type { JsonSchemaProperty } from './types.ts'

const RULED = {
  sun: [SUN_LIGHT_RULES, LIGHT_SHAFT_LIGHT_RULES, CLOUD_SHADOW_LIGHT_RULES],
  skyLight: [SKY_LIGHT_RULES],
  clouds: [CLOUD_RULES, CLOUD_MATERIAL_RULES],
} as const

const MEANT = { tint: 'A tint.', weights: 'Weights.' }

/** The atmosphere of a scene that names none of its fields: every default. */
const ATMOSPHERE_DEFAULTS = validateSceneAtmosphere(true)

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

test('the height fog’s published defaults are the fog the sky module draws for a part naming none', () => {
  // A form that writes a field's published default back as its reset changes nothing: the level's
  // denser, lower fog, not the component's.
  const parts = mergeModuleParts(SKY_MODULE, [
    resolveModuleOption(SKY_MODULE, { heightFog: true }) as never,
  ])
  const fog = heightFogOf(resolveSky(parts, DEFAULT_SKY_QUALITY).fog as SceneHeightFog)
  for (const [name, field] of everyField(SKY_SCHEMA.heightFog)) {
    const drawn = name.split('.').reduce<unknown>((at, key) => (at as never)[key], fog)
    if (field.type !== 'object') assert.deepEqual(field.default, drawn, name)
  }
  assert.deepEqual([fog.baseDensity, fog.baseHeight], [0.00436, -68.5], 'the level’s')
})

/** The atmosphere's and the height fog's rules, each with the check of a part naming `value` for
 *  its field, the nested ones under their object. */
const CHECKED: [Record<string, SettingRule>, (field: string, value: unknown) => unknown][] = [
  [ATMOSPHERE_RULES, (field, value) => validateSceneAtmosphere({ [field]: value })],
  [
    OZONE_LAYER_RULES,
    (field, value) => validateSceneAtmosphere({ ozoneLayer: { [field]: value } } as never),
  ],
  [HEIGHT_FOG_RULES, (field, value) => validateSceneFog({ [field]: value })],
  [FOG_DIRECTIONAL_RULES, (field, value) => validateSceneFog({ directional: { [field]: value } })],
  [
    FOG_SKY_LIGHT_RULES,
    (field, value) => validateSceneFog({ skyLightScattering: { [field]: value } }),
  ],
]
/** The rules narrower than their part: the anisotropy's open (−1, 1) is held to ±0.999. */
const NARROWER = new Set(['mieAnisotropy'])
/** The farthest a range's end may be and still be one the part names. */
const FAR = 1e300

test('what a rule of the atmosphere or the fog takes, the part takes; past its range it is refused', () => {
  for (const [rules, check] of CHECKED)
    for (const [field, rule] of Object.entries(rules)) {
      const takes = (value: unknown) => assert.doesNotThrow(() => check(field, value), field)
      const refuses = (value: unknown) => assert.throws(() => check(field, value), field)
      takes(rule.default)
      if (rule.kind === 'flag') refuses(1)
      if (rule.kind === 'vector') refuses([...rule.default, 0])
      if (rule.kind !== 'float' && rule.kind !== 'int') continue
      const [low, high] = rule.range
      if (low > -FAR) takes(rule.above ? low + 1e-6 : low)
      if (high < FAR) takes(high)
      if (NARROWER.has(field)) continue
      if (low > -FAR) refuses(rule.above ? low : low - 1e-3)
      if (high < FAR) refuses(high + 1e-3)
    }
  // Every field of the two parts has its rule's default: the rules are the defaults' one source.
  for (const [name, field] of everyField({ ...SKY_SCHEMA.atmosphere, ...SKY_SCHEMA.heightFog }))
    if (field.type !== 'object') assert.notEqual(field.default, undefined, name)
  assert.deepEqual(
    SKY_SCHEMA.heightFog.skyContribution!.default,
    HEIGHT_FOG_DEFAULTS.skyContribution,
  )
  assert.deepEqual(
    SKY_SCHEMA.atmosphere.groundPosition!.default,
    ATMOSPHERE_DEFAULTS.groundPosition,
  )
})

test('the atmosphere’s and the fog’s rules give the reference’s defaults: an Earth-like planet, the fog component’s', () => {
  assert.deepEqual(ATMOSPHERE_DEFAULTS, {
    planetRadius: 6360,
    height: 60,
    groundHeight: 0,
    groundPosition: [0, 0],
    groundAlbedo: [0.402, 0.402, 0.402],
    rayleighScattering: [0.005802, 0.013558, 0.0331],
    rayleighScaleHeight: 8,
    mieScattering: [0.003996, 0.003996, 0.003996],
    mieAbsorption: [0.000444, 0.000444, 0.000444],
    mieAnisotropy: 0.8,
    mieScaleHeight: 1.2,
    ozoneAbsorption: [0.00065, 0.001881, 0.000085],
    ozoneLayer: { altitude: 25, width: 15, peak: 1 },
    multiScatteringFactor: 1,
    skyLuminanceFactor: [1, 1, 1],
    skyAndAerialPerspectiveLuminanceFactor: [1, 1, 1],
    aerialPerspectiveDistanceScale: 1,
    aerialPerspectiveStartDepth: 0.1,
    heightFogContribution: 1,
    minSunElevation: -90,
    sampleCountScale: 1,
    inMainView: true,
    holdout: false,
  })
  const { second, ...fog } = HEIGHT_FOG_DEFAULTS
  assert.equal(second.baseDensity, 0, 'no second layer')
  assert.deepEqual(fog, {
    color: [0, 0, 0],
    baseDensity: 0.002,
    falloff: 0.02,
    baseHeight: 0,
    maxOpacity: 1,
    startDistance: 0,
    cutoffDistance: 0,
    directional: { exponent: 4, startDistance: 100, color: [0, 0, 0] },
    skyContribution: [1, 1, 1],
    horizontalLimit: 0,
    inMainView: true,
    inSkyCapture: true,
    inReflectionCaptures: true,
    holdout: false,
    skyLightScattering: { strength: 0, roughness: 0.15 },
  })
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
