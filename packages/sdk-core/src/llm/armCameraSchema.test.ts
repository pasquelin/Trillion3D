import test from 'node:test'
import assert from 'node:assert/strict'
import { ARM_CAMERA_SCHEMA } from './armCameraSchema.ts'
import { OBJECT_DEFAULTS_SCHEMA } from './objectDefaultsSchema.ts'
import { CHARACTER_ARM_DEFAULTS } from '../collision/armCameraSettings.ts'
import { ARM_CAMERA_DEFAULTS } from '../collision/armCameraDefaults.ts'

type Field = keyof typeof ARM_CAMERA_DEFAULTS

test('the arm camera schema names every field of the arm, at their defaults', () => {
  assert.deepEqual(Object.keys(ARM_CAMERA_SCHEMA).sort(), Object.keys(ARM_CAMERA_DEFAULTS).sort())
  for (const [name, field] of Object.entries(ARM_CAMERA_SCHEMA)) {
    assert.deepEqual(field.default ?? null, ARM_CAMERA_DEFAULTS[name as Field], name)
    assert.ok(field.description.length > 40, `${name} says what it means`)
  }
  assert.equal(ARM_CAMERA_SCHEMA.armLength.default, 3)
  assert.equal(ARM_CAMERA_SCHEMA.armLagMaxTimeStep.default, 1 / 60)
})

test('each field is the one its declaration prints — kind, meaning, unit, and null where it may be unset —, the node it hangs from apart', () => {
  const printed = OBJECT_DEFAULTS_SCHEMA.fields.ArmCameraSettings
  assert.deepEqual(
    Object.keys(ARM_CAMERA_SCHEMA).filter((name) => !printed[name]),
    ['armParent'],
    'every field but the node printed from ArmCameraSettings',
  )
  for (const [name, field] of Object.entries(ARM_CAMERA_SCHEMA)) {
    const own = printed[name]
    if (!own) continue
    assert.ok(field.description.startsWith(own.description), `${name}: its declaration's meaning`)
    assert.deepEqual([field.type, field.unit, field.nullable], [own.type, own.unit, own.nullable])
  }
  const { armPivot, armPitch, armParent, armLength, armProbeChannel } = ARM_CAMERA_SCHEMA
  assert.deepEqual([armPivot.nullable, armPitch.nullable, armParent.nullable], [true, true, true])
  assert.deepEqual([armLength.unit, armPitch.unit], ['metres', 'radians'])
  assert.ok(armProbeChannel.enum?.includes('camera'), "the probe's channel named")
})

test('each number of the arm is bounded, printed from its rules, the others not', () => {
  const minima = Object.fromEntries(
    Object.entries(ARM_CAMERA_SCHEMA).flatMap(([name, field]) =>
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
    assert.equal(OBJECT_DEFAULTS_SCHEMA.fields.ArmCameraSettings[name]!.minimum, minimum, name)
})

test('a field whose character default differs says so; the others do not', () => {
  for (const [name, field] of Object.entries(ARM_CAMERA_SCHEMA)) {
    const differs = CHARACTER_ARM_DEFAULTS[name as Field] !== ARM_CAMERA_DEFAULTS[name as Field]
    assert.equal(/character's arm defaults/.test(field.description), differs, name)
  }
  assert.match(ARM_CAMERA_SCHEMA.armLength.description, /defaults to 0\./)
})

test("the arm's collision says what stops the camera in the collision's own answers", () => {
  // It said "what blocks", a word no collision answers: a body answers a channel ignore, sense or
  // stop, and the kit's reader looks for those.
  const printed = OBJECT_DEFAULTS_SCHEMA.fields
  for (const name of ['armCollision', 'armProbeChannel'] as const)
    for (const description of [
      ARM_CAMERA_SCHEMA[name].description,
      printed.ArmCameraSettings[name]!.description,
      printed.CharacterArmSettings[name]!.description,
    ]) {
      assert.match(description, /answers (it )?`stop`/, name)
      assert.doesNotMatch(description, /\bblock/i, name)
    }
})
