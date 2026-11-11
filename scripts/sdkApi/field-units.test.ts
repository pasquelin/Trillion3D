// Each field's unit (`SettingUnit`, Unreal's `meta=(Units=…)`), published so that a form reads it
// from data (`OBJECT_DEFAULTS_SCHEMA.fields`, `WORLD_SETTINGS_SCHEMA`, `SKY_SCHEMA`, a vehicle's
// machine by its declaration's `@unit`), held to the sentence that says it: a number whose meaning
// counts it in radians or degrees carries that unit, and a unit is one its meaning names — so a
// sentence reworded, or a unit changed, cannot leave the two apart.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  OBJECT_DEFAULTS_SCHEMA,
  SKY_SCHEMA,
  WORLD_SETTINGS_SCHEMA,
} from '../../packages/sdk-core/src/llm/index.ts'
import type { JsonSchemaProperty } from '../../packages/sdk-core/src/llm/types.ts'
import {
  SETTING_UNITS,
  type SettingUnit,
} from '../../packages/sdk-core/src/contracts/settingRules.ts'
import { declaredFields, type DrawnField } from './object-fields.ts'
import type { Odometer } from './field-units.fixture.ts'
import { fieldSchema } from '../build/shared-rules/objectFieldSchemas.ts'
import { inUnit, numberSetting } from '../../packages/sdk-core/src/contracts/settingRules.ts'

/** A published number field: where it stands, its kind, its meaning and its unit. */
type Field = { at: string; type?: string; description: string; unit?: SettingUnit }

/** Every field the schemas a form reads publish, and a vehicle's machine's. */
function publishedFields(): Field[] {
  const fields: Field[] = []
  const add = (at: string, schema: JsonSchemaProperty, unit = schema.unit) =>
    fields.push({ at, type: schema.type, description: schema.description, unit })
  for (const [type, own] of Object.entries(OBJECT_DEFAULTS_SCHEMA.fields))
    for (const [name, schema] of Object.entries(own)) add(`${type}.${name}`, schema)
  for (const [name, { property, unit }] of Object.entries(WORLD_SETTINGS_SCHEMA))
    add(`settings.${name}`, property, unit)
  for (const [part, own] of Object.entries(SKY_SCHEMA))
    for (const [name, schema] of Object.entries(own)) add(`sky.${part}.${name}`, schema)
  for (const field of declaredFields(
    'packages/sdk-core/src/physics/vehicle/vehicleSpec.ts',
    'VehicleSpec',
  ))
    fields.push({ at: `VehicleSpec.${field.name}`, type: field.kind, ...field })
  return fields
}

/** The words a meaning counts a value of each unit in. */
const NAMED: Readonly<Record<SettingUnit, RegExp>> = {
  radians: /\bradians?\b/i,
  degrees: /\bdegrees?\b|°/i,
  radiansPerSecond: /\brad\/s\b|\bradians? (?:a|per) second\b/i,
  radiansPerPixel: /\bradians?\b.*\bper pixel\b/i,
  metres: /\bmetres?\b|\bm\b/i,
  seconds: /\bseconds?\b|\bs\b/i,
  metresPerSecondSquared: /\bm\/s²|\bmetres? per second squared\b/i,
}
/** The units a meaning that names radians, or degrees and no radian, counts its number in. */
const RADIANS: readonly SettingUnit[] = ['radians', 'radiansPerSecond', 'radiansPerPixel']
const DEGREES: readonly SettingUnit[] = ['degrees']

/** The numbers whose meaning names an angle's unit that is not theirs, and what they are: each
 *  held below to having no unit and to naming it still, so the list cannot outlive a field. */
const NOT_ANGLES: Readonly<Record<string, string>> = {
  'settings.hairDeepShadowKernelType':
    "a filter's kind, its sentence naming its aperture's degrees",
  'sky.clouds.placement': 'tiles, then a turn about the vertical: no one unit for its four numbers',
  'VehicleSpec.clutch': 'N·m·s, a torque per rad/s of slip',
}

/** Whether `field` holds numbers: one, or a list of them. */
const isNumber = ({ type }: Field) => type === 'number' || type === 'integer' || type === 'array'

test('a number whose meaning counts it in radians or degrees carries that unit', () => {
  const fields = publishedFields()
  assert.ok(fields.length > 600, 'every schema read')
  const named = (field: Field) => /\bradians?\b|\brad\/|\bdegrees?\b/i.test(field.description)
  const exempt = fields.filter((field) => field.at in NOT_ANGLES)
  assert.deepEqual(
    exempt.map((field) => [field.at, field.unit, named(field)]),
    Object.keys(NOT_ANGLES).map((at) => [at, undefined, true]),
    'each one not an angle stands, unitless, naming one',
  )
  const angles = fields.filter((field) => isNumber(field) && !(field.at in NOT_ANGLES))
  const missing = angles.flatMap((field) => {
    const expected = /\bradians?\b|\brad\//i.test(field.description)
      ? RADIANS
      : /\bdegrees?\b/i.test(field.description)
        ? DEGREES
        : null
    return expected && !(field.unit && expected.includes(field.unit))
      ? [`${field.at}: ${field.unit ?? 'no unit'}, its meaning ${expected[0]}`]
      : []
  })
  assert.deepEqual(missing, [])
})

test('each unit published is one of SETTING_UNITS, named by its field’s meaning', () => {
  const units = publishedFields().filter((field) => field.unit)
  assert.ok(units.length > 40)
  const unnamed = units
    .filter(
      ({ unit, description }) => !SETTING_UNITS.includes(unit!) || !NAMED[unit!].test(description),
    )
    .map(({ at, unit }) => `${at}: ${unit}`)
  assert.deepEqual(unnamed, [])
})

test('a unit is declared once — by the rule, or by the declaration — and is one of the engine’s', () => {
  const field: DrawnField = {
    ...{ name: 'dial', kind: 'number', optional: false, readOnly: false },
    ...{ description: 'Its turn, radians.', defaultText: '0', unit: 'radians' },
  }
  const rule = inUnit(numberSetting('dial', 0, [0, 1]), 'radians')
  assert.equal(fieldSchema(field).unit, 'radians', 'its declaration’s')
  assert.equal(fieldSchema({ ...field, unit: undefined }, undefined, rule).unit, 'radians')
  assert.throws(() => fieldSchema(field, undefined, rule), /dial: its unit is its rule's/)
  const read: keyof Odometer = 'travelled'
  assert.throws(
    () => declaredFields('scripts/sdkApi/field-units.fixture.ts', 'Odometer'),
    new RegExp(`${read}: @unit furlongs is none of radians, degrees`),
  )
})
