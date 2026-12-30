// The kernels of the mirror rays sent whole to the triangles (`sceneKernels`): that of the rays to the sun beside the trace and the answer only where one may be cast.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sceneKernels } from './traceEncode.ts'

// Mutant: the kernel of the rays to the sun run whatever the image.
test('the kernel of the rays to the sun runs between the trace and the answer, where one may be cast alone', () => {
  const stage = { hit: () => 'hit', sun: () => 'sun', pipeline: () => 'answer' }
  const run = (sunCast: boolean) => sceneKernels({ stage: stage as never, sunCast })
  assert.deepEqual(run(true), ['hit', 'sun', 'answer'])
  assert.deepEqual(run(false), ['hit', 'answer'])
})
