import test from 'node:test'
import assert from 'node:assert/strict'
import { rayTracingTreeOf } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { posedRanks } from './imagePoses.ts'
import { rayTracingOf } from './runtimeRays.ts'
import { sceneTraceWords } from './sceneTraceResources.ts'

const tree = rayTracingTreeOf([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2])!
const surface = { side: 'front', alphaTest: 0, transparent: false, version: 0 }
const root = (mesh: number, rayTracing: typeof tree) => ({
  ...{ mesh, primitive: 0, rayTracing },
  worn: { surface },
})

/** A tree whose deformation takes `words` words. */
const deformed = (words: number) => ({
  ...tree,
  deformation: {
    ...{ influences: 1, targets: 0, verticesAt: 0, movesAt: 0, vertices: 0 },
    words: new Uint32Array(words),
  },
})

/** A scene of `roots` on a device that binds `limit` bytes, and what it said. */
function sceneOf(roots: ReturnType<typeof root>[], limit: number) {
  const said: unknown[] = []
  const rt = {
    context: {},
    layout: { selectionRoots: roots },
    gpu: { device: { limits: { maxStorageBufferBindingSize: limit } } },
    diag: { engineDiagnostic: (_code: string, _text: string, more: unknown) => said.push(more) },
  } as unknown as Parameters<typeof rayTracingOf>[0]
  const bound = () => sceneTraceWords(rayTracingOf(rt)!, roots.length).table * 4
  const meshes = () => [...rayTracingOf(rt)!.byPrimitive.keys()]
  return { rt, said, bound, meshes }
}

// Review of #1874, #1 (#1867): each mesh that deforms had its own budget, their sum none, so a few of them passed the binding of the one
// table and the device refused every ray of the scene. Those past the table's room are left out and said, the others and the rigid ones
// kept; asked again once the placements outgrow the table. Red before: all of them in, the table past the binding.
test('deformed meshes that would not bind together leave the last of them out, never the rays of the scene', () => {
  const big = () => deformed(10_000)
  const limit = 128 * 1024
  const roots = [root(1, big()), root(2, big()), root(3, big()), root(4, big()), root(5, tree)]
  const { rt, said, bound, meshes } = sceneOf(roots, limit)
  assert.ok(bound() <= limit, `${bound()} of ${limit}`)
  assert.deepEqual(meshes(), [1, 2, 5], 'the first ones, the rigid one')
  assert.deepEqual(said, [{ kept: 3, asked: 5 }], 'said once for the scene')
  // The placements take their own words of the table: many of them leave room for one mesh alone.
  for (let k = 0; k < 300; k++) roots.push(root(5, tree))
  assert.ok(bound() <= limit, `${bound()} of ${limit} with ${roots.length} placements`)
  assert.ok(rayTracingOf(rt)!.byPrimitive.has(1) && !rayTracingOf(rt)!.byPrimitive.has(2))
  assert.equal(rayTracingOf(rt), rayTracingOf(rt), 'kept')
  // Second review, E: the room back with the trees the same, the mesh left out is met again. Red before: it never was.
  roots.length = 5
  assert.deepEqual(meshes(), [1, 2, 5], 'as many as at first')
  const told = said.length
  assert.equal(rayTracingOf(rt), rayTracingOf(rt), 'chosen once')
  assert.equal(said.length, told)
})

// Quality review of #1874 (#1867): the nodes and the triangles of the meshes that deform were counted by nothing, so they could pass the binding of the
// geometry and the device refused every ray of the scene. Red before: every mesh in, the geometry past the binding.
test('deformed meshes whose triangles would not bind with the scene leave the last of them out', () => {
  const wide = () => ({ ...deformed(10), triangles: new Uint32Array(12 * 1000) })
  const roots = [
    root(1, wide()),
    root(2, wide()),
    ...Array.from({ length: 9 }, () => root(5, tree)),
  ]
  const { rt, meshes, said } = sceneOf(roots, 64 * 1024)
  assert.deepEqual([meshes(), said], [[1, 5], [{ kept: 2, asked: 3 }]])
  const chosen = rayTracingOf(rt)!
  assert.ok(sceneTraceWords(chosen, roots.length).geometry * 4 <= 64 * 1024)
  // Fewer placements leave the table more room, the geometry none.
  roots.length = 3
  assert.equal(rayTracingOf(rt), chosen, 'chosen once')
})

// Second review of #1874 (#1867): the share was of the whole table, so a large rigid scene alone left every deformed mesh out. Red before: 5 alone.
test('a rigid scene that fills most of the table leaves the deformed meshes what is left', () => {
  const roots = [root(1, deformed(1000)), ...Array.from({ length: 999 }, () => root(5, tree))]
  const { bound, meshes, said } = sceneOf(roots, 124_000)
  assert.deepEqual([meshes(), said], [[1, 5], []])
  assert.ok(bound() <= 124_000)
})

// Second review of #1874 (#1867): a placement the rays leave out kept a pose, and its room. Red before: all listed.
test('a placement whose tree is left out of the rays has no pose', () => {
  const roots = [1, 2, 3, 4].map((mesh) => root(mesh, deformed(10_000)))
  const { rt, meshes } = sceneOf(roots, 128 * 1024)
  const deformation = { recordRanks: [0, 1, 2, 3], rests: () => 0, tracks: { playing: [] } }
  assert.deepEqual(meshes(), [1, 2])
  assert.deepEqual(posedRanks(rt as never, deformation as never), [0, 1])
})
