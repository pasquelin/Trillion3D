import type { ResourceAllocator } from './resourceAllocator.ts'

/** A device whose buffers are their descriptors, destroyed by nothing: what the held sets' tests
 *  make their sets on (`ensureSet`). */
export const device = {
  createBuffer: (descriptor: GPUBufferDescriptor) => ({ ...descriptor, destroy() {} }),
} as unknown as GPUDevice

/** The making of a set of words: one storage buffer of 64 bytes. */
export const allocate = (allocator: ResourceAllocator) => ({
  words: allocator.buffer('words', 64, 'storage'),
})
