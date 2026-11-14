// The programs of the stages the cache's lighting runs after its fixed ones are asked with them, while those compile
// (`askLaterKernels`, `encodeLighting`): the shadows through the distance fields wherever the direct light is on — every
// image whose shadows are not traced lights through them —, the stochastic light's where its shadows may be traced; none
// where the budget refused the lighting's memory, which runs nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { installGpuDeviceLedger } from '../../../gpu/core/deviceLedger.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import type { SurfaceAtlases } from '../atlases.ts'
import { createSurfaceLighting, encodeLighting } from './surfaceLighting.ts'
import { lightingSettings } from './params.fixture.ts'

const LIMITS = {
  maxStorageBuffersPerShaderStage: 64,
  maxStorageTexturesPerShaderStage: 64,
  maxSampledTexturesPerShaderStage: 64,
  maxBindGroups: 8,
  maxBindingsPerBindGroup: 1000,
  maxUniformBuffersPerShaderStage: 32,
}

const traced = {
  ...lightingSettings,
  surfaceCacheDirectLightingHardwareRayTracing: true,
  surfaceCacheDirectLightingStochastic: true,
}

/** The first image of a cache lit with `settings` in a scene with acceleration structures or none, on a device whose
 *  budget admits nothing where `refused`: what it answered and the programs it asked, by name. */
function firstImage(
  settings: typeof lightingSettings,
  { structures = false, refused = false } = {},
) {
  const gpu = fakeDevice({ limits: LIMITS })
  const device = gpu.device as unknown as GPUDevice
  if (refused) installGpuDeviceLedger(device, { limit: () => 0 })
  const rt = {
    context: { rayTracingFile: structures ? () => new Promise(() => {}) : undefined },
    layout: { selectionRoots: [] },
  } as unknown as WebgpuPagesRuntime
  const atlases = { side: 128, compressed: false, light: WORD_LIGHT_FORMAT } as SurfaceAtlases
  const unread = undefined as never
  const outcome = encodeLighting(
    createSurfaceLighting(),
    rt,
    device,
    unread,
    unread,
    settings,
    atlases,
    unread,
    unread,
  )
  const asked = (name: string) =>
    gpu.bindGroupLayouts.some(({ label }) => label?.includes(`surface cache ${name}`))
  return { outcome, asked }
}

test('traced shadows asked: the field shadows every image lights through until they are traced, and the stochastic light, are asked with the fixed programs', () => {
  const { outcome, asked } = firstImage(traced, { structures: true })
  assert.equal(outcome, 'waiting', 'the fixed programs compile')
  assert.ok(
    asked('shadow through the global field'),
    'the fields shadow while the traced programs compile',
  )
  assert.ok(asked('stochastic direct light shading'), 'never a compile after the traced shadows')
  assert.ok(asked('stochastic direct light samples'))
})

test('traced shadows asked in a scene without acceleration structures: the field shadows alone, no stochastic light that would never run', () => {
  const { asked } = firstImage(traced)
  assert.ok(asked('shadow through the global field'))
  assert.equal(asked('stochastic direct light shading'), false)
})

test('a lighting whose memory the budget refused asks no later program: it runs none', () => {
  const { outcome, asked } = firstImage(lightingSettings, { refused: true })
  assert.equal(outcome, 'none')
  assert.equal(asked('shadow through the global field'), false)
})
