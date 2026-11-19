// Every setting of the world's registry is published by the name the quality levels write it
// under, with the family it belongs to, the group whose levels write it and a meaning: the three
// the registry declares outside the families included; and the module through which alone its
// family acts, where one does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { WORLD_SETTINGS_SCHEMA } from './worldSettingsSchema.ts'
import {
  familyOfSetting,
  SETTING_FAMILIES,
  WORLD_SETTING_PLACES,
} from '../runtime/settingFamilies.ts'
import { QUALITY_LEVELS } from '../runtime/qualityLevels.ts'
import { QUALITY_GROUPS } from '../runtime/renderSettings.ts'
import { TEMPORAL_AA_LEVELS } from '../contracts/compilerAbi.ts'

test('every setting of the registry has its family, its group and a meaning', () => {
  for (const [name, { family, group, property }] of Object.entries(WORLD_SETTINGS_SCHEMA)) {
    assert.ok(family in SETTING_FAMILIES, `${name}: ${family}`)
    assert.equal(familyOfSetting(name), family, name)
    assert.ok(QUALITY_GROUPS.includes(group), `${name}: ${group}`)
    assert.ok(property.description.length > 8, `${name} has a meaning`)
  }
  for (const [family, { rules }] of Object.entries(SETTING_FAMILIES))
    for (const field of Object.keys(rules))
      assert.equal(WORLD_SETTINGS_SCHEMA[field]?.family, family, field)
})

test('the three settings outside the families stand in the family that covers their ground', () => {
  assert.deepEqual(
    Object.fromEntries(
      Object.keys(WORLD_SETTING_PLACES).map((name) => [name, familyOfSetting(name)]),
    ),
    { pixelError: 'cut', antialiasing: 'temporal', bounce: 'indirectLight' },
  )
  assert.deepEqual(WORLD_SETTINGS_SCHEMA.antialiasing!.property.enum, TEMPORAL_AA_LEVELS)
  assert.equal(WORLD_SETTINGS_SCHEMA.bounce!.property.type, 'boolean')
  assert.equal(familyOfSetting('noSuchSetting'), undefined)
})

test('every setting a quality level writes is published in the group that writes it', () => {
  for (const group of QUALITY_GROUPS)
    for (const values of Object.values(QUALITY_LEVELS[group]))
      for (const name of Object.keys(values))
        assert.equal(WORLD_SETTINGS_SCHEMA[name]?.group, group, `${group}: ${name}`)
})

test('a setting whose family acts through one module alone names it; every other names none', () => {
  const families = new Set<string>()
  for (const { family, module } of Object.values(WORLD_SETTINGS_SCHEMA))
    if (module) families.add(`${module}: ${family}`)
  assert.deepEqual(
    [...families],
    [
      'deformation: animation',
      'marks: marks',
      'vehicleSounds: vehicleSounds',
      'lightProfiles: lightProfile',
      'bakedLight: bakedLightVolume',
      'pathTracing: pathTracing',
      'bounce: translucentBounce',
      'hair: hairStrands',
      'volumes: densityVolumeRendering',
      'displacement: tessellation',
      'effects: motionBlur',
      'effects: depthOfField',
      'effects: bloom',
      'ambientOcclusion: ambientOcclusion',
      'cubeCaptures: cubeCapture',
      'sky: skyQuality',
    ],
  )
  assert.equal(WORLD_SETTINGS_SCHEMA.cloudsOn!.module, 'sky')
  // The motion blur's, the depth of field's and the bloom's act through their passes alone; the
  // Gaussian blur's reach the local exposure too.
  assert.equal(WORLD_SETTINGS_SCHEMA.bloomQuality!.module, 'effects')
  assert.equal(WORLD_SETTINGS_SCHEMA.gaussianSampleScale!.module, undefined)
  // The volumetric fog acts whatever the sky says: a session's opening and the fog spheres
  // read it.
  assert.equal(WORLD_SETTINGS_SCHEMA.fogSphereSupport!.module, undefined)
  assert.equal(WORLD_SETTINGS_SCHEMA.pixelError!.module, undefined)
})
