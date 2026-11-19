// Each field's unit (`SettingUnit`), published inside its property in
// every schema the LLM kit exports for a form to read, and in a vehicle's machine by its
// declaration's `@unit`, held to the sentence that says it both ways: a number whose meaning counts
// it in a unit carries that unit, and a unit is one its meaning names — so a sentence reworded, or
// a unit changed, cannot leave the two apart. A tool's parameters stay plain JSON Schema: no unit.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as LLM from '../../packages/sdk-core/src/llm/index.ts'
import { SETTING_UNITS, type SettingUnit } from '../../packages/sdk-core/src/llm/fieldUnits.ts'
import { withUnits } from '../../packages/sdk-core/src/llm/schemaParts.ts'
import { declaredFields, type DrawnField } from './object-fields.ts'
import type { Odometer } from './field-units.fixture.ts'
import { fieldSchema } from '../build/shared-rules/objectFieldSchemas.ts'
import { NAMED, NOT_COUNTED, plainExports, publishedFields } from './published-fields.ts'

/** The units `description` names (`NAMED`), a compound unit never counted as its parts. */
const namedIn = (description: string) =>
  SETTING_UNITS.filter((unit) => NAMED[unit].test(description))

test('a tool’s parameters stay plain: no unit in what a model fills', () => {
  assert.deepEqual(
    [...plainExports()].sort(),
    [
      'COMPILER_OPTIONS_SCHEMA',
      'EXPLORER_OPTIONS_SCHEMA',
      'TRILLION3D_RUNTIME_TOOLS',
      'WORLD_OPTIONS_SCHEMA',
    ],
    'the tools’ parameters and the options made of them, read off the tools themselves',
  )
  for (const name of plainExports())
    assert.ok(!JSON.stringify(LLM[name as keyof typeof LLM]).includes('"unit"'), `${name}: a unit`)
})

test('a number whose meaning counts it in a unit carries that unit', () => {
  const fields = publishedFields()
  assert.ok(fields.length > 2000, 'every schema read')
  const exempt = fields.filter(({ at }) => at in NOT_COUNTED)
  assert.deepEqual(
    exempt.map(({ at, unit, description }) => [at, unit, namedIn(description).length > 0]),
    Object.keys(NOT_COUNTED).map((at) => [at, undefined, true]),
    'each number left out stands, unitless, naming a unit',
  )
  const missing = fields.flatMap(({ at, number, unit, description }) => {
    const named = namedIn(description)
    if (!number || at in NOT_COUNTED || !named.length || (unit && named.includes(unit))) return []
    return [`${at}: ${unit ?? 'no unit'}, its meaning ${named.join(' or ')}`]
  })
  assert.deepEqual(missing, [])
})

test('each unit is one of SETTING_UNITS, on a number, named by its field’s meaning', () => {
  const units = publishedFields().filter((field) => field.unit)
  assert.ok(units.length > 400, 'the units of every schema')
  const wrong = units.flatMap(({ at, unit, number, description }) =>
    !number || !SETTING_UNITS.includes(unit!) || !NAMED[unit!].test(description)
      ? [`${at}: ${unit}${number ? '' : ' on no number'}`]
      : [],
  )
  assert.deepEqual(wrong, [])
  const used = new Set(units.map(({ unit }) => unit))
  assert.deepEqual(
    SETTING_UNITS.filter((unit) => !used.has(unit)),
    [],
    'no unit listed that no field counts in',
  )
})

test('a compound unit never counts as its part', () => {
  const cases: [string, SettingUnit[]][] = [
    ['Engine peak torque, N·m.', ['newtonMetres']],
    ['Clutch torque per rad/s of slip, N·m·s.', []],
    ['Peak torque per kilogram of the body, N·m/kg.', []],
    ['The upward speed, m/s; a 0.9 m apex.', ['metres', 'metresPerSecond']],
    ['The acceleration, m/s².', ['metresPerSecondSquared']],
    ['Metres a second the field drifts by.', ['metresPerSecond']],
    ['Metres per second squared toward it.', ['metresPerSecondSquared']],
    ['Radians a second it turns by.', ['radiansPerSecond']],
    ['Fastest the body spins, rad/s.', ['radiansPerSecond']],
    ['kg/m³, for a body’s mass.', ['kilogramsPerCubicMetre']],
    ['Its inertia, kg·m²; 5e-4 kg·m² per N·m of its peak.', ['kilogramSquareMetres']],
    ['Density of the fog, per metre.', []],
    ['The share of its velocity lost a second.', []],
    ['The scale of the second gradient.', []],
    ['Its first second.', ['seconds']],
    ['Seconds to reach it, 0.4 s at most.', ['seconds']],
    ['The engine’s idle, rpm.', ['revolutionsPerMinute']],
  ]
  for (const [description, units] of cases)
    assert.deepEqual(namedIn(description), units, description)
})

test('a world setting’s unit is inside its property, the tool’s option plain; a unit table names fields that stand', () => {
  const counted = Object.values(LLM.WORLD_SETTINGS_SCHEMA).filter(({ property }) => property.unit)
  assert.ok(counted.length > 170, 'every setting counted in a unit')
  assert.equal(LLM.WORLD_SETTINGS_SCHEMA.depthBinsMinZ!.property.unit, 'metres')
  assert.equal(LLM.EXPLORER_OPTIONS_SCHEMA.properties.depthBinsMinZ!.unit, undefined)
  assert.equal(LLM.CAMERA_POST_PROCESS_SCHEMA.whiteTemperature!.property.unit, 'kelvin')
  const properties = { radius: { type: 'number', description: 'Metres.' } } as const
  assert.equal(withUnits(properties, { radius: 'metres' }).radius!.unit, 'metres')
  assert.throws(() => withUnits(properties, { range: 'metres' }), /range: no field to count in/)
  assert.throws(
    () => withUnits(properties, { radius: { inner: 'metres' } }),
    /radius\.inner: no field to count in/,
  )
})

test('an object field’s unit is its declaration’s @unit tag, one of the engine’s', () => {
  const field: DrawnField = {
    ...{ name: 'dial', kind: 'number', optional: false, readOnly: false },
    ...{ description: 'Its turn, radians.', defaultText: '0', unit: 'radians' },
  }
  assert.equal(fieldSchema(field).unit, 'radians', 'its declaration’s')
  assert.equal(fieldSchema({ ...field, unit: undefined }).unit, undefined)
  const read: keyof Odometer = 'travelled'
  assert.throws(
    () => declaredFields('scripts/sdkApi/field-units.fixture.ts', 'Odometer'),
    new RegExp(`${read}: @unit furlongs is none of millimetres, centimetres, metres`),
  )
})
