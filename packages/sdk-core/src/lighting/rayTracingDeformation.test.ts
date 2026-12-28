import test from 'node:test'
import assert from 'node:assert/strict'
import { rayTracingTreeOf, treeArrays } from './rayTracingTree.ts'
import { cornerOf } from './rayTracingDeformation.fixture.ts'
import { NODE_SET_AT } from './rayTracingDeformationNodes.ts'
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
test('the size law: three words a triangle, a vertex its joints, weights and moves, four words a move it makes', () => {
  const dense = 4 * 3 * 50_000 * (2 * 4 + 3 * 52)
  assert.ok(dense > 95e6, `${dense}`)
  const face = 4 * deformationWords(50_000, 25_000, 4, 52, 52 * 2_500)
  assert.equal(face, 4 * (150_000 + 25_000 * 10 + 4 * 130_000))
  assert.ok(face < 4e6, `${face}`)
  assert.ok(deformationFits(face))
  assert.ok(!deformationFits(RAY_TRACING_DEFORMATION_BUDGET + 1), 'one byte past the budget')
  // Counted off a mesh: two triangles over four vertices, one target moving one vertex, no skin; then the nodes' sets.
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
  const { nodeSets, words, nodes } = tree.deformation!
  assert.equal(words.length, deformationWords(2, 4, 0, 1, 1))
  assert.equal(words.length, 6 + 4 * 2 + 4)
  // One node, on the CPU: its word, its two counts and whether a vertex is weighed by none (no skin: none is), the one target and
  // its largest move.
  assert.equal(nodes, 1)
  assert.deepEqual([...nodeSets.subarray(0, 5)], [1, 0, 1, 0, 0])
  assert.equal(new Float32Array(nodeSets.buffer)[5], 0.5)
  const moved = [0, 1, 2].map((k) => cornerOf(tree.deformation!, k).deltas)
  assert.deepEqual(
    moved.flat().filter((d) => d !== 0),
    [0.5],
    'the moved vertex alone, at its corner',
  )
})

// Review round 2, #2: a node holding a vertex its skin weighs by no joint says so (`NODE_SET_AT.loose`): the blend leaves that vertex
// where its targets put it, unstretched — wherever its weights total no more than zero (`skinBlendFn`), weights that cancel among
// them. Mutants, each red: the flag never set; set only where every weight is zero.
test("a node's set says whether the blend leaves a vertex under it in place", () => {
  const treeOf = (weights: number[]) =>
    rayTracingTreeOf([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2], undefined, {
      influences: 1,
      joints: new Float32Array([0, 0, 0]),
      weights: new Float32Array(weights),
      targets: [],
    })!.deformation!
  const loose = (weights: number[]) => {
    const { nodeSets } = treeOf(weights)
    return nodeSets[nodeSets[0] + NODE_SET_AT.loose]
  }
  assert.equal(loose([1, 1, 1]), 0)
  assert.equal(loose([1, 0, 1]), 1, 'the second vertex is weighed by none')
  assert.equal(loose([1, -1, 1]), 1, 'the second vertex’s weights total less than zero')
})

// Review round 2, #5 and #6: a tree's arrays — its deformation's words, nodes' sets and joints' balls among them — are what a cut hands
// across and a kept cut weighs (`treeArrays`); a deformation past the budget a mesh has gives no tree, refused before anything is built,
// on the size counted then. Mutants, each red: the sets or balls left out; the tree built then refused.
test("a tree's arrays are all its deformation's, and a deformation past the budget is refused on its size, before any tree", () => {
  const tree = rayTracingTreeOf([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2], undefined, {
    influences: 1,
    joints: new Float32Array([0, 0, 0]),
    weights: new Float32Array([1, 1, 1]),
    targets: [],
  })!
  const { words, nodeSets, balls } = tree.deformation!
  assert.deepEqual(treeArrays(tree), [tree.nodes, tree.triangles, words, nodeSets, balls])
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

// Review round 3, #3 (#1867): the budget a mesh has counts its nodes' sets too, which left its words for the CPU (`nodeSets`): a soup
// whose every vertex is weighed by eight joints of its own fits by its words, but its sets — each node naming every joint under it —
// take more than the budget leaves them. Refused with the bytes counted, no set laid past them. Mutant, red: the sets not counted (a
// tree of some 20 MB of sets made).
test("a mesh's nodes' sets are within its budget: past it, no tree", () => {
  const triangles = 32_768,
    influences = 8,
    vertices = 3 * triangles
  const positions = new Float32Array(3 * vertices)
  for (let t = 0; t < triangles; t++) positions.set([t, 0, 0, t + 0.5, 1, 0, t, 0, 1], 9 * t)
  const joints = Float32Array.from({ length: influences * vertices }, (_, k) => k)
  const weights = new Float32Array(influences * vertices).fill(1 / influences)
  const deformation = { influences, joints, weights, targets: [] }
  const indices = Uint32Array.from({ length: vertices }, (_, k) => k)
  const size = deformationSize(indices, vertices, deformation)
  assert.ok(deformationFits(size.bytes), `its words fit: ${size.bytes}`)
  let told = 0
  const tree = rayTracingTreeOf(positions, indices, undefined, deformation, (b) => (told = b))
  assert.equal(tree, undefined)
  assert.ok(told > RAY_TRACING_DEFORMATION_BUDGET, `${told}`)
  assert.ok(told > size.bytes)
})
