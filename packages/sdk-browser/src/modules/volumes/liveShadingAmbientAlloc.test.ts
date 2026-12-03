// A volume whose occlusion is off — the defaults leave it off — makes nothing at each image
// (`ambientOcclusionOf`): its texture, held by the key its record holds (`VolumeResources.aoKey`),
// is let go at the first image by that key alone, another volume's kept, and the images after ask
// nothing of the view's held resources — where each image walked every one of them with a closure
// and a key made for each. Measured as the optimiser compiles it, escape analysis off, on a process
// of its own (`heapGrowth.fixture.ts`, imported first): an object made an image weighs sixteen
// bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { ambientOcclusionOf } from './liveShadingAmbient.ts'
import type { State } from './liveShadingState.ts'

installGpuGlobals()

test('a volume whose occlusion is off lets its texture go once, then asks nothing at each image', () => {
  const { device } = fakeDevice()
  const texture = () =>
    device.createTexture({
      size: [4, 4, 4],
      dimension: '3d',
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
  // The view holds the occlusion of `smoke`, that of a volume named `smoke:2`, and the rest of an
  // image's resources.
  const caches = new Map([
    ['ao:smoke:', texture()],
    ['ao:smoke:2:', texture()],
  ])
  for (let k = 0; k < 16; k++) caches.set(`smoke:${k}`, texture())
  const held = { device, caches, buffers: new Map(), steps: new Map() } as unknown as State
  const ask = {
    held,
    device,
    encoder: {} as GPUCommandEncoder,
    pipeline: undefined,
    resolution: [8, 8, 8],
    lodFactor: 1,
    key: 'ao:smoke:',
    label: 'smoke occlusion',
    holdout: false,
    // Every setting at 0: the occlusion off.
    settings: () => 0,
    indirectMode: 0,
    existenceOf: () => undefined,
    groupOf: () => ({}) as GPUBindGroup,
  }
  assert.equal(ambientOcclusionOf(ask), undefined)
  assert.equal(caches.has('ao:smoke:'), false, 'its texture let go')
  assert.equal(caches.has('ao:smoke:2:'), true, "another volume's kept")
  const bytes = grown(() => void ambientOcclusionOf(ask))
  assert.equal(caches.size, 17, 'nothing else let go')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
