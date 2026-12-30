import test from 'node:test'
import assert from 'node:assert/strict'
import { rayTracingTreeOf } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { rayTracingOf } from './runtimeRays.ts'
import { sceneTraceWords } from './sceneTraceResources.ts'

const tree = rayTracingTreeOf([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2])!
const surface = { side: 'front', alphaTest: 0, transparent: false, version: 0 }
const root = (mesh: number, rayTracing: typeof tree) => ({
  ...{ mesh, primitive: 0, rayTracing },
  worn: { surface },
})

// Review of #1874, #1 (#1867): each mesh that deforms had its own budget, their sum none, so a few of them passed the binding of the one
// table and the device refused every ray of the scene. Those past the table's room are left out and said, the others and the rigid ones
// kept; asked again once the placements outgrow the table. Red before: all of them in, the table past the binding.
test('deformed meshes that would not bind together leave the last of them out, never the rays of the scene', () => {
  const big = () => ({
    ...tree,
    deformation: {
      ...{ influences: 1, targets: 0, verticesAt: 0, movesAt: 0, nodesAt: 0, sets: 1 },
      ...{
        nodeSets: new Uint32Array(0),
        balls: new Float32Array(0),
        words: new Uint32Array(10_000),
      },
    },
  })
  const limit = 128 * 1024
  const roots = [root(1, big()), root(2, big()), root(3, big()), root(4, big()), root(5, tree)]
  const said: unknown[] = []
  const rt = {
    context: {},
    layout: { selectionRoots: roots },
    gpu: { device: { limits: { maxStorageBufferBindingSize: limit } } },
    diag: { engineDiagnostic: (_code: string, _text: string, more: unknown) => said.push(more) },
  } as unknown as Parameters<typeof rayTracingOf>[0]
  const bound = () => sceneTraceWords(rayTracingOf(rt)!, roots.length).table * 4
  assert.ok(bound() <= limit, `${bound()} of ${limit}`)
  assert.deepEqual(
    [...rayTracingOf(rt)!.byPrimitive.keys()],
    [1, 2, 5],
    'the first ones, the rigid one',
  )
  assert.deepEqual(said, [{ kept: 3, asked: 5 }], 'said once for the scene')
  // The placements take their own words of the table: many of them leave room for one mesh alone.
  for (let k = 0; k < 300; k++) roots.push(root(5, tree))
  assert.ok(bound() <= limit, `${bound()} of ${limit} with ${roots.length} placements`)
  assert.ok(rayTracingOf(rt)!.byPrimitive.has(1) && !rayTracingOf(rt)!.byPrimitive.has(2))
  assert.equal(rayTracingOf(rt), rayTracingOf(rt), 'kept')
})
