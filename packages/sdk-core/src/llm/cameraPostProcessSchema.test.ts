// The schema of a camera's post-process: every field a camera takes, with its family, how a weight
// under 1 takes it and the world's setting's own schema, read from the tables the camera checks by.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAMERA_POST_PROCESS_SCHEMA } from './cameraPostProcessSchema.ts'
import { cameraPostRules } from '../world/camera/postProcess.ts'
import { ruleProperties } from './settingProperties.ts'
import { WORLD_SETTINGS_SCHEMA } from './worldSettingsSchema.ts'

test('every field a camera’s post-process takes is described, as the world’s setting it overrides', () => {
  assert.deepEqual(
    Object.keys(CAMERA_POST_PROCESS_SCHEMA).sort(),
    Object.keys(cameraPostRules()).sort(),
  )
  for (const [field, { family, property }] of Object.entries(CAMERA_POST_PROCESS_SCHEMA)) {
    assert.ok(property.description.length > 0, field)
    if (family === 'display') continue
    assert.equal(family, WORLD_SETTINGS_SCHEMA[field]?.family, field)
    assert.equal(property, WORLD_SETTINGS_SCHEMA[field]?.property, `${field}: the world’s own`)
  }
  assert.deepEqual(
    [
      CAMERA_POST_PROCESS_SCHEMA.exposureBias!.blend,
      CAMERA_POST_PROCESS_SCHEMA.exposureMethod!.blend,
    ],
    ['lerp', 'set'],
  )
  assert.equal(CAMERA_POST_PROCESS_SCHEMA.vignette!.property.default, 0.4)
  assert.equal(CAMERA_POST_PROCESS_SCHEMA.sharpness!.property.maximum, 10)
})

test('the vignette and sharpening are described from the rules the camera checks them by', () => {
  const { vignette, sharpness } = cameraPostRules()
  const meant = {
    vignette: CAMERA_POST_PROCESS_SCHEMA.vignette!.property.description,
    sharpness: CAMERA_POST_PROCESS_SCHEMA.sharpness!.property.description,
  }
  assert.deepEqual(
    {
      vignette: CAMERA_POST_PROCESS_SCHEMA.vignette!.property,
      sharpness: CAMERA_POST_PROCESS_SCHEMA.sharpness!.property,
    },
    ruleProperties({ vignette: vignette!, sharpness: sharpness! }, meant),
  )
})
