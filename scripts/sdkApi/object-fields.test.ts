// What a form drew of the engine's objects from their declarations and from the engine's private
// tables is what the LLM kit publishes: each field's kind, names and meaning
// (`OBJECT_DEFAULTS_SCHEMA.fields`), the fields a material, a light and a mesh take by name
// (`FIELD_KINDS`), the world options read once (`WORLD_OPTION_PLACES`), a
// body's collision and shape (`STRUCTURED_FIELDS_SCHEMA.body`), the atmosphere's defaults
// (`SKY_SCHEMA.atmosphere`) and a character's settings — held here to the declarations and to the engine's own readers, so a
// reader of the schema needs nothing else.
import test from 'node:test'
import assert from 'node:assert/strict'
import { OBJECT_DEFAULTS_SCHEMA } from '../../packages/sdk-core/src/llm/objectDefaultsSchema.ts'
import { SKY_SCHEMA } from '../../packages/sdk-core/src/llm/skySchema.ts'
import { STRUCTURED_FIELDS_SCHEMA } from '../../packages/sdk-core/src/llm/structuredFieldsSchema.ts'
import type { JsonSchemaProperty } from '../../packages/sdk-core/src/llm/types.ts'
import {
  resolveCollision,
  type CollisionEnabled,
} from '../../packages/sdk-core/src/physics/index.ts'
import { validateSceneAtmosphere } from '../../packages/sdk-core/src/scene/core/atmosphere.ts'
import { MATERIAL_BOOKKEEPING } from '../../packages/sdk-core/src/world/material/material.ts'
import { FIELD_KINDS, UNSET_FIELDS } from '../../packages/sdk-core/src/world/fields/fieldTables.ts'
import { WORLD_READ_ONCE } from '../../packages/sdk-core/src/world/fields/worldOptionTables.ts'
import { WORLD_OPTION_PLACES } from '../../packages/sdk-core/src/llm/worldOptionPlaces.ts'
import { EXPLORER_OPTIONS_SCHEMA } from '../../packages/sdk-core/src/llm/explorerOptionsSchema.ts'
import { SETTING_FAMILIES } from '../../packages/sdk-core/src/runtime/settingFamilies.ts'
import { worldPools } from '../../packages/sdk-browser/src/session/world/budget.ts'
import { HUMAN_BODY } from '../../packages/sdk-core/src/collision/characterSettings.ts'
import { HEAD_DEFAULTS } from '../../packages/sdk-browser/src/camera/controls/look.ts'
import { ARM_DEFAULTS } from '../../packages/sdk-browser/src/camera/controls/characterArm.ts'
import { NAMED_TYPES, namedFields } from '../build/shared-rules/fieldTables.ts'
import {
  DEFAULT_LIGHT_GROUPS,
  LIGHT_GROUP_NAMES,
} from '../../packages/sdk-core/src/contracts/lightGroupsAbi.ts'
import {
  declaredLiterals,
  objectFields,
  tableKind,
  type DrawnField,
  type ObjectType,
} from './object-fields.ts'
import { fieldSchema } from '../build/shared-rules/objectFieldSchemas.ts'
import { integerSetting } from '../../packages/sdk-core/src/contracts/settingRules.ts'

/** A field's kind as a schema says it: a colour, a switch, a number — one that takes words beside
 *  it too (`anyOf`, a load priority) —, a word or its names, a list's length, a set's switches —
 *  each required — or named numbers — each left out at will. */
const kindOf = ({
  type,
  enum: names,
  format,
  minItems,
  required,
  properties,
  anyOf,
}: JsonSchemaProperty | NonNullable<JsonSchemaProperty['anyOf']>[number]): unknown =>
  anyOf
    ? kindOf(anyOf.find((one) => one.type === 'integer' || one.type === 'number') ?? anyOf[0]!)
    : type === 'array'
      ? format
        ? 'color'
        : { numbers: minItems }
      : type === 'object'
        ? required
          ? { switches: required }
          : { members: Object.keys(properties ?? {}) }
        : (names ?? (type === 'integer' ? 'number' : type))

/** A kind of the table as the schema publishes it: a word or a branded object (`brand`) its word,
 *  a value or a switch (`switchOr`) its value. */
const publishedKind = (kind: unknown) =>
  typeof kind !== 'object' || kind === null
    ? kind
    : 'brand' in kind
      ? 'string'
      : 'switchOr' in kind
        ? kind.switchOr
        : kind

test('every field a form draws of each type is published with its declaration’s kind, names and meaning', () => {
  const declared = objectFields()
  for (const type of Object.keys(declared) as ObjectType[]) {
    const published = OBJECT_DEFAULTS_SCHEMA.fields[type]
    const drawn = declared[type].filter(
      ({ name }) => type !== 'Material' || !MATERIAL_BOOKKEEPING.has(name),
    )
    // A form draws what its field reads back, the kind published: a light's profile its id, a word
    // its getter gives and its setter takes (the profile read beside it is a page's code's own).
    const said = drawn.map((field) => ({
      name: field.name,
      kind: publishedKind(tableKind(field)),
      description: field.description,
      nullable: field.optional,
      readOnly: field.readOnly,
    }))
    const schemas = drawn.map(({ name }) => {
      const schema = published[name]
      return (
        schema && {
          name,
          kind: kindOf(schema),
          description: schema.description,
          nullable: !!schema.nullable,
          readOnly: !!schema.readOnly,
        }
      )
    })
    assert.deepEqual(schemas, said, `${type}: each field its declaration's`)
    const rows = OBJECT_DEFAULTS_SCHEMA.defaults.filter((row) => row.type === type)
    assert.deepEqual(
      rows.filter(({ field }) => !published[field]).map(({ field }) => field),
      [],
      `${type}: every field with a default has its schema`,
    )
  }
})

test('a set of named numbers is published member by member, each bounded by its rule, none unbounded', () => {
  const field: DrawnField = {
    ...{ name: 'budget', kind: 'members', optional: false, readOnly: false },
    ...{ description: 'Envelopes.', defaultText: '{"bodies": 8, "bytes": 64}' },
    members: [
      { name: 'bodies', description: 'Bodies.' },
      { name: 'bytes', description: 'Bytes.', unit: 'bytes' },
    ],
  }
  const rules = {
    bodies: integerSetting('bodies', 8, [1, 9]),
    bytes: integerSetting('bytes', 64, [0, 99]),
  }
  assert.deepEqual(fieldSchema(field, undefined, undefined, rules).properties, {
    bodies: { type: 'integer', minimum: 1, maximum: 9, default: 8, description: 'Bodies.' },
    bytes: {
      type: 'integer',
      minimum: 0,
      maximum: 99,
      default: 64,
      unit: 'bytes',
      description: 'Bytes.',
    },
  })
  assert.throws(
    () => fieldSchema(field, undefined, undefined, { bodies: rules.bodies }),
    /budget\.bytes: no rule bounds it/,
  )
})

test('a material, a light, a mesh and each effect pass take by name the fields the schema publishes, of the same kinds, unset where they may be', () => {
  for (const type of NAMED_TYPES) {
    const written = Object.entries(OBJECT_DEFAULTS_SCHEMA.fields[type]).filter(
      ([, schema]) => !schema.readOnly,
    )
    assert.deepEqual(
      Object.entries(FIELD_KINDS[type]).map(([name, kind]) => [name, publishedKind(kind)]),
      written.map(([name, schema]) => [name, kindOf(schema)]),
      type,
    )
    assert.deepEqual(
      [...UNSET_FIELDS[type]],
      written.filter(([, schema]) => schema.nullable).map(([name]) => name),
      type,
    )
    assert.deepEqual(
      FIELD_KINDS[type],
      Object.fromEntries(namedFields(type).map((field) => [field.name, tableKind(field)])),
      'printed from the declarations as they stand: run `pnpm run generate:shared-rules`',
    )
  }
  // A light's profile: its id, or the profile read, which its setter takes too, in its kind; a
  // shadow distance: its metres, or the switch its rule reads beside them.
  assert.deepEqual(FIELD_KINDS.Light.iesProfile, { brand: 'isLightProfile' })
  assert.deepEqual(FIELD_KINDS.Light.fieldShadowDistance, { switchOr: 'number' })
  assert.equal(OBJECT_DEFAULTS_SCHEMA.fields.Material.ior?.type, 'number', 'a kind’s own parameter')
  // A set of switches: the names its type declares, the engine's list of them, each published with
  // its meaning and its default, and no other taken.
  const { lightGroups } = OBJECT_DEFAULTS_SCHEMA.fields.Mesh
  assert.deepEqual(FIELD_KINDS.Mesh.lightGroups.switches, [...LIGHT_GROUP_NAMES])
  const switches = Object.entries(lightGroups?.properties ?? {})
  assert.deepEqual(
    Object.fromEntries(switches.map(([name, one]) => [name, one.default])),
    DEFAULT_LIGHT_GROUPS,
  )
  assert.ok(
    switches.every(([name, one]) => one.description.includes(name.replace('channel', 'channel '))),
  )
  assert.equal(lightGroups?.additionalProperties, false)
  assert.equal(
    OBJECT_DEFAULTS_SCHEMA.fields.Material.translucentShadowDensityScale?.minimum,
    0,
    'the bounds of its rule',
  )
})

test('every world option is live in a family of Fields.settings, live through a world member, or read once, and the family refuses the ones read once', () => {
  const families: Record<string, { rules: object }> = SETTING_FAMILIES
  const places = Object.entries(WORLD_OPTION_PLACES)
  assert.deepEqual(
    places.map(([option]) => option),
    Object.keys(EXPLORER_OPTIONS_SCHEMA.properties),
    'every option has its place',
  )
  // A family's option is one of its rules, or one of the registry's placed settings, written by its
  // world member: these three, named here as the registry places them, not read off its table.
  const placed = places.flatMap(([option, place]) =>
    'family' in place && !(option in families[place.family]!.rules) ? [[option, place.family]] : [],
  )
  assert.deepEqual(Object.fromEntries(placed), {
    pixelError: 'cut',
    bounce: 'indirectLight',
    temporalAntialiasing: 'temporal',
  })
  assert.deepEqual(
    [...WORLD_READ_ONCE],
    places.filter(([, place]) => 'readOnce' in place).map(([option]) => option),
  )
  const once: readonly string[] = WORLD_READ_ONCE
  assert.ok(once.includes('preload') && !once.includes('pixelError'))
  // A pool's size is the world's budget's, live: the member the option at creation sets.
  const members = places.flatMap(([option, place]) =>
    'member' in place ? [[option, place.member]] : [],
  )
  assert.deepEqual(members, [
    ['geometryPoolBytes', 'budget.geometryPool'],
    ['texturePoolBytes', 'budget.texturePool'],
  ])
  for (const [option, member] of members) {
    const pools: Record<string, unknown> = worldPools({ [option!]: 1 << 20 })
    assert.equal(pools[member!.replace('budget.', '')], 1 << 20, `${option} sets world.${member}`)
  }
  assert.ok(!once.includes('geometryPoolBytes') && !once.includes('texturePoolBytes'))
})

test('a body’s collision and shape name every value the engine takes, read from its own tables', () => {
  const { collision, shape } = STRUCTURED_FIELDS_SCHEMA.body
  const enabled = (collision.properties?.enabled?.enum ?? []) as CollisionEnabled[]
  const natures = enabled.map((name) => {
    const { query, physics } = resolveCollision({ enabled: name }, 'solid')
    return `${query} ${physics}`
  })
  assert.equal(new Set(natures).size, 4, 'each name its own of the four natures')
  assert.deepEqual(
    [...(shape.properties?.type?.enum ?? [])].sort(),
    declaredLiterals('PhysicsBodyOptions', 'PhysicsShape', 'type').sort(),
  )
  const responses = collision.properties?.responses?.properties ?? {}
  assert.deepEqual(responses.avatar?.enum, ['ignore', 'sense', 'stop'])
})

test('the atmosphere publishes every default the engine resolves a scene naming none to', () => {
  const resolved: Record<string, unknown> = validateSceneAtmosphere(true)
  const published = SKY_SCHEMA.atmosphere
  assert.deepEqual(Object.keys(published).sort(), Object.keys(resolved).sort())
  const defaults = (fields: Record<string, JsonSchemaProperty>): Record<string, unknown> =>
    Object.fromEntries(
      Object.entries(fields).map(([name, field]) => [
        name,
        field.properties ? defaults(field.properties) : field.default,
      ]),
    )
  assert.deepEqual(defaults(published), resolved)
})

test('a character publishes every setting its controller is made of, each with its kind, meaning and default', () => {
  // The node its arm hangs from (`armParent`) is the page's own, no field a form draws.
  const { armParent, ...arm } = ARM_DEFAULTS
  assert.equal(armParent, null)
  const made: Record<string, unknown> = { ...HUMAN_BODY, ...HEAD_DEFAULTS, ...arm }
  const types = ['CharacterSettings', 'HeadSettings', 'CharacterArmSettings'] as const
  const published = types.flatMap((type) =>
    Object.entries(OBJECT_DEFAULTS_SCHEMA.fields[type]).map(([field, schema]) => {
      const row = OBJECT_DEFAULTS_SCHEMA.defaults.find((r) => r.type === type && r.field === field)
      return [field, row?.default, !!schema.description] as const
    }),
  )
  assert.deepEqual(
    published.map(([field]) => field).sort(),
    Object.keys(made).sort(),
    'the body, the head and the arm, every setting',
  )
  assert.equal(published.length, 68)
  for (const [field, value, described] of published) {
    assert.deepEqual(value, made[field], field)
    assert.ok(described, `${field} has its meaning`)
  }
  const { armOffset, armPitch } = OBJECT_DEFAULTS_SCHEMA.fields.CharacterArmSettings
  assert.deepEqual([armOffset?.type, armOffset?.minItems, armPitch?.nullable], ['array', 3, true])
})
