// The sky light's programs hold the frames only before the session's first image (`askedPipelines`,
// `askedWhileLoading`): made after it — a sky light that appears, a backdrop it reads, the clouds it
// traces, a capture made again for another shape of the air — they are started, no frame held, the
// light reading the cube it had while its capture owes the view frames until they land; made before
// it, they are asked, as prepare's own are, and owe none (the hold waits for them).
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { noteFirstImage, pipelinesCompiling } from '../../../lighting/deferred/compileLedger.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { KEY } from '../clouds/trace.fixture.ts'
import { createSkyLightCapture } from './capture.ts'
import { createSkyLightPipelines } from './pipelines.ts'
import { skyLightInput } from './skyLightInput.fixture.ts'
import type { SkyLightInputs } from './captureInputs.ts'

/** A capture on a gated device whose session showed its first image or not (`shown`), its light
 *  captured in real time with a backdrop shown (`prepareBackdrop`). */
function shownBackdrop(shown: boolean) {
  const kit = gatedDevice()
  if (shown) noteFirstImage(kit.device)
  const capture = createSkyLightCapture(kit.device, () => {}, DEFAULT_AIR_SHAPE, () => {})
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
  const { device, capture, landAll } = shownBackdrop(true)
  assert.equal(pipelinesCompiling(device), false, 'no frame held')
  assert.equal(capture.ready, false, 'compiling: the light reads the cube it had')
  assert.equal(capture.owed, true, 'the view drawn on until they land')
  await landAll()
  assert.equal(capture.ready, true)
  assert.equal(capture.owed, true, 'landed between two images: the image after it is drawn')
  assert.equal(capture.owed, false, 'drawn: nothing owed at rest')
  capture.dispose()
})

test('before the first image the sky light’s programs, its backdrop’s among them, hold the frames, as prepare’s own', async () => {
  const { device, capture, landAll } = shownBackdrop(false)
  assert.equal(pipelinesCompiling(device), true, 'the first image waits for them')
  assert.equal(capture.owed, false, 'held: the hold waits, no frame owed')
  await landAll()
  assert.equal(pipelinesCompiling(device), false)
  capture.dispose()
})

// The clouds the capture traces: a key first wanted after the first image — a sky light that
// appears in a cloudy scene, a capture made again, a quality of the clouds written — is started,
// the capture keeping its cube and owing the view frames until it lands.
test('the capture’s tracing of the clouds, first wanted after the first image, holds no frame: the view is drawn on until it lands; before it, the frames wait', async () => {
  for (const shown of [true, false]) {
    const { device, land } = gatedDevice()
    if (shown) noteFirstImage(device)
    const made = createSkyLightPipelines(device, () => {}, DEFAULT_AIR_SHAPE)
    const compiling = () => pipelinesCompiling(device) || made.compiling()
    for (let tries = 0; tries < 5 && compiling(); tries++) await land()
    const { pipeline } = made.cloudTrace(KEY)
    assert.equal(pipeline.ready, false, 'compiling: the faces draw no cloud yet')
    assert.equal(pipelinesCompiling(device), !shown, shown ? 'no frame held' : 'held')
    assert.equal(made.compiling(), shown, shown ? 'the view drawn on' : 'the hold waits')
    await land()
    assert.equal(pipeline.ready, true)
    assert.equal(made.compiling(), shown, 'landed: the image after it drawn where it was started')
    assert.equal(compiling(), false, 'drawn: nothing held, nothing owed')
  }
})
