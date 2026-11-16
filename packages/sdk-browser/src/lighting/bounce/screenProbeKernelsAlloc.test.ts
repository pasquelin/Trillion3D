// An ask of the screen probes' kernels while their set compiles creates nothing
// (`screenProbeKernelsOf`): the probes' set walked in place, the occlusion's source and the scene
// stages' keys kept on the shape — asked at each image, for seconds on a cold driver — measured as
// the optimiser compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`,
// imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { screenProbeKernelsOf } from '../../modules/bounce/kit.fixture.ts'
import { screenProbeSettings } from '../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { createScreenProbeStore } from './screen/store.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'

test('an ask of the kernels while they compile creates nothing', () => {
  const { device } = fakeDevice()
  const kernels = screenProbeKernelsOf(createScreenProbeStore())
  const settings = screenProbeSettings({ screenProbes: 'ultra' })
  // The compiles asked land after the test's synchronous measure: every ask finds them compiling.
  const ask = () => {
    if (kernels.kernelsFor(device, settings, WORD_LIGHT_FORMAT)) throw new Error('made')
    kernels.occlusionFor(device, settings)
    kernels.tracedMakerFor(device, settings, WORD_LIGHT_FORMAT)
    kernels.tracedKeyOf(settings, WORD_LIGHT_FORMAT)
  }
  ask()
  const bytes = grown(ask, [ask]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an ask`)
})
