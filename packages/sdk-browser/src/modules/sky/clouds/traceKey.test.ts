// The cloud trace key: what the view and the capture ask of the program, and the debug view's setup.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cloudDebugSetup, cloudSetupOf } from './cloudModes.ts'
import {
  captureCloudKey,
  cloudTraceKey,
  cloudTraceKeyText,
  type CloudTraceKey,
} from './traceExtraLayout.ts'
import { QUALITY } from './trace.fixture.ts'

const MARCHED = { rayMarchVolumeShadow: true }
const SEEN = { reflection: false, skyCapture: false, sunShadowsOnClouds: false, airless: false }

test('the view reads the sky light’s harmonics only in a scene with no air, and only with the distant sky light on', () => {
  const setup = cloudSetupOf(QUALITY)
  const key = (airless: boolean, quality = QUALITY) =>
    cloudTraceKey(quality, { ...SEEN, airless }, setup, MARCHED).skyLight
  assert.deepEqual([key(false), key(true)], [false, true])
  assert.equal(key(true, { ...QUALITY, cloudDistantSkyLight: false }), false)
})

test('the capture’s key has the sun’s shadow where it is shadowed, the harmonics where there is no air, never the lamps', () => {
  // The lamps are on in the quality settings, and still no lamp lights a capture.
  const key = (shadowed: boolean, airless: boolean) =>
    captureCloudKey({ ...QUALITY, cloudLocalLights: true }, shadowed, airless, MARCHED)
  for (const shadowed of [false, true])
    for (const airless of [false, true]) {
      const made = key(shadowed, airless)
      assert.deepEqual(
        [made.opaqueShadow, made.skyLight, made.localLights, made.emptySpace],
        [shadowed, airless, false, false],
        `shadowed ${shadowed}, airless ${airless}`,
      )
    }
  assert.equal(
    captureCloudKey(QUALITY, false, false, { rayMarchVolumeShadow: false }).volumeShadowMap,
    true,
  )
  assert.equal(key(false, false).volumeShadowMap, false, 'the default marches')
})

test('the trace writes the closest surface’s depth only where the haze is laid per pixel over two surfaces', () => {
  const two = { ...cloudSetupOf(QUALITY), minMaxDepth: true },
    one = { ...two, minMaxDepth: false }
  const key = (setup = two, frame = SEEN, quality = QUALITY) =>
    cloudTraceKey(quality, frame, setup, MARCHED).closestDepth
  const hazed = { ...QUALITY, cloudHighQualityAerial: true, cloudAerialPerspective: true }
  assert.equal(key(two, SEEN, hazed), true)
  assert.equal(key(), false, 'the haze is traced by the trace by default')
  assert.equal(key(one), false, 'one surface')
  assert.equal(key(two, { ...SEEN, airless: true }), false, 'no air to scatter the haze')
  assert.equal(key(two, { ...SEEN, skyCapture: true }), false, 'a capture lays its own')
  assert.equal(key(two, SEEN, { ...QUALITY, cloudHighQualityAerial: false }), false)
})

test('a debug view of the tracing is the main view’s alone, lit by neither the lamps nor the sun’s opaque shadow', () => {
  const setup = cloudSetupOf(QUALITY)
  const lit = { ...QUALITY, cloudLocalLights: true, cloudSampleLightShadowMap: true }
  const frame = { ...SEEN, sunShadowsOnClouds: true }
  const key = (cloudDebugView: (typeof QUALITY)['cloudDebugView'], seen = frame) =>
    cloudTraceKey({ ...lit, cloudDebugView }, seen, setup, MARCHED)
  const view = (k: CloudTraceKey) => [k.debugView, k.localLights, k.opaqueShadow]
  assert.deepEqual(view(key('none')), [0, true, true])
  assert.deepEqual(view(key('conservativeDensity')), [1, false, false])
  assert.deepEqual(view(key('emptySpaceSkipping')), [2, false, false])
  assert.equal(key('emptySpaceSkipping', { ...frame, reflection: true }).debugView, 0)
  assert.notEqual(cloudTraceKeyText(key('none')), cloudTraceKeyText(key('conservativeDensity')))
})

test('a debug view’s setup enlarges bilinearly and shows no fogged image to the translucent surfaces', () => {
  const setup = cloudSetupOf({ ...QUALITY, cloudFogLateOnTranslucent: true })
  assert.equal(setup.lateFogOnTranslucent, true)
  const debug = cloudDebugSetup(setup)
  assert.deepEqual(
    [debug.upsampling, debug.lateFogOnTranslucent, debug.mode, debug.lateFog],
    [0, false, setup.mode, setup.lateFog],
  )
})
