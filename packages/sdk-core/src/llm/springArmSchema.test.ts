import test from 'node:test'
import assert from 'node:assert/strict'
import { SPRING_ARM_SCHEMA } from './springArmSchema.ts'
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

test('a field whose character default differs says so; the others do not', () => {
  for (const [name, field] of Object.entries(SPRING_ARM_SCHEMA)) {
    const differs = CHARACTER_ARM_DEFAULTS[name as Field] !== SPRING_ARM_DEFAULTS[name as Field]
    assert.equal(/character's arm defaults/.test(field.description), differs, name)
  }
  assert.match(SPRING_ARM_SCHEMA.armLength.description, /defaults to 0\./)
})
