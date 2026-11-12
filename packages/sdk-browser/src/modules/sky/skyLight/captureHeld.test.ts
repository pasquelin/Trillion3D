// The sky light's programs hold the frames only before the session's first image (`askedPipelines`,
// `held`): made after it — a sky light that appears, a backdrop it reads — they are started, no frame
// held, the light reading the cube it had while its capture owes the view frames until they land;
// made before it, they are asked, as prepare's own are, and owe none (the hold waits for them).
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { pipelinesCompiling } from '../../../lighting/deferred/compileLedger.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { createSkyLightCapture } from './capture.ts'
import { skyLightInput } from './skyLightInput.fixture.ts'
import type { SkyLightInputs } from './captureInputs.ts'

/** A capture on a gated device whose session showed its first image or not (`held` its opposite),
 *  its light captured in real time with a backdrop shown (`prepareBackdrop`). */
function shownBackdrop(held: boolean) {
  const kit = gatedDevice()
  const capture = createSkyLightCapture(
    kit.device,
    () => {},
    DEFAULT_AIR_SHAPE,
    () => {},
    () => held,
  )
  const { part } = skyLightInput(kit.device, {})
  capture.prepareBackdrop({
    ...part,
    light: { ...part.light, realTimeCapture: true, mobility: 'movable' },
    quality: { ...part.quality, skyLightRealTimeCapture: true },
  } as SkyLightInputs['part'])
  /** Lands what compiles, as many times as the programs ask. */
  const landAll = async () => {
    for (let tries = 0; tries < 5 && !capture.ready; tries++) await kit.land()
    await kit.land()
  }
  return { ...kit, capture, landAll }
}

test('after the first image the sky light’s programs, its backdrop’s among them, hold no frame: the view is drawn on until they land', async () => {
  const { device, capture, landAll } = shownBackdrop(false)
  assert.equal(pipelinesCompiling(device), false, 'no frame held')
  assert.equal(capture.ready, false, 'compiling: the light reads the cube it had')
  assert.equal(capture.owed, true, 'the view drawn on until they land')
  await landAll()
  assert.equal(capture.ready, true)
  assert.equal(capture.owed, false, 'landed: nothing owed at rest')
  capture.dispose()
})

test('before the first image the sky light’s programs, its backdrop’s among them, hold the frames, as prepare’s own', async () => {
  const { device, capture, landAll } = shownBackdrop(true)
  assert.equal(pipelinesCompiling(device), true, 'the first image waits for them')
  assert.equal(capture.owed, false, 'held: the hold waits, no frame owed')
  await landAll()
  assert.equal(pipelinesCompiling(device), false)
  capture.dispose()
})
