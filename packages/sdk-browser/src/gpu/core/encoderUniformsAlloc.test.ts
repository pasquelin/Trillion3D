// A run of an encode makes nothing (`createUniformPool`, `next`): its encoder is found by a loop,
// its rank in the list of ranks, its answer one record written again — where each run made a closure
// to find its encoder and its answer, and each encoder filtered the owners into a new list and kept
// its ranks in a list of its own. An encoder still makes its owner and the release of its settle:
// an image of thirty-two runs costs what an image of one does. Measured as the optimiser compiles it,
// escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an object
// made a run weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createUniformPool } from './encoderUniforms.ts'
import { dropSubmitted, openEncoder } from './frameRetire.ts'

;(globalThis as { GPUBufferUsage?: unknown }).GPUBufferUsage ??= { UNIFORM: 64, COPY_DST: 8 }

test('the runs of an encode make nothing: an image of many runs costs what one of one run does', () => {
  const device = { createBuffer: () => ({ destroy() {} }) } as unknown as GPUDevice
  const pool = createUniformPool('u', 16)
  const image = (runs: number) => () => {
    const at = openEncoder(device, () => ({}) as GPUCommandEncoder)
    for (let k = 0; k < runs; k++) pool.next(device, at)
    dropSubmitted(at)
  }
  const at = openEncoder(device, () => ({}) as GPUCommandEncoder)
  assert.equal(pool.next(device, at), pool.next(device, at), 'one answer, written again')
  dropSubmitted(at)
  const one = grown(image(1), [pool.next])
  const many = grown(image(32), [pool.next])
  assert.ok(
    many - one < SAMPLES * 16,
    `${many - one} bytes more over ${SAMPLES} images of 32 runs than of one`,
  )
})
