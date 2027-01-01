import test from 'node:test'
import assert from 'node:assert/strict'
import { rayTracingTreeOf, treeArrays } from './rayTracingTree.ts'
import { cornerOf } from './rayTracingDeformation.fixture.ts'
import {
  deformationFits,
  deformationSize,
  deformationWords,
  RAY_TRACING_DEFORMATION_BUDGET,
} from './rayTracingDeformation.ts'

/** One triangle whose first corner names joint 3 at weight 0.5, past a skeleton of `skinJoints` joints, beside joint 1. */
function treeOf(skinJoints?: number) {
  return rayTracingTreeOf([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2], undefined, {
    influences: 2,
    joints: new Float32Array([3, 1, 1, 0, 1, 0]),
    weights: new Float32Array([0.5, 0.5, 1, 0, 1, 0]),
    targets: [],
    ...(skinJoints === undefined ? {} : { skinJoints }),
  })!.deformation!
}

/** The joints and the weights of corner `c` of `deformation`'s one triangle. */
function corner(deformation: ReturnType<typeof treeOf>, c: number) {
  const { joints, weights } = cornerOf(deformation, c)
  return { joints, weights }
}

// Review #2: a weight on a joint past the skeleton the skin is drawn through is left out of its pages, joint and weight zeroed, as the
// page codec leaves it out (`leave_unknown_joints`, `DrawnDeformation.skinJoints`): the trace moves the corner as the raster moves the
// vertex. Mutant, red: the weight kept, the palette's last joint standing for joint 3.
test('a weight on a joint past the skeleton is zeroed, joint and weight, as the pages leave it out; one within it is kept', () => {
  assert.deepEqual(corner(treeOf(2), 0), { joints: [0, 1], weights: [0, 0.5] })
  assert.deepEqual(corner(treeOf(2), 1), { joints: [1, 0], weights: [1, 0] })
  assert.deepEqual(corner(treeOf(4), 0), { joints: [3, 1], weights: [0.5, 0.5] }, 'within it')
  assert.deepEqual(
    corner(treeOf(), 0),
    { joints: [3, 1], weights: [0.5, 0.5] },
    'no skeleton known',
  )
})

// Review #3: the table holds a vertex once, its corners naming it, and a target's move only of the vertices it moves. A face of 50 000
// triangles over 25 000 vertices, skinned by four joints, with 52 blend shapes moving a tenth of its vertices each: dense and per corner
// it took (2 · 4 + 3 · 52) words a corner, three a triangle — 98 MB —, so the trace of the whole scene did not fit; now under 4 MB. Mutants,
// each red: a move kept for a vertex its target does not move; a vertex's words a corner.
test('the size law: three words a triangle, a vertex a corner that names it, its joints, weights and moves, four words a move it makes', () => {
  const dense = 4 * 3 * 50_000 * (2 * 4 + 3 * 52)
  assert.ok(dense > 95e6, `${dense}`)
  const face = 4 * deformationWords(50_000, 25_000, 4, 52, 52 * 2_500)
  assert.equal(face, 4 * (150_000 + 25_000 * 11 + 4 * 130_000))
  assert.ok(face < 4e6, `${face}`)
  assert.ok(deformationFits(face))
  assert.ok(!deformationFits(RAY_TRACING_DEFORMATION_BUDGET + 1), 'one byte past the budget')
  // Counted off a mesh: two triangles over four vertices, one target moving one vertex, no skin.
  const lifted = new Float32Array(12)
  lifted[4] = 0.5
  const tree = rayTracingTreeOf(
    [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0],
    [0, 1, 2, 1, 3, 2],
    undefined,
    {
      targets: [{ positions: lifted, normals: new Float32Array(12) }],
    },
  )!
  const { words, vertices, verticesAt } = tree.deformation!
  assert.equal(words.length, deformationWords(2, 4, 0, 1, 1))
  assert.equal(words.length, 6 + 4 * 3 + 4)
  assert.equal(vertices, 4)
  // Each vertex names a corner that names it: where the pass that poses it reads its rest point.
  for (let v = 0; v < vertices; v++) assert.equal(words[words[verticesAt + 3 * v]], v)
  const moved = [0, 1, 2].map((k) => cornerOf(tree.deformation!, k).deltas)
  assert.deepEqual(
    moved.flat().filter((d) => d !== 0),
    [0.5],
    'the moved vertex alone, at its corner',
  )
})

// Review round 2, #5 and #6: a tree's arrays — its deformation's words among them — are what a cut hands
// across and a kept cut weighs (`treeArrays`); a deformation past the budget a mesh has gives no tree, refused before anything is built,
// on the size counted then. Mutants, each red: the words left out; the tree built then refused.
test("a tree's arrays are all its deformation's, and a deformation past the budget is refused on its size, before any tree", () => {
  const tree = rayTracingTreeOf([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2], undefined, {
    influences: 1,
    joints: new Float32Array([0, 0, 0]),
    weights: new Float32Array([1, 1, 1]),
    targets: [],
  })!
  const { words } = tree.deformation!
  assert.deepEqual(treeArrays(tree), [tree.nodes, tree.triangles, words])
  const rigid = rayTracingTreeOf([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2])!
  assert.deepEqual(treeArrays(rigid), [rigid.nodes, rigid.triangles])
  // A fan of triangles over one vertex row whose one target moves every vertex: past the budget by its moves alone.
  const vertices = 2 ** 20 + 2
  const positions = new Float32Array(3 * vertices)
  for (let v = 0; v < vertices; v++) positions.set([v, v % 2, 0], 3 * v)
  const lift = new Float32Array(3 * vertices).fill(1)
  const indices = Uint32Array.from({ length: 3 }, (_, k) => k)
  const deformation = { targets: [{ positions: lift, normals: new Float32Array(3 * vertices) }] }
  const size = deformationSize(indices, vertices, deformation)
  assert.ok(size.bytes > RAY_TRACING_DEFORMATION_BUDGET)
  let told = 0
  assert.equal(
    rayTracingTreeOf(positions, indices, undefined, deformation, (bytes) => (told = bytes)),
    undefined,
  )
  assert.equal(told, size.bytes)
})
