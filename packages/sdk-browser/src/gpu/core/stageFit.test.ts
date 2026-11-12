// A stage is counted from the entries its layouts are made of, kind by kind and stage by stage, against what its device grants — before
// any layout is made, so that one past the grant is never handed to the device, which refuses it and is lost.
import test from 'node:test'
import assert from 'node:assert/strict'
import { stagePastLimits } from './stageFit.ts'

const VERTEX = 1,
  FRAGMENT = 2
const texture = (binding: number, visibility: number): GPUBindGroupLayoutEntry => ({
  binding,
  visibility,
  texture: {},
})
const storage = (binding: number, visibility: number): GPUBindGroupLayoutEntry => ({
  binding,
  visibility,
  buffer: { type: 'read-only-storage' },
})
const deviceOf = (limits?: Record<string, number>) =>
  ({ limits }) as unknown as Pick<GPUDevice, 'limits'>

test("a pipeline's stages are counted over every group, each kind against its device's grant", () => {
  // Three sampled textures in the fragment stage (one seen by both stages), one in the vertex stage; a uniform buffer in the vertex stage.
  const groups = [
    [texture(0, FRAGMENT), texture(1, VERTEX | FRAGMENT), storage(2, FRAGMENT)],
    [texture(0, FRAGMENT), { binding: 1, visibility: VERTEX, buffer: {} }],
  ]
  assert.deepEqual(stagePastLimits(deviceOf({ maxSampledTexturesPerShaderStage: 2 }), groups), [
    '3 sampled textures in the fragment stage of 2',
  ])
  assert.deepEqual(stagePastLimits(deviceOf({ maxSampledTexturesPerShaderStage: 3 }), groups), [])
  assert.deepEqual(
    stagePastLimits(
      deviceOf({ maxSampledTexturesPerShaderStage: 3, maxUniformBuffersPerShaderStage: 0 }),
      groups,
    ),
    ['1 uniform buffers in the vertex stage of 0'],
  )
})

test("a device that lists no limit is held to WebGPU's guarantee; the storage buffers to the stage's own count", () => {
  const wide = [
    Array.from({ length: 17 }, (_, at) => texture(at, FRAGMENT)),
    Array.from({ length: 9 }, (_, at) => storage(at, VERTEX)),
  ]
  assert.deepEqual(stagePastLimits(deviceOf(), wide), [
    '9 storage buffers in the vertex stage of 8',
    '17 sampled textures in the fragment stage of 16',
  ])
  assert.deepEqual(
    stagePastLimits(
      deviceOf({
        maxSampledTexturesPerShaderStage: 17,
        maxStorageBuffersPerShaderStage: 10,
        maxStorageBuffersInVertexStage: 8,
      }),
      wide,
    ),
    ['9 storage buffers in the vertex stage of 8'],
  )
})
