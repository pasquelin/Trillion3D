// #1867, the tree of a mesh that deforms: built over its rest pose, each corner carrying what moves it, so that a ray's walk can move
// the triangles it meets. Mutants, each red: no tree for a deforming mesh (the guard of before); a corner's joints, weights or
// displacements read off another vertex, or the triangles taken in the mesh's order rather than the leaves'; a rigid tree changed.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGE_TASK_PROTOCOL,
  type PageTaskRequest,
} from '../../../../sdk-core/src/page/taskContracts.ts'
import { RAY_TRACING_TRIANGLE_AT } from '../../../../sdk-core/src/contracts/rayTracingAbi.ts'
import type { RayTracingTree } from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import {
  drawnTriangles,
  type DrawnTriangles,
} from '../../../../sdk-core/src/world/geometry/drawn.ts'
import { packDrawn } from '../runtime/runtimePack.ts'
import { cornersOf } from '../../../../sdk-core/src/lighting/rayTracingDeformation.fixture.ts'
import {
  deformationSize,
  RAY_TRACING_DEFORMATION_BUDGET,
} from '../../../../sdk-core/src/lighting/rayTracingDeformation.ts'
import { sha256Hex } from '../streaming/sha256Hex.ts'
import { runPageTask } from './task.ts'
import '../../wasm/sdkWasm.fixture.ts'

/** The tree the cut of `drawn` gives, a transient cut's: the store keeps none of a test's. */
async function treeOf(drawn: DrawnTriangles) {
  const request: PageTaskRequest = {
    protocol: PAGE_TASK_PROTOCOL,
    id: 1,
    op: 'cut',
    source: packDrawn(drawn, false, false),
    transient: true,
  }
  const { answer, transfer } = await runPageTask(request)
  const tree = answer.ok ? answer.cut?.rayTracing : undefined
  return { tree, transfer }
}

/** A pole two metres high skinned by two joints, the lower's weight falling and the upper's rising with the height. */
function pole() {
  const g = geometry.cylinder(0.1, 0.1, 2, 8, 6)
  const { count } = g.attributes.position
  const joints = new Uint16Array(4 * count),
    weights = new Float32Array(4 * count)
  for (let v = 0; v < count; v++) {
    const up = (g.attributes.position.getComponent(v, 1) + 1) / 2
    joints.set([0, 1, 0, 0], 4 * v)
    weights.set([1 - up, up, 0, 0], 4 * v)
  }
  g.setAttribute('skinIndex', new BufferAttribute(joints, 4))
  g.setAttribute('skinWeight', new BufferAttribute(weights, 4))
  return g
}

/** A sphere whose two morph targets swell it along its normals and lift it, each vertex by a measure of its own. */
function morphed() {
  const g = geometry.sphere(1, 16, 8)
  const { count } = g.attributes.position
  const swell = new Float32Array(3 * count),
    lift = new Float32Array(3 * count)
  for (let v = 0; v < count; v++) {
    for (let a = 0; a < 3; a++) swell[3 * v + a] = 0.1 * g.attributes.normal.getComponent(v, a)
    lift[3 * v + 1] = 0.001 * v
  }
  g.morphTargetsRelative = true
  g.morphAttributes.position = [new BufferAttribute(swell, 3), new BufferAttribute(lift, 3)]
  return g
}

/** For each corner of `tree`, in the leaves' order, what the source gives it: its joints, its weights, its targets' displacements. */
function cornersOfSource(tree: RayTracingTree, drawn: DrawnTriangles) {
  const { joints, weights, influences = 0, targets } = drawn.deformation!
  const expected: { joints: number[]; weights: number[]; deltas: number[] }[] = []
  for (let t = 0; t < tree.triangles.length / 12; t++)
    for (let c = 0; c < 3; c++) {
      const vertex =
        drawn.indices[3 * tree.triangles[12 * t + RAY_TRACING_TRIANGLE_AT.triangle] + c]
      const own = (list?: Float32Array) => [
        ...(list?.subarray(vertex * influences, (vertex + 1) * influences) ?? []),
      ]
      const deltas = targets.flatMap(({ positions }) => [
        ...positions.subarray(3 * vertex, 3 * vertex + 3),
      ])
      expected.push({ joints: own(joints), weights: own(weights), deltas })
    }
  return expected
}

for (const [name, make, influences, targets] of [
  ['a skinned pole', pole, 4, 0],
  ['a morphed sphere', morphed, 0, 2],
] as const)
  test(`the cut of ${name} has a tree over its rest pose whose corners carry the source's weights and displacements`, async () => {
    const g: Geometry = make()
    const drawn = drawnTriangles(g, 'triangles')!
    assert.ok(drawn.deformation, 'the source deforms')
    const { tree, transfer } = await treeOf(drawn)
    assert.ok(tree?.deformation, 'a deforming mesh has its tree')
    assert.equal(tree.deformation.influences, influences)
    assert.equal(tree.deformation.targets, targets)
    assert.equal(tree.triangles.length / 12, drawn.indices.length / 3, 'every triangle once')
    assert.deepEqual(cornersOf(tree.deformation), cornersOfSource(tree, drawn))
    const rest = new Float32Array(tree.triangles.buffer, tree.triangles.byteOffset, 9)
    const first = drawn.indices[3 * tree.triangles[RAY_TRACING_TRIANGLE_AT.triangle]]
    assert.deepEqual(
      [...rest.subarray(0, 3)],
      [...drawn.positions.subarray(3 * first, 3 * first + 3)],
      'at rest',
    )
    // Review round 2, #5: its words, its nodes' sets and its joints' balls cross with it, each moved, never copied.
    for (const array of [tree.deformation.words, tree.deformation.nodeSets, tree.deformation.balls])
      // An empty one (a mesh with no skin has no balls) has nothing to cross.
      assert.ok(
        !array.length || transfer.includes(array.buffer as ArrayBuffer),
        'its deformation crosses',
      )
  })

// The tree of a mesh that does not deform is the one built before the deformation was carried: its words, pinned.
test('a rigid mesh has the tree of before, word for word, with no deformation', async () => {
  const { tree } = await treeOf(drawnTriangles(geometry.sphere(1, 16, 8), 'triangles')!)
  assert.ok(tree)
  assert.equal(tree.deformation, undefined)
  assert.equal('deformation' in tree, false)
  const words = new Uint32Array([...tree.nodes, ...tree.triangles])
  assert.equal(
    await sha256Hex(words),
    'c0d1949695d24cd5e4ca256b0367006b97e9f46f96aaff886b7eddb204553ca0',
  )
})

// Review #3: past the budget of a mesh (`RAY_TRACING_DEFORMATION_BUDGET`), its deformation would take the rays from the whole scene
// (`tracedRaysFit` refuses the trace whole): the mesh gets no tree, as before, and its cut says so by its bytes. A sphere of 20 301
// vertices whose 60 targets each move every vertex: 19.5 MB of moves. Mutant, red: the budget not asked — the tree made, the refusal
// unsaid.
test('a mesh whose deformation is past the budget gets no tree, and its cut says so', async () => {
  const g = geometry.sphere(1, 200, 100)
  const { count } = g.attributes.position
  g.morphTargetsRelative = true
  g.morphAttributes.position = Array.from({ length: 60 }, (_, t) => {
    const delta = new Float32Array(3 * count)
    for (let v = 0; v < count; v++) delta[3 * v] = 1e-4 * (1 + t + v)
    return new BufferAttribute(delta, 3)
  })
  const drawn = drawnTriangles(g, 'triangles')!
  const { answer } = await runPageTask({
    protocol: PAGE_TASK_PROTOCOL,
    id: 1,
    op: 'cut',
    source: packDrawn(drawn, false, false),
    transient: true,
  })
  const cut = answer.ok ? answer.cut : undefined
  assert.ok(cut, 'the mesh is cut')
  assert.equal(cut.rayTracing, undefined, 'no tree')
  assert.equal(cut.deformedTreeRefused?.budget, RAY_TRACING_DEFORMATION_BUDGET)
  // Its moves alone: 60 targets moving each of its vertices, four words a move.
  const vertices = drawn.positions.length / 3
  assert.ok(cut.deformedTreeRefused.bytes > 4 * 4 * 60 * vertices)
  assert.ok(cut.deformedTreeRefused.bytes > RAY_TRACING_DEFORMATION_BUDGET)
  // Review round 2, #6: refused on the size counted before anything is built.
  const size = deformationSize(drawn.indices, vertices, drawn.deformation!)
  assert.equal(cut.deformedTreeRefused.bytes, size.bytes)
})
