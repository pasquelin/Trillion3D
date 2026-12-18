import test from 'node:test'
import assert from 'node:assert/strict'
import { probeExplorerCapabilities } from './capabilityProbe.ts'
import { grantedGpuFeatures } from '../gpu/core/gpuCaps.ts'
import { requestExplorerDevice } from './gpuDevice.ts'
import type { ExplorerSession } from './session.ts'

/** An adapter offering `offered`; its device grants exactly what was asked. */
function adapterOffering(offered: string[], limits: Record<string, number> = {}) {
  const asked: GPUFeatureName[][] = []
  const limitsAsked: Record<string, number>[] = []
  const adapter = {
    features: new Set(offered),
    limits,
    requestDevice: async ({ requiredFeatures = [], requiredLimits = {} }: GPUDeviceDescriptor) => {
      asked.push([...requiredFeatures])
      limitsAsked.push(requiredLimits as Record<string, number>)
      return { features: new Set(requiredFeatures) } as unknown as GPUDevice
    },
  } as unknown as GPUAdapter
  return { adapter, asked, limitsAsked }
}

const OFFERED = [
  'shader-f16',
  'float32-filterable',
  'subgroups',
  'texture-compression-bc',
  'depth-clip-control',
]

// The features asked: every one the adapter offers, or those the URL does not force off
// (`?trillion3dGpuFeaturesOff=subgroups,%20shader-f16`, as written: a name keeps its spaces).
for (const [name, off, kept] of [
  [
    'the device asks exactly the optional features the adapter offers, and publishes them',
    [],
    [
      'subgroups',
      'shader-f16',
      'depth-clip-control',
      'float32-filterable',
      'texture-compression-bc',
    ],
  ],
  [
    'a feature the URL forces off is neither asked for nor published',
    ['subgroups', ' shader-f16'],
    ['depth-clip-control', 'float32-filterable', 'texture-compression-bc'],
  ],
] as const)
  test(name, async () => {
    const { adapter, asked } = adapterOffering(OFFERED)
    const device = await requestExplorerDevice(adapter, [...off])
    assert.deepEqual(asked, [kept])
    assert.deepEqual(grantedGpuFeatures(device), kept)
  })

/** The limits a device asks of an adapter offering no optional feature and `limits`. */
async function limitsAskedOf(limits: Record<string, number>) {
  const { adapter, limitsAsked } = adapterOffering([], limits)
  await requestExplorerDevice(adapter, [])
  return limitsAsked[0]
}

test("the device asks the adapter's own colour bytes per sample, above or at WebGPU's default", async () => {
  for (const offered of [128, 64, 32]) {
    const asked = await limitsAskedOf({ maxColorAttachmentBytesPerSample: offered })
    assert.equal(asked.maxColorAttachmentBytesPerSample, offered)
  }
})

// The stages past WebGPU's guaranteed 16 sampled textures are granted their optional readers by the device's limit (`BLEND_TEXTURE_FEATURES`),
// and every pass drawn over a part of the blend group fits each rung of those grants (`modules/water/waterFit.test.ts`): the device asks
// all its adapter offers, which the grants spend.
test('the device asks every sampled texture a stage its adapter offers', async () => {
  for (const offered of [48, 30, 26, 23, 17, 16]) {
    const asked = await limitsAskedOf({
      maxSampledTexturesPerShaderStage: offered,
      maxTextureDimension2D: 16384,
    })
    assert.equal(asked.maxSampledTexturesPerShaderStage, offered)
    assert.equal(asked.maxTextureDimension2D, 16384, 'an uncapped limit: all offered')
  }
})

// The shadow maps' masked patches bind nine storage buffers in the vertex stage: the device asks the
// adapter's own count of them, as of the storage buffers a stage, and asks none from an adapter that
// has no such limit.
test("the device asks the adapter's own storage buffers a vertex stage, where it has the limit", async () => {
  for (const offered of [16, 9, 8]) {
    const asked = await limitsAskedOf({
      maxStorageBuffersPerShaderStage: 16,
      maxStorageBuffersInVertexStage: offered,
    })
    assert.equal(asked.maxStorageBuffersInVertexStage, offered)
  }
  const asked = await limitsAskedOf({ maxStorageBuffersPerShaderStage: 16 })
  assert.equal('maxStorageBuffersInVertexStage' in asked, false)
})

test('the session says which optional features its WebGPU device was granted', async () => {
  const said: [string, Record<string, unknown> | undefined][] = []
  const session = {
    options: {
      gpuDevice: { features: new Set(['subgroups', 'timestamp-query']) } as unknown as GPUDevice,
    },
    scope: 'test',
    emit: () => {},
    diagnose: (_phase: string, message: string, context?: Record<string, unknown>) =>
      said.push([message, context]),
  } as unknown as ExplorerSession
  await probeExplorerCapabilities(session)
  const granted = said.find(([message]) => message === 'WebGPU device granted')
  assert.deepEqual(granted?.[1]?.features, ['timestamp-query', 'subgroups'])
})
