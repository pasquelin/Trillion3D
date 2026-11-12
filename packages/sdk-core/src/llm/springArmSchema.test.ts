import test from 'node:test'
import assert from 'node:assert/strict'
import { SPRING_ARM_SCHEMA } from './springArmSchema.ts'
import { OBJECT_DEFAULTS_SCHEMA } from './objectDefaultsSchema.ts'
import { CHARACTER_ARM_DEFAULTS } from '../collision/springArmSettings.ts'
import { SPRING_ARM_DEFAULTS } from '../collision/springArmDefaults.ts'

type Field = keyof typeof SPRING_ARM_DEFAULTS

test('the spring arm schema names every field of the arm, at Unreal’s default, its Unreal name told', () => {
  assert.deepEqual(Object.keys(SPRING_ARM_SCHEMA).sort(), Object.keys(SPRING_ARM_DEFAULTS).sort())
  for (const [name, field] of Object.entries(SPRING_ARM_SCHEMA)) {
    assert.deepEqual(field.default ?? null, SPRING_ARM_DEFAULTS[name as Field], name)
    assert.ok(field.description.length > 40, `${name} says what it means`)
  }
  assert.equal(SPRING_ARM_SCHEMA.armLength.default, 3)
  assert.equal(SPRING_ARM_SCHEMA.armLagMaxTimeStep.default, 1 / 60)
  assert.match(SPRING_ARM_SCHEMA.armFollowsLook.description, /bUsePawnControlRotation/)
})

test('each field is the one its declaration prints — kind, meaning, unit, and null where it may be unset —, the node it hangs from apart', () => {
  const printed = OBJECT_DEFAULTS_SCHEMA.fields.SpringArmSettings
  assert.deepEqual(
    Object.keys(SPRING_ARM_SCHEMA).filter((name) => !printed[name]),
    ['armParent'],
    'every field but the node printed from SpringArmSettings',
  )
  for (const [name, field] of Object.entries(SPRING_ARM_SCHEMA)) {
    const own = printed[name]
    if (!own) continue
    assert.ok(field.description.startsWith(own.description), `${name}: its declaration's meaning`)
    assert.deepEqual([field.type, field.unit, field.nullable], [own.type, own.unit, own.nullable])
  }
  const { armPivot, armPitch, armParent, armLength, armProbeChannel } = SPRING_ARM_SCHEMA
  assert.deepEqual([armPivot.nullable, armPitch.nullable, armParent.nullable], [true, true, true])
  assert.deepEqual([armLength.unit, armPitch.unit], ['metres', 'radians'])
  assert.ok(armProbeChannel.enum?.includes('camera'), "the probe's channel named")
})

test('each number of the arm is bounded as Unreal clamps it, printed from its rules, the others not', () => {
  const minima = Object.fromEntries(
    Object.entries(SPRING_ARM_SCHEMA).flatMap(([name, field]) =>
      field.minimum === undefined ? [] : [[name, field.minimum]],
    ),
  )
  assert.deepEqual(minima, {
    armLength: 0,
    armProbeRadius: 0,
    armLagSpeed: 0,
    armLagMaxDistance: 0,
    armRotationLagSpeed: 0,
    armLagMaxTimeStep: 1 / 200,
  })
  for (const [name, minimum] of Object.entries(minima))
    assert.equal(OBJECT_DEFAULTS_SCHEMA.fields.SpringArmSettings[name]!.minimum, minimum, name)
})

test('a field whose character default differs says so; the others do not', () => {
  for (const [name, field] of Object.entries(SPRING_ARM_SCHEMA)) {
    const differs = CHARACTER_ARM_DEFAULTS[name as Field] !== SPRING_ARM_DEFAULTS[name as Field]
    assert.equal(/character's arm defaults/.test(field.description), differs, name)
  }
  assert.match(SPRING_ARM_SCHEMA.armLength.description, /defaults to 0\./)
})
