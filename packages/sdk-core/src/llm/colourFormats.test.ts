// A colour a person picks and a linear quantity per channel are two kinds of three numbers: the
// first is marked a colour (`format: 'color'`), its default displayable, 0 to 1 a channel; the
// second — a scattering coefficient, a luminance scale — `format: 'linear-rgb'` with its bounds on
// each channel, never a colour, which a picker of 8-bit sRGB channels would destroy. Every schema of
// the LLM kit, and the objects' defaults, hold to it.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as kit from './index.ts'
import { SKY_SCHEMA } from './skySchema.ts'
import { ruleFormats, ruleSchema } from './schemaParts.ts'
import { ruleProperties } from './settingProperties.ts'
import {
  atLeast,
  colourSetting,
  linearRgbSetting,
  resolveSetting,
  settingFits,
  settingTakes,
  vectorSetting,
} from '../contracts/settingRules.ts'
import type { JsonSchemaProperty } from './types.ts'

const MEANT = { tint: 'A tint.', scale: 'A scale.', weights: 'Weights.' }

/** Every property of `fields`, nested ones by their path, under `part`. */
const everyField = (
  fields: Record<string, JsonSchemaProperty>,
  at: string,
): [string, JsonSchemaProperty][] =>
  Object.entries(fields).flatMap(([name, field]) => [
    [`${at}${name}`, field] as [string, JsonSchemaProperty],
    ...everyField(field.properties ?? {}, `${at}${name}.`),
  ])
const SKY_FIELDS = Object.entries(SKY_SCHEMA).flatMap(([part, fields]) =>
  everyField(fields, `${part}.`),
)
/** The sky's fields of format `format`, by path. */
const formatted = (format: JsonSchemaProperty['format']) =>
  SKY_FIELDS.filter(([, field]) => field.format === format).map(([name]) => name)

test('a colour rule is a linear colour of three, a linear rule three quantities bounded per channel', () => {
  const tint = colourSetting('tint', [1, 0.5, 0])
  const scale = linearRgbSetting('scale', [0.0058, 0.0135, 0.0331], atLeast(0))
  assert.deepEqual(
    [tint.kind, tint.format, scale.kind, scale.format],
    ['vector', 'color', 'vector', 'linear-rgb'],
  )
  assert.deepEqual(resolveSetting(tint, [0, 0, 1]), [0, 0, 1])
  assert.throws(() => resolveSetting(tint, [0, 0] as never), /tint/)
  // A linear quantity takes any channel in its range, and refuses one past it, naming the field.
  assert.deepEqual(resolveSetting(scale, [0, 40, 1e6]), [0, 40, 1e6])
  assert.throws(() => resolveSetting(scale, [0.1, -0.001, 0.1]), /scale.*each of at least 0/)
  assert.equal(settingTakes(scale), 'an array of 3 finite numbers, each of at least 0')
  // A tool's parameters stay plain JSON Schema: the words say what it is, the items its bounds.
  const toolTint = ruleSchema(tint, 'A tint.')
  const toolScale = ruleSchema(scale, 'A scale.')
  assert.deepEqual([toolTint.format, toolScale.format], [undefined, undefined])
  assert.match(toolTint.description, /linear RGB colour/)
  assert.match(toolScale.description, /never a colour/)
  assert.equal(toolScale.items!.minimum, 0)
  // A colour has no channel below 0, as the runtime checks it: the schema and the rule say so too.
  assert.equal(toolTint.items!.minimum, 0)
  assert.equal(settingFits(tint, [-5, 0, 0]), false)
  assert.equal(settingFits(tint, [4, 0, 0]), true)
  assert.throws(() => resolveSetting(tint, [0, -0.1, 0]), /tint.*each of at least 0/)
  const weights = vectorSetting('weights', [1, 2, 3])
  const rules = { tint, scale, weights }
  const marked = ruleFormats(rules, ruleProperties(rules, MEANT))
  assert.deepEqual(
    [marked.tint!.format, marked.scale!.format, marked.weights!.format],
    ['color', 'linear-rgb', undefined],
  )
  assert.deepEqual(marked.tint!.default, [1, 0.5, 0])
  assert.deepEqual(marked.scale!.default, [0.0058, 0.0135, 0.0331])
})

test('the sky’s colours are the ones a person picks, each 0 to 1; its coefficients and scales never are', () => {
  assert.deepEqual(formatted('color').sort(), [
    'atmosphere.groundAlbedo',
    'clouds.albedo',
    'clouds.groundAlbedo',
    'clouds.stormAlbedo',
    'heightFog.color',
    'heightFog.directional.color',
    'heightFog.volumetric.particleColor',
    'skyLight.color',
    'skyLight.lowerHemisphereColor',
    'skyLight.occlusionTint',
    'sun.color',
    'sun.shaftBloomTint',
    'sun.sunDiskTint',
  ])
  assert.deepEqual(formatted('linear-rgb').sort(), [
    'atmosphere.mieAbsorption',
    'atmosphere.mieScattering',
    'atmosphere.ozoneAbsorption',
    'atmosphere.rayleighScattering',
    'atmosphere.skyAndAerialPerspectiveLuminanceFactor',
    'atmosphere.skyLuminanceFactor',
    'heightFog.cubemap.tint',
    'heightFog.skyContribution',
    'heightFog.volumetric.glow',
    'sun.cloudScatteredLuminanceScale',
  ])
  for (const [name, field] of SKY_FIELDS) {
    const value = field.default as readonly number[]
    if (field.format === 'color')
      assert.ok(
        value.length === 3 && value.every((c) => c >= 0 && c <= 1),
        `${name}: a colour's default is displayable, 0 to 1 a channel, not ${value}`,
      )
    if (field.format === 'linear-rgb') {
      const { minimum = -Infinity, maximum = Infinity } = field.items!
      assert.notEqual(field.items!.minimum, undefined, `${name} is bounded per channel`)
      assert.ok(
        value.length === 3 && value.every((c) => c >= minimum && c <= maximum),
        `${name}: its default is within its channels' bounds`,
      )
    }
  }
})

/** Every node of `value` that names a `format`, by its path: a schema's property, an item, a row. */
function formats(value: unknown, at: string): [string, { format: string; default?: unknown }][] {
  if (Array.isArray(value)) return value.flatMap((item, i) => formats(item, `${at}[${i}]`))
  if (typeof value !== 'object' || value === null) return []
  const own = value as Record<string, unknown>
  const here: [string, { format: string; default?: unknown }][] =
    typeof own.format === 'string' ? [[at, own as { format: string }]] : []
  return [...here, ...Object.entries(own).flatMap(([key, held]) => formats(held, `${at}.${key}`))]
}

test('every colour of the kit and of the objects’ defaults is displayable; the particles’ factors are no colours', () => {
  const found = Object.entries(kit).flatMap(([name, value]) => formats(value, name))
  assert.ok(found.length > 20, 'the kit’s formats are read')
  for (const [path, node] of found) {
    assert.ok(['color', 'linear-rgb'].includes(node.format), `${path}: ${node.format}`)
    const value = node.default as readonly number[] | undefined
    if (node.format === 'color' && value !== undefined)
      assert.ok(
        [3, 4].includes(value.length) && value.every((c) => c >= 0 && c <= 1),
        `${path}: a colour's default is displayable, 0 to 1 a channel, not ${value}`,
      )
  }
  const particles = (format: string) =>
    found
      .filter(
        ([path, node]) => path.startsWith('PARTICLE_EMITTER_SCHEMA') && node.format === format,
      )
      .map(([path]) => path.replace(/^PARTICLE_EMITTER_SCHEMA\.properties\./, ''))
  assert.deepEqual(particles('color'), ['color.anyOf[0]', 'color.anyOf[1].items'])
  assert.deepEqual(particles('linear-rgb'), ['fade', 'colorOverLife.items.properties.color'])
})
