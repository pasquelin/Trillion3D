// The limits a kit device lists (`limitRules.ts`, `deviceLimits`): every one of WebGPU's, at the
// specification's default where its test granted none, so no engine code under test reads one as
// missing — a texture past the default side is refused as on a browser's device —; a storage
// binding no larger than the largest buffer granted; each stage's own storage counts the shader
// stages', unless granted their own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sizedTexture } from '../../../packages/sdk-browser/src/gpu/core/sizedTexture.ts'
import { fakeDevice } from './fakeDevice.ts'
import { WEBGPU_DEFAULT_LIMITS } from './limitRules.ts'

/** A sampled texture of 8-bit colour, as `sizedTexture` makes one. */
const SPEC = { label: 'sized', format: 'rgba8unorm', usage: 0x04 } as const

/** The limits of a kit device granted `granted`. */
const limitsOf = (granted?: Record<string, number>) =>
  fakeDevice(granted && { limits: granted }).device.limits

// Mutant: the 2D side left out of the table, red on the texture past it.
test('a device granted nothing lists every WebGPU limit at its default; the engine reads them', () => {
  const { device } = fakeDevice()
  const limits = device.limits as unknown as Record<string, number>
  for (const [name, value] of Object.entries(WEBGPU_DEFAULT_LIMITS))
    assert.equal(limits[name], value, name)
  assert.equal(sizedTexture(device, undefined, [8193, 16], SPEC), undefined, 'past the side')
  assert.ok(sizedTexture(device, undefined, [8192, 16], SPEC), 'the side itself is made')
})

// Mutant: the binding left at its default, red on the smaller buffer.
test('a storage binding is never larger than the largest buffer its test granted', () => {
  assert.equal(limitsOf({ maxBufferSize: 1 << 20 }).maxStorageBufferBindingSize, 1 << 20)
  const both = limitsOf({ maxBufferSize: 1 << 20, maxStorageBufferBindingSize: 1 << 19 })
  assert.equal(both.maxStorageBufferBindingSize, 1 << 19, 'its own where granted')
  assert.equal(limitsOf({ maxBufferSize: 1 << 30 }).maxStorageBufferBindingSize, 134_217_728)
})

test('each stage’s own storage counts are the shader stages’, unless granted their own', () => {
  const stages = (limits: GPUSupportedLimits) => [
    limits.maxStorageBuffersInVertexStage,
    limits.maxStorageBuffersInFragmentStage,
    limits.maxStorageTexturesInVertexStage,
    limits.maxStorageTexturesInFragmentStage,
  ]
  const shared = { maxStorageBuffersPerShaderStage: 10, maxStorageTexturesPerShaderStage: 8 }
  assert.deepEqual(stages(limitsOf(shared)), [10, 10, 8, 8])
  const own = limitsOf({ maxStorageBuffersPerShaderStage: 9, maxStorageBuffersInFragmentStage: 8 })
  assert.deepEqual(stages(own), [9, 8, 4, 4])
})
