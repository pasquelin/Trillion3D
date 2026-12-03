// A pool whose kernels the device refuses lets go of what it made, and the pool asked next compiles
// only what was refused: the kernels compiled beside the refused ones — the finish pass's — are kept,
// never compiled twice (`compilePool`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createBounceCascades } from '../../../../../sdk-core/src/bounce/cascades.ts'
import { createBouncePool } from './pool.ts'

test('a pool whose own kernels are refused lets go of its buffers, and the next compiles only those again', async () => {
  const { device } = fakeDevice()
  const parts = {
    grid: device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.STORAGE,
    }),
    published: device
      .createTexture({
        size: [8, 8],
        format: 'rgba32float',
        usage: GPUTextureUsage.STORAGE_BINDING,
      })
      .createView(),
    queue: device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE }),
    surfaceMarks: true,
    adaptive: false,
  }
  const cascades = { ...createBounceCascades([0, 0, 0, 10, 10, 10]), probes: 64 }
  // Each entry point's compiles, the pool's first refused once.
  const asked = new Map<string, number>()
  let refused = false
  const compile = device.createComputePipelineAsync.bind(device)
  device.createComputePipelineAsync = (descriptor) => {
    const entry = descriptor.compute.entryPoint ?? ''
    asked.set(entry, (asked.get(entry) ?? 0) + 1)
    if (entry !== 'clearWork' || refused) return compile(descriptor)
    refused = true
    return Promise.reject(new Error('refused'))
  }
  // The buffers made, and those let go.
  const made: GPUBuffer[] = [],
    released = new Set<GPUBuffer>()
  const createBuffer = device.createBuffer.bind(device)
  device.createBuffer = (descriptor) => {
    const buffer = createBuffer(descriptor),
      destroy = buffer.destroy.bind(buffer)
    buffer.destroy = () => void (released.add(buffer), destroy())
    made.push(buffer)
    return buffer
  }
  await assert.rejects(createBouncePool(device, cascades, parts), /refused/)
  assert.deepEqual(
    made.filter((buffer) => !released.has(buffer)).map(({ label }) => label),
    [],
    'every buffer the refused pool made, its marks’ too, let go',
  )
  const pool = await createBouncePool(device, cascades, parts)
  assert.equal(asked.get('clearWork'), 2, 'the refused kernels compiled again')
  assert.equal(asked.get('sizeSlots'), 1, 'the finish pass’s, compiled beside them, kept')
  pool.dispose()
})
