// A diagnostic run whose output comes back unread fails naming it, never as a TypeError on the
// missing words: here an output too short to read (`readGpuBuffer` reads nothing under four bytes),
// on a device that records nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { computeReadback } from './computeReadback.ts'

test('an output not read back fails naming it', async () => {
  const usage = globalThis as { GPUBufferUsage?: unknown }
  usage.GPUBufferUsage ??= { STORAGE: 0x80, COPY_SRC: 0x4, COPY_DST: 0x8 }
  const pass = { setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, end() {} }
  const device = {
    createBuffer: () => ({ destroy() {} }),
    createBindGroup: () => ({}),
    createCommandEncoder: () => ({ beginComputePass: () => pass, finish: () => ({}) }),
    queue: { submit() {} },
  } as unknown as GPUDevice
  const pipeline = { getBindGroupLayout: () => ({}) } as unknown as GPUComputePipeline
  for (const words of ['f32', 'u32'] as const)
    await assert.rejects(computeReadback(device, pipeline, 0, 1, { words }), {
      message: 'the output was not read back',
    })
})
