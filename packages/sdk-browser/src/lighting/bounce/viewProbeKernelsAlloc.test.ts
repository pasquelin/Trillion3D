// An ask of the view probes' kernels while their set compiles creates nothing
// (`viewProbeKernelsOf`): the probes' set walked in place, the occlusion's source and the scene
// stages' keys kept on the shape — asked at each image, for seconds on a cold driver — measured as
// the optimiser compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`,
// imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { viewProbeKernelsOf } from '../../modules/bounce/kit.fixture.ts'
import { viewProbeSettings } from '../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'
import { traceSceneEntries } from '../../modules/bounce/viewProbes/traceSceneWgsl.ts'
import { createViewProbeStore } from './screen/store.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'

test('an ask of the kernels while they compile creates nothing, the probes traced a share an image or not', () => {
  // The meshes' stage reads more storage buffers than WebGPU's default, as the engine's device is granted.
  const device = fakeDevice({ limits: { maxStorageBuffersPerShaderStage: 16 } }).device as GPUDevice
  const kernels = viewProbeKernelsOf(createViewProbeStore())
  const settings = viewProbeSettings({ viewProbes: 'ultra', viewProbeAmortizedTracing: true })
  const layout = device.createBindGroupLayout({
    entries: traceSceneEntries(settings.values.viewProbeHeightFogOnGI, WORD_LIGHT_FORMAT, false),
  })
  const set = {
    features: { light: WORD_LIGHT_FORMAT },
    cast: { traceScene: { layout } },
  } as unknown as Parameters<typeof kernels.meshesFor>[2]
  // The compiles asked land after the test's synchronous measure: every ask finds them compiling.
  const ask = () => {
    if (kernels.kernelsFor(device, settings, WORD_LIGHT_FORMAT)) throw new Error('made')
    kernels.occlusionFor(device, settings)
    kernels.tracedMakerFor(device, settings, WORD_LIGHT_FORMAT)
    kernels.tracedKeyOf(settings, WORD_LIGHT_FORMAT)
    kernels.meshesFor(device, settings, set)
  }
  ask()
  const bytes = grown(ask, [ask]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an ask`)
})
