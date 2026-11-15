// The structure the rays are cast through, asked at each image while nothing a tree or its flags
// come from moved, is found held with nothing allocated (`rayTracingOf`): the roots are not walked
// again, where each ask listed the trees of every root and their flags anew, a map and lists an
// image; nor is the call's context made, which a closure of it reading one of its locals made at
// each call, the held path's too (40 bytes an image). Measured as the optimiser compiles it,
// escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): a list
// made an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { rayTracingTreeOf } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { rayTracingOf } from './runtimeRays.ts'

test('an image that asks for the structure of an unchanged scene allocates nothing', () => {
  const tree = rayTracingTreeOf([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2])!
  const worn = { surface: { side: 'front', alphaTest: 0, transparent: false, version: 0 } }
  const roots = Array.from({ length: 8 }, (_, k) => ({
    mesh: k % 3,
    primitive: 0,
    rayTracing: tree,
    worn,
  }))
  const rt = {
    context: {},
    layout: { selectionRoots: roots, rootsLeft: 0 },
  } as unknown as Parameters<typeof rayTracingOf>[0]
  const made = rayTracingOf(rt)
  assert.ok(made, 'the run-time trees make a structure')
  let other = 0
  const bytes = grown(() => {
    if (rayTracingOf(rt) !== made) other++
  }, [rayTracingOf])
  assert.equal(other, 0, 'the same structure at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
