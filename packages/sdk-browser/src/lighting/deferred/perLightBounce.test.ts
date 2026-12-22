// The bounce's lit programs are no image's to wait for, the first one included (#1677): on the per-light path, before the session's
// first image, the frame's entry asks the per-light pipelines of the program a key with the probes' grid binds (`askPerLight`) without
// holding a frame — the bounce program compiling gives the caller nothing to hold on, the pipelines of one compiled are started, the
// images lit by the batched loop meanwhile. A key without the grid still holds the first image on its program, as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createDeferredLighting } from './deferred.ts'
import { recorder } from './recorder.fixture.ts'
import { pipelinesCompiling, pipelinesSettled } from './compileLedger.ts'

/** The lights' key of the first image: no light takes a shadow. */
const BEFORE = { lobeless: true, unshadowed: true, rectless: true }
/** The key of a scene with a shadowed local light. */
const LAMP = { lobeless: true, rectless: true }
/** That key lit with the bounce: the probes' grid named. */
const BOUNCED = { lights: {} as GPUBuffer, ...LAMP, bounceGrid: {} as GPUBuffer }

/** A lighting on a device whose session has not shown its first image: one image drawn under `BEFORE`, its compiles landed. */
async function loadingLighting() {
  const gpu = fakeDevice(),
    { device } = gpu
  const lighting = await createDeferredLighting(device, () => {})
  const { draw } = recorder(gpu, lighting)
  draw(BEFORE)
  await lighting.settle()
  await pipelinesSettled(device)
  return { device, lighting }
}

test('before the first image, the bounce program compiling gives the entry nothing to hold the frames on; the program without the grid does', async () => {
  const { device, lighting } = await loadingLighting()
  assert.equal(lighting.askPerLight(BOUNCED, true), undefined, 'the bounce program: nothing')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits on the device')
  assert.ok(
    lighting.askPerLight({ lights: {} as GPUBuffer, ...LAMP }, true) instanceof Promise,
    'the program without the grid: its compile, which the first image waits for',
  )
  await lighting.settle()
  await pipelinesSettled(device)
})

test('before the first image, the per-light pipelines of a compiled bounce program are started, no frame held, and land', async () => {
  const { device, lighting } = await loadingLighting()
  lighting.askBounce(BOUNCED)
  await pipelinesSettled(device)
  assert.equal(lighting.perLightDraws(BOUNCED, true), false, 'not compiled before the ask')
  lighting.askPerLight(BOUNCED, true)
  assert.equal(pipelinesCompiling(device), false, 'no frame waits on the device')
  await pipelinesSettled(device)
  assert.equal(lighting.perLightDraws(BOUNCED, true), true, 'started: they landed')
})
