// The lamp's light tool takes its barn door bounds from the light's own checks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lightProperties } from './lightLampSchema.ts'
import type { JsonSchemaProperty } from './types.ts'
import { BARN_DOOR_MAX_ANGLE } from '../scene/light/lightBarnDoor.ts'

test('the barn door angle the schema takes is the widest the light accepts', () => {
  const properties: Record<string, JsonSchemaProperty> = lightProperties()
  assert.equal(properties.barnDoorAngle!.maximum, BARN_DOOR_MAX_ANGLE)
})
