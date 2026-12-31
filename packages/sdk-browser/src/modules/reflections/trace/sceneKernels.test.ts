// The kernels of the mirror rays sent whole to the triangles (`sceneKernels`): that of the rays to the sun beside the trace and the answer only where one may be cast.
import test from 'node:test'
import assert from 'node:assert/strict'
import { REFLECTION_GROUP } from '../../../lighting/rays/view/viewLayout.ts'
import { joinSceneBlocks, sceneKernels } from './traceEncode.ts'

// Mutant: the kernel of the rays to the sun run whatever the image.
test('the kernel of the rays to the sun runs between the trace and the answer, where one may be cast alone', () => {
  const stage = { hit: () => 'hit', sun: () => 'sun', pipeline: () => 'answer' }
  const run = (sunCast: boolean) => sceneKernels({ stage: stage as never, sunCast })
  assert.deepEqual(run(true), ['hit', 'sun', 'answer'])
  assert.deepEqual(run(false), ['hit', 'answer'])
})

// Mutants: the blocks joined in an image whose hits cast no ray to the sun; the depth pyramid's group left under the join's.
test('the blocks of the placement tree are joined where a hit may cast a ray to the sun, the depth’s group set back after', () => {
  const run = (sunCast: boolean, joins: boolean) => {
    const said: unknown[] = []
    const pass = { setBindGroup: (at: number, group: unknown) => said.push([at, group]) }
    const joinBlocks = (_pass: unknown, rays: unknown) => (said.push(rays), joins)
    joinSceneBlocks(pass as never, { sunCast }, { joinBlocks }, 'rays' as never, 'depth' as never)
    return said
  }
  assert.deepEqual(run(true, true), ['rays', [REFLECTION_GROUP, 'depth']])
  assert.deepEqual(run(true, false), ['rays'])
  assert.deepEqual(run(false, true), [])
})
