// A sampled volume's domain let go (`release`): the record its images were handed, which names the
// grid's views and buffers, goes with the grid — a session that stopped its volumes holds none of
// what was retired.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { SAMPLED_LIGHTS_RULES } from '../../../../sdk-core/src/contracts/sampledLightsOptions.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { createSampledVolume, type SampledVolumeImage } from './volume.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

installGpuGlobals()

const IDENTITY = Array.from(IDENTITY_MATRIX4)

/** A device that keeps nothing of what it makes, so that what the volume lets go of is collected. */
function bareDevice() {
  const destroy = () => {}
  return {
    createBuffer: (descriptor: GPUBufferDescriptor) => ({ ...descriptor, destroy }),
    createTexture: (descriptor: GPUTextureDescriptor) => ({
      ...descriptor,
      destroy,
      createView: () => ({}),
    }),
    queue: { writeBuffer: () => {} },
  } as unknown as GPUDevice
}

const image = (): SampledVolumeImage => ({
  settings: resolveSettings(SAMPLED_LIGHTS_RULES, {
    sampledLights: true,
    sampledLightsVolume: true,
  }),
  width: 64,
  height: 32,
  near: 0.1,
  far: 100,
  image: 1,
  frame: 1,
  cut: false,
  previousViewProjection: IDENTITY,
  camera: {
    eye: [0, 0, 0],
    forward: [0, 0, -1],
    viewProj: IDENTITY,
    inverseViewProj: IDENTITY,
    projection: IDENTITY,
    perspective: true,
  },
  preExposure: 1,
  anisotropy: 0,
  lampSoftening: 0,
  sunRank: -1,
  lightCells: [1, 1],
})

// Fails where the release leaves the record the images were handed: it keeps the grid's views
// named as long as the volume lives.
test("a fog volume let go names none of its grid's views", async () => {
  const device = bareDevice()
  const volume = createSampledVolume(device)
  const views = (() => {
    const binding = volume.prepare(image())
    assert.ok(binding, 'the fog volume prepared')
    return [binding.samplesWrite, binding.samplesRead, binding.rays].map(
      (view) => new WeakRef(view),
    )
  })()
  volume.releaseFog()
  destroyRetired(device)
  assert.ok(await collectUntil(() => views.every((view) => !view.deref())), 'its views let go')
})
