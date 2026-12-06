// The forward sun's field shadow the water reads is one record a view, written again at each image
// (`forwardFieldSun`): its sun found by a loop over the run, no closure made — where each image made
// the record, a closure to find its sun and two for the stages' refusals; and no context is made for
// those refusals, started apart (`startWaterStages`), which read the runtime: 40 bytes an image. Measured
// as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): an object made an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { pipelinesSettled } from '../../../../lighting/deferred/compileLedger.ts'
import { createPreparedField, fieldViewOf } from './fieldShadowKit.ts'
import { forwardFieldSun } from './fieldShadowWater.ts'

test('the water’s forward field sun, asked at each image, is found with nothing allocated', async () => {
  const gpu = fakeDevice({ limits: { maxStorageBuffersPerShaderStage: 16 } })
  const device = gpu.device as unknown as GPUDevice
  const rt = {
    gpu: {},
    run: { frame: 5, gate: { resourcesChanged() {} } },
    lights: {
      lampsOn: true,
      pagedShadow: { plan: { projected: [{ id: 'moon' }, { id: 'sun' }] } },
      store: { forwardDirectionalSlot: 3, slotOf: (id: string) => (id === 'sun' ? 3 : 1) },
    },
    diag: { engineDiagnostic() {} },
  } as unknown as WebgpuPagesRuntime
  const mine = fieldViewOf(rt.gpu, device)
  const prepared = (mine.prepared = createPreparedField())
  prepared.frame = 5
  prepared.count = 2
  prepared.suns[0]!.layer = 0
  prepared.suns[1]!.layer = 1
  // The water's stages compiled on the fake device.
  for (;;) {
    forwardFieldSun(rt, device)
    const pending = pipelinesSettled(device)
    if (!pending) break
    await pending
  }
  const sun = forwardFieldSun(rt, device)
  assert.ok(sun, 'the run holds the forward sun')
  assert.equal(sun.entry, prepared.suns[1], 'the sun the forward slot names')
  let other = 0
  const bytes = grown(() => {
    if (forwardFieldSun(rt, device) !== sun) other++
  }, [forwardFieldSun])
  assert.equal(other, 0, 'the same record at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  // The lights off: the buffer holds no sun for the water to be shaded by (`shiningSunSlot`).
  rt.lights.lampsOn = false
  assert.equal(forwardFieldSun(rt, device), undefined, 'the lights off: no forward sun')
})
