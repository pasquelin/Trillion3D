// The mean of a reference's samples (`referenceMean.ts`): its targets at the lit target's size, each
// destroyed with it; a device that cannot make them refuses the reference by name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { createReferenceMean } from './referenceMean.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

installGpuGlobals()

/** A device that makes what it is asked and reports `refused` at its error scope, and the labels it
 *  made and destroyed. */
function device(refused: GPUError | null) {
  const made: string[] = [],
    destroyed: string[] = []
  const object = (label = '') => (
    made.push(label),
    { label, destroy: () => void destroyed.push(label), createView: () => ({ label }) }
  )
  const gpu = {
    pushErrorScope() {},
    popErrorScope: async () => refused,
    createTexture: ({ label }: GPUTextureDescriptor) => object(label),
    createBuffer: ({ label }: GPUBufferDescriptor) => object(label),
    createShaderModule: () => ({}),
    createComputePipelineAsync: async () => ({}),
  }
  return { gpu: gpu as unknown as GPUDevice, made, destroyed }
}

const runtime = (gpu: GPUDevice) =>
  ({ gpu: { device: gpu, hdrTexture: { width: 4112, height: 2294 } } }) as WebgpuPagesRuntime

test('the mean makes three sums, the mean and its share, and destroys every one of them', async () => {
  const { gpu, made, destroyed } = device(null)
  const mean = await createReferenceMean(runtime(gpu))
  assert.equal(made.length, 5)
  mean.destroy()
  assert.deepEqual(destroyed.sort(), made.sort())
})

test('a device that cannot make the sums refuses the reference by name, nothing left made', async () => {
  const { gpu, made, destroyed } = device({ message: 'out of memory' } as GPUError)
  await assert.rejects(createReferenceMean(runtime(gpu)), {
    code: 'REFERENCE_TOO_LARGE',
    details: { width: 4112, height: 2294, bytes: 4112 * 2294 * 20, reason: 'out of memory' },
  })
  assert.deepEqual(destroyed.sort(), made.sort())
})
