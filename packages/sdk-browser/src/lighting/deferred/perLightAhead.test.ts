// The per-light pipelines of a lit program compile beside the program, never after it (#1677): prepare asks them while the lit
// program it asks compiles still, so the held compiles prepare waits for hold them, and the first image finds them made. A scene
// like the car studio — local lights, no sun, a lobed surface, narrow lists — took them at its first frames, after the program landed,
// the image held on them seconds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createDeferredLighting } from './deferred.ts'
import { pipelinesSettled } from './compileLedger.ts'

/** The car studio's lights' key: shadowed local lights, no sun, no contact shadow, profile, cube or capture; lobes kept. */
const STUDIO = {
  lights: {} as GPUBuffer,
  narrow: true,
  sunless: true,
  contactless: true,
  channelless: true,
  profileless: true,
  cubeless: true,
  captureless: true,
}

/** The labels of the shader modules `gpu` made that are the per-light passes': `_LOCAL_UNBATCHED_`, `_LOCAL_ONE_`, `_PER_LIGHT_`. */
const perLightModules = (labels: string[]) =>
  labels.filter((label) => /_(LOCAL_UNBATCHED|LOCAL_ONE|PER_LIGHT)_/.test(label)).sort()

test('prepare asks the per-light pipelines while the lit program compiles: the held compiles it waits for leave them made for the first image', async () => {
  const gpu = fakeDevice(),
    { device } = gpu
  const labels: string[] = []
  const createShaderModule = device.createShaderModule.bind(device)
  device.createShaderModule = (descriptor) => {
    labels.push(descriptor.label ?? '')
    return createShaderModule(descriptor)
  }
  const lighting = await createDeferredLighting(device, () => {})
  // Prepare's ask, the program not compiled yet: its compile is what the caller holds the first image on.
  const compiling = lighting.askPerLight(STUDIO, true)
  assert.ok(compiling instanceof Promise, 'the lit program compiles')
  await compiling
  // Prepare's wait: the compiles the first image waits for.
  await pipelinesSettled(device, true)
  assert.equal(lighting.perLightDraws(STUDIO, true), true, 'the first frame finds them made')
  const prefix = 'DIRECT_NARROW_SUNLESS_CONTACTLESS_CHANNELLESS_PROFILELESS_CUBELESS_CAPTURELESS'
  assert.deepEqual(
    perLightModules(labels),
    [
      `${prefix}_LOCAL_ONE_COMPLEX`,
      `${prefix}_LOCAL_ONE_SIMPLE`,
      `${prefix}_LOCAL_ONE_SINGLE`,
      `${prefix}_LOCAL_UNBATCHED_COMPLEX`,
      `${prefix}_LOCAL_UNBATCHED_SIMPLE`,
      `${prefix}_LOCAL_UNBATCHED_SINGLE`,
    ],
    'the exact program’s packed set alone: no per-light draw of masks of their own, no other key',
  )
  await lighting.settle()
})
