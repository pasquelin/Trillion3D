// Every bound the LLM kit publishes of an object's numbers (`OBJECT_DEFAULTS_SCHEMA.fields`) is one
// the engine's own checks hold: a light's validation (`validateSceneLight`) or a node's switch takes
// a value at each bound, or just inside an open one, and refuses one just past it
// (`object-bounds.fixture.ts`) — the bounds read from the rules those checks read (`FIELD_RANGES`),
// never a copy of them. A material's are its declared rules', which its write by name refuses past;
// an effect pass's the ones its members resolve each write by, a list's numbers each. A world's
// physics, clock and listener are `world-bounds.test.ts`'.
import test from 'node:test'
import assert from 'node:assert/strict'
import { OBJECT_DEFAULTS_SCHEMA } from '../../packages/sdk-core/src/llm/objectDefaultsSchema.ts'
import type { ObjectFieldSchema } from '../../packages/sdk-core/src/llm/types.ts'
import type { SceneLight } from '../../packages/sdk-core/src/scene/light/contracts.ts'
import { validateSceneLight } from '../../packages/sdk-core/src/scene/light/validate.ts'
import { LIGHT_NUMBER_RULES } from '../../packages/sdk-core/src/scene/light/lightNumberRules.ts'
import { OBJECT_SWITCH_RULES } from '../../packages/sdk-core/src/contracts/objectAbi.ts'
import { OBJECT_BODY_SHADOW_RULES } from '../../packages/sdk-core/src/contracts/bodyShadowOptions.ts'
import { light } from '../../packages/sdk-core/src/world/light/light.ts'
import { Mesh } from '../../packages/sdk-core/src/world/object/mesh.ts'
import { geometry } from '../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../packages/sdk-core/src/world/material/index.ts'
import { resolveVolumeMaterial } from '../../packages/sdk-core/src/contracts/volumeMaterial.ts'
import { fields } from '../../packages/sdk-browser/src/api/fieldsFamily.ts'
import { FIELD_RANGES, mergedRules } from '../../packages/sdk-core/src/world/fields/fieldRanges.ts'
import {
  bounded,
  passes,
  PASSES,
  numberOf,
  probes,
  switchTakes,
  wrongProbes,
  type Bounded,
} from './object-bounds.fixture.ts'

/** The lights a field of the record is tried on, each whole as the validation takes it: a field is
 *  checked on the first that takes a value inside its bounds. */
const BASE = { id: 'l', color: [1, 1, 1], intensity: 1, castsShadow: false }
const AT = { position: [0, 0, 0], range: 10 }
const LIGHTS = [
  { ...BASE, kind: 'directional', direction: [0, -1, 0] },
  { ...BASE, ...AT, kind: 'point' },
  { ...BASE, ...AT, kind: 'spot', direction: [0, -1, 0], outerConeAngle: 1 },
  { ...BASE, ...AT, kind: 'rect', direction: [0, 0, -1], right: [1, 0, 0], size: [1, 1] },
].flatMap((one) => [
  one,
  { ...one, lightPattern: 'm' },
  { ...one, iesProfile: 'p', emitterAxis: [1, 0, 0] },
]) as unknown as SceneLight[]

/** `field` written `value` into `record`: a rectangle's sides are its `size`. */
const written = (record: SceneLight, field: string, value: number): SceneLight =>
  field === 'width' || field === 'height'
    ? { ...record, size: field === 'width' ? [value, 1] : [1, value] }
    : ({ ...record, [field]: value } as SceneLight)

/** Whether the light's validation takes `value` for `field`, on the first light that takes `inside`. */
function lightTakes(field: string, inside: number) {
  const base = LIGHTS.find((one) => passes(() => validateSceneLight(written(one, field, inside))))
  assert.ok(base, `${field}: no light takes ${inside}`)
  return (value: number) => passes(() => validateSceneLight(written(base, field, value)))
}

/** A value inside `schema`'s bounds. */
const insideOf = (schema: ObjectFieldSchema) => {
  const low = schema.minimum ?? schema.exclusiveMinimum
  const high = schema.maximum ?? schema.exclusiveMaximum
  const middle = low !== undefined && high !== undefined ? (low + high) / 2 : (low ?? high!) + 1
  return schema.type === 'integer' ? Math.ceil(middle) : middle
}

/** A node's switches that are numbers: what a light's record does not carry. */
const NODE_SWITCHES = new Set<string>(
  [...Object.values(OBJECT_SWITCH_RULES), ...Object.values(OBJECT_BODY_SHADOW_RULES)].flatMap(
    (rule) => (rule.kind === 'int' || rule.kind === 'float' ? [rule.field] : []),
  ),
)

test('a light’s published bounds are the ones its validation and its switches hold it to', () => {
  const lightTaken = (field: string, schema: ObjectFieldSchema) =>
    NODE_SWITCHES.has(field) && !(field in LIGHT_NUMBER_RULES)
      ? switchTakes(() => light.point(), field)
      : lightTakes(field, insideOf(schema))
  assert.ok(bounded('Light').length >= 40, 'every number a light’s checks bound')
  assert.deepEqual(wrongProbes('Light', lightTaken), [])
})

test('a mesh’s published bounds are the ones its switches hold it to', () => {
  const mesh = () => new Mesh(geometry.box(1, 1, 1), material.meshStandard())
  assert.deepEqual(
    bounded('Mesh')
      .map(([field]) => field)
      .sort(),
    [...NODE_SWITCHES].sort(),
  )
  assert.deepEqual(
    wrongProbes('Mesh', (field) => switchTakes(mesh, field)),
    [],
  )
})

test('a material’s published bounds are the ones its members and a volume’s outputs hold it to', () => {
  const ruled = bounded('Material')
  assert.ok(ruled.some(([field]) => field === 'translucentShadowDensityScale'))
  // Written through a fresh volume material's member: the material's own check.
  const takes = (field: string) => switchTakes(() => material.volume(), field)
  assert.deepEqual(wrongProbes('Material', takes), [])
  // A volume's extinction, as what it draws resolves it (`volumeOutputs`) from any source.
  const [, extinction] = ruled.find(([field]) => field === 'extinction')!
  for (const [value, takes] of probes(extinction))
    assert.equal(
      passes(() => resolveVolumeMaterial({ extinction: value })),
      takes,
      `${value}`,
    )
})

test('a light’s cone by name is its member’s: one past a right angle taken, as its record clamps it, published so', async () => {
  const byName = await fields()
  const spot = light.spot()
  byName.set(spot, 'outerConeAngle', 2)
  byName.set(spot, 'innerConeAngle', -0.1)
  assert.deepEqual([spot.outerConeAngle, spot.innerConeAngle], [2, -0.1])
  assert.throws(
    () => byName.set(spot, 'outerConeAngle', 0),
    /light\.outerConeAngle/,
    'no cone at all',
  )
  const { outerConeAngle, innerConeAngle } = OBJECT_DEFAULTS_SCHEMA.fields.Light
  assert.deepEqual(
    [outerConeAngle?.exclusiveMinimum, outerConeAngle?.exclusiveMaximum, innerConeAngle?.minimum],
    [0, undefined, undefined],
  )
})

test('each effect pass’s published bounds are the ones its members hold it to, a list’s each of its numbers', () => {
  for (const [type, make] of Object.entries(PASSES) as [keyof typeof PASSES, () => object][]) {
    assert.deepEqual(
      wrongProbes(type, (field) => switchTakes(make, field)),
      [],
    )
    // Every field of a number its rules bound is published bounded, read off the one table of
    // them (the box's width and height are its options', the pass's field the pair).
    const ruled = Object.values(mergedRules(FIELD_RANGES[type])).flatMap((rule) =>
      (rule.kind === 'int' || rule.kind === 'float') &&
      rule.field in OBJECT_DEFAULTS_SCHEMA.fields[type]
        ? [rule.field]
        : [],
    )
    assert.deepEqual(
      bounded(type)
        .map(([field]) => field)
        .sort(),
      ruled.sort(),
      type,
    )
  }
  assert.deepEqual(
    Object.fromEntries(Object.keys(PASSES).map((type) => [type, bounded(type as Bounded).length])),
    { Bloom: 4, DepthOfField: 14, MotionBlur: 3, Outline: 1 },
  )
  const { thickness } = OBJECT_DEFAULTS_SCHEMA.fields.Outline
  assert.deepEqual([thickness?.exclusiveMinimum, thickness?.maximum], [0, 32])
  // The swirl's box: each of its two numbers, written with the other at its default.
  const items = OBJECT_DEFAULTS_SCHEMA.fields.DepthOfField.petzvalExclusionBox?.items
  assert.deepEqual([items?.minimum, items?.maximum], [0, 1])
  for (const [value, takes] of probes(items!))
    for (const box of [
      [value, 0],
      [0, value],
    ])
      assert.equal(
        switchTakes(PASSES.DepthOfField, 'petzvalExclusionBox')(box as never),
        takes,
        `${box}`,
      )
})

test('every bound a field is held to, by its maker or by name, is published: its ends, a whole number, its names', () => {
  const unsaid: string[] = []
  for (const type of Object.keys(FIELD_RANGES) as (keyof typeof FIELD_RANGES)[])
    for (const [field, rule] of Object.entries(mergedRules(FIELD_RANGES[type]))) {
      const schema = OBJECT_DEFAULTS_SCHEMA.fields[type][field]
      if (!schema) continue // a pair's own number: the field is the pair (`petzvalExclusionBox`)
      const said = rule.kind === 'vector' ? schema.items! : numberOf(schema)
      const range = rule.kind === 'vector' ? rule.range : 'range' in rule ? rule.range : undefined
      const [low, high] = range ?? [-Number.MAX_VALUE, Number.MAX_VALUE]
      const ends = [
        low > -Number.MAX_VALUE &&
          (rule.kind === 'float' && rule.above ? said.exclusiveMinimum : said.minimum) !== low,
        high < Number.MAX_SAFE_INTEGER &&
          (rule.kind === 'float' && rule.excluding === high
            ? said.exclusiveMaximum
            : said.maximum) !== high,
        rule.kind === 'int' && said.type !== 'integer',
        // A number that takes words too publishes them beside it (`wordsOrNumber`).
        rule.kind === 'int' &&
          rule.words !== undefined &&
          JSON.stringify(schema.anyOf?.find((one) => one.enum)?.enum) !==
            JSON.stringify(Object.keys(rule.words)),
        rule.kind === 'choice' && JSON.stringify(schema.enum) !== JSON.stringify(rule.choices),
      ]
      if (ends.some(Boolean)) unsaid.push(`${type}.${field}: ${JSON.stringify(schema)}`)
    }
  assert.deepEqual(unsaid, [])
})
