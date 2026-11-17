// The stochastic direct light an image hands its passes (`stochasticOf`) is the state's record, written in place at each
// image once its memory is made — its programs, its memory, the half of its history the image reads and the blend —, where
// each image made a new record of them; and the record goes with the memory it names. Measured as the optimiser compiles it,
// escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): a record made an image weighs
// sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { SurfaceAtlasSettings } from '../../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { pipelinesSettled, type LandingGate } from '../../deferred/compileLedger.ts'
import { lightingSettings } from './params.fixture.ts'
import { shapeOf } from './params.ts'
import { ensureStochastic } from './resources.ts'
import { createSurfaceLighting, stochasticOf } from './surfaceLighting.ts'

const LIMITS = {
  maxStorageBuffersPerShaderStage: 64,
  maxStorageTexturesPerShaderStage: 64,
  maxSampledTexturesPerShaderStage: 64,
  maxBindGroups: 8,
  maxBindingsPerBindGroup: 1000,
  maxUniformBuffersPerShaderStage: 32,
}

const settings = {
  ...lightingSettings,
  surfaceAtlasDirectLighting: true,
  surfaceAtlasDirectLightingStochastic: true,
  surfaceAtlasDirectLightingStochasticTemporal: true,
} as SurfaceAtlasSettings

/** The frame gate the kernels' landing tells: nothing to draw again here. */
const NO_GATE: LandingGate = { resourcesChanged() {} }

test('the stochastic light an image hands its passes is the state’s record, written in place: it allocates nothing', async () => {
  const device = fakeDevice({ limits: LIMITS }).device as unknown as GPUDevice
  const state = createSurfaceLighting()
  const shape = shapeOf(settings, 1024, false, WORD_LIGHT_FORMAT, state.shape)
  const image = () => stochasticOf(state, device, shape, settings, 'grey', true, NO_GATE)
  for (;;) {
    image()
    const pending = pipelinesSettled(device)
    if (!pending) break
    await pending
  }
  const first = image()
  assert.ok(first, 'the programs compiled and the memory made')
  assert.equal(first.buffers, state.stochasticBuffers, 'the state’s memory')
  assert.equal(first.temporal, true)
  state.stochasticRead = 1
  assert.equal(image(), first, 'the same record')
  assert.equal(first.read, 1, 'the half of the history this image reads, written in place')
  let other = 0
  const bytes = grown(() => {
    if (image() !== first) other++
  }, [stochasticOf, ensureStochastic])
  assert.equal(other, 0, 'the same record at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  assert.equal(stochasticOf(state, device, shape, settings, 'grey', false, NO_GATE), undefined)
  assert.equal(state.stochastic, undefined, 'the record goes with the memory it names')
})
