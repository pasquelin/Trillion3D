// A camera's post-process settings, as Unreal's `UCameraComponent` holds its `PostProcessSettings`
// and `PostProcessBlendWeight`: fields of the world's settings Unreal's `FPostProcessSettings` has,
// checked as they are written, the console variables never among them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { camera } from './index.ts'
import {
  cameraPostBlendsWhole,
  cameraPostFamilies,
  cameraPostRules,
  resolveCameraPost,
  type CameraPostProcessSettings,
} from './postProcess.ts'
import { GRADE_FIELDS } from '../../contracts/colorGradingOptions.ts'

test('a camera sets no post-process until asked, at a weight of 1; a write redraws, a clone keeps it', () => {
  const eye = camera.perspective()
  assert.equal(eye.postProcessSettings, null)
  assert.equal(eye.postProcessBlendWeight, 1)
  let posed = 0
  eye._link = { pose: () => posed++ } as unknown as typeof eye._link
  eye.postProcessSettings = { exposureBias: 2, vignette: 0.8 }
  eye.postProcessBlendWeight = 0.5
  assert.equal(posed, 2, 'each write draws its view again')
  const copy = eye.clone()
  assert.deepEqual(copy.postProcessSettings, { exposureBias: 2, vignette: 0.8 })
  assert.equal(copy.postProcessBlendWeight, 0.5)
  assert.throws(() => (eye.postProcessBlendWeight = Number.NaN), /postProcessBlendWeight/)
})

test('a write of the settings or weight held, by value, costs nothing; a refused one changes nothing', () => {
  const eye = camera.perspective()
  let posed = 0
  eye._link = { pose: () => posed++ } as unknown as typeof eye._link
  eye.postProcessSettings = { exposureBias: 2, vignette: 0.8, exposureMethod: 'manual' }
  const held = eye.postProcessSettings
  eye.postProcessSettings = { exposureMethod: 'manual', vignette: 0.8, exposureBias: 2 }
  eye.postProcessSettings = {
    exposureBias: 2,
    vignette: 0.8,
    exposureMethod: 'manual',
    sharpness: null,
  }
  eye.postProcessSettings = held
  eye.postProcessBlendWeight = 1
  assert.equal(posed, 1, 'the same settings again: nothing drawn')
  assert.equal(eye.postProcessSettings, held, 'nor made again')
  assert.throws(() => (eye.postProcessSettings = { exposureBias: 3, sharpness: 11 }), /sharpness/)
  assert.throws(
    () => (eye.postProcessSettings = { ...held, lutSize: null } as CameraPostProcessSettings),
    /lutSize/,
    'a field no camera holds is refused, even empty',
  )
  assert.throws(() => (eye.postProcessBlendWeight = Number.NaN), /postProcessBlendWeight/)
  assert.deepEqual([eye.postProcessSettings, eye.postProcessBlendWeight, posed], [held, 1, 1])
  eye.postProcessSettings = { exposureBias: 2, vignette: 0.8 }
  eye.postProcessSettings = { exposureBias: 2, vignette: 0.8, exposureMethod: 'manual' }
  eye.postProcessBlendWeight = 0.5
  eye.postProcessSettings = null
  eye.postProcessSettings = { filmGrainIntensity: null }
  assert.equal(posed, 5, 'a field taken away, given back, the weight, none: each drawn once')
})

test('the settings are checked whole and held frozen, a field left out or null dropped', () => {
  const written: CameraPostProcessSettings = {
    whiteTemperature: 4000,
    colorSaturationMaster: 0.2,
    exposureMethod: 'manual',
    filmGrainIntensity: null,
    sharpness: 3,
  }
  const held = resolveCameraPost(written)!
  assert.deepEqual(held, {
    whiteTemperature: 4000,
    colorSaturationMaster: 0.2,
    exposureMethod: 'manual',
    sharpness: 3,
  })
  assert.ok(Object.isFrozen(held))
  assert.notEqual(held, written, 'a copy: a later edit of the page’s object changes nothing')
  assert.equal(resolveCameraPost({ filmGrainIntensity: null }), null, 'nothing left: none')
  assert.equal(resolveCameraPost(null), null)
  assert.throws(
    () => resolveCameraPost({ ambientOcclusionIntensity: 2 }),
    /ambientOcclusionIntensity/,
  )
  assert.throws(() => resolveCameraPost({ sharpness: 11 }), /sharpness/)
  assert.throws(() => resolveCameraPost({ vignette: -1 }), /vignette/)
  // A console variable of Unreal's is the world's alone, never a camera's.
  for (const field of ['lutSize', 'tonemapperQuality', 'exposureLensAttenuation', 'bloomQuality'])
    assert.throws(
      () => resolveCameraPost({ [field]: 1 } as CameraPostProcessSettings),
      /no setting a camera's post-process holds/,
      field,
    )
  assert.throws(() => resolveCameraPost('dark' as unknown as CameraPostProcessSettings), /object/)
})

test('a number is blended, a switch, a choice, a whole number and the two ray-traced numbers are set whole', () => {
  const rules = cameraPostRules()
  const whole = Object.keys(rules).filter((field) => cameraPostBlendsWhole(field, rules[field]!))
  assert.deepEqual(whole.sort(), [
    'ambientOcclusionRadiusInWorldSpace',
    'exposureApplyPhysicalCamera',
    'exposureMethod',
    'rayTracedAmbientOcclusionEnabled',
    'rayTracedAmbientOcclusionIntensity',
    'rayTracedAmbientOcclusionPostProcessSamplesPerPixel',
    'rayTracedAmbientOcclusionRadius',
    'temperatureType',
    'tonemappingMethod',
    'vignetteType',
  ])
  const families = cameraPostFamilies()
  assert.equal(Object.keys(families).length, Object.keys(rules).length)
  assert.equal(families.vignette, 'display')
  for (const { field } of GRADE_FIELDS) assert.equal(families[field], 'colorGrading', field)
  assert.equal(
    Object.keys(rules).length,
    162,
    'eighty fields, the grade’s eighty numbers, two of the display',
  )
})
