import test from 'node:test'
import assert from 'node:assert/strict'
import { rayTracingTreeOf, treeArrays } from './rayTracingTree.ts'
import { cornerOf } from './rayTracingDeformation.fixture.ts'
import { NODE_SET_AT, NODE_SETS_MOST, nodeSetsOf } from './rayTracingDeformationNodes.ts'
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
test('the size law: four words a triangle at most, a vertex its joints, weights and moves, four words a move it makes', () => {
  const dense = 4 * 3 * 50_000 * (2 * 4 + 3 * 52)
  assert.ok(dense > 95e6, `${dense}`)
  const face = 4 * deformationWords(50_000, 25_000, 4, 52, 52 * 2_500)
  assert.equal(face, 4 * (200_000 + 25_000 * 10 + 4 * 130_000))
  assert.ok(face < 4e6, `${face}`)
  assert.ok(deformationFits(face))
  assert.ok(!deformationFits(RAY_TRACING_DEFORMATION_BUDGET + 1), 'one byte past the budget')
  // Counted off a mesh: two triangles over four vertices, one target moving one vertex, no skin; then its nodes, one here for the
  // two at most the law counts, and their sets.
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
  const { nodeSets, words, nodesAt, sets } = tree.deformation!
  assert.equal(words.length, deformationWords(2, 4, 0, 1, 1) - 1)
  assert.equal(words.length, 6 + 4 * 2 + 4 + 1)
  assert.deepEqual([nodesAt, words[nodesAt]], [18, 0], 'its one node names the first set')
  // One set, on the CPU: its word, its two counts and whether a vertex is weighed by none (no skin: none is), the one target and
  // its largest move.
  assert.equal(sets, 1)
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

// Review round 3, #3, then review of #1874, #9 (#1867): the budget a mesh has counts its nodes' sets too, before anything is built. A soup
// whose every vertex is weighed by eight joints of its own fits by its words, but not with sets that may each name every joint. Red before
// #9: the refusal told once the tree was built, with other bytes than the size counted.
test("a mesh's nodes' sets are within its budget, refused before any tree is built", () => {
  const triangles = 32_768,
    influences = 8,
    vertices = 3 * triangles
  const positions = new Float32Array(3 * vertices)
  for (let t = 0; t < triangles; t++) positions.set([t, 0, 0, t + 0.5, 1, 0, t, 0, 1], 9 * t)
  const joints = Float32Array.from({ length: influences * vertices }, (_, k) => k)
  const weights = new Float32Array(influences * vertices).fill(1 / influences)
  const deformation = { influences, joints, weights, targets: [] }
  const indices = Uint32Array.from({ length: vertices }, (_, k) => k)
  assert.ok(deformationFits(4 * deformationWords(triangles, vertices, influences, 0, 0)))
  const size = deformationSize(indices, vertices, deformation)
  let told = 0
  const tree = rayTracingTreeOf(positions, indices, undefined, deformation, (b) => (told = b))
  assert.equal(tree, undefined)
  assert.ok(told > RAY_TRACING_DEFORMATION_BUDGET, `${told}`)
  assert.equal(told, size.bytes)
  // The same soup through a skeleton of sixty joints: its sets are small, it has its tree.
  assert.ok(
    deformationFits(deformationSize(indices, vertices, { ...deformation, skinJoints: 60 }).bytes),
  )
})

// Review of #1874, #4 (#1867): each image measured every node of each deformed mesh that moved. The cost law: a pose measures the sets the
// nodes share, `NODE_SETS_MOST` at most whatever the triangles, and each node's set holds all that moves what lies under it. Red before: a
// set a node. Mutant, red: a node past the last set given the first set met, not its parent's.
test('the nodes share a bounded number of sets, each holding every joint under its nodes', () => {
  // A root over 40 nodes of 10 leaves each, every leaf a triangle weighed by a joint of its own.
  const groups = 40,
    leaves = 10,
    count = groups * leaves
  const words = new Uint32Array(3 * count + 2 * count)
  const floats = new Float32Array(words.buffer)
  for (let t = 0; t < count; t++) {
    words.fill(t, 3 * t, 3 * t + 3)
    words[3 * count + 2 * t] = t
    floats[3 * count + 2 * t + 1] = 1
  }
  const table = { words, verticesAt: 3 * count, movesAt: words.length, influences: 1, targets: 0 }
  const none = [0, 0] as const
  const spans = [
    { children: [1, groups] as const, leaves: [] },
    ...Array.from({ length: groups }, (_, g) => ({
      children: [1 + groups + g * leaves, leaves] as const,
      leaves: [],
    })),
    ...Array.from({ length: count }, (_, t) => ({ children: none, leaves: [[t, 1] as const] })),
  ]
  const ofNode = new Uint32Array(spans.length)
  const sets = nodeSetsOf(table, spans, ofNode)
  assert.equal(sets[0], NODE_SETS_MOST, 'the first set after a word a set')
  const jointsOf = (node: number) => {
    const at = sets[ofNode[node]]
    const items = at + NODE_SET_AT.items
    return [...sets.subarray(items, items + sets[at + NODE_SET_AT.joints])]
  }
  for (let t = 0; t < count; t++) {
    const own = jointsOf(1 + groups + t)
    assert.ok(own.includes(t), `leaf ${t}`)
    assert.ok(own.length === 1 || own.length === leaves, `leaf ${t}: its own set or its parent's`)
  }
  assert.equal(jointsOf(0).length, count, 'the root holds them all')
})

test('nodes of the same joints and near moves share one set, its moves never less than theirs', () => {
  // A long strip skinned by two joints, one target lifting its vertices by 0.5 to 1 m.
  const quads = 400
  const positions: number[] = [],
    indices: number[] = []
  for (let i = 0; i <= quads; i++) positions.push(i, 0, 0, i, 0, 1)
  for (let i = 0; i < quads; i++)
    indices.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2)
  const vertices = positions.length / 3
  const lift = Float32Array.from({ length: 3 * vertices }, (_, k) =>
    k % 3 === 1 ? 0.51 + (0.49 * k) / (3 * vertices) : 0,
  )
  const { sets, nodeSets, nodesAt, words } = rayTracingTreeOf(positions, indices, undefined, {
    influences: 2,
    joints: Float32Array.from({ length: 2 * vertices }, (_, k) => k % 2),
    weights: new Float32Array(2 * vertices).fill(0.5),
    targets: [{ positions: lift, normals: new Float32Array(3 * vertices) }],
  })!.deformation!
  assert.ok(words.length - nodesAt > 20, 'many nodes')
  assert.equal(sets, 1, 'one set')
  assert.equal(new Float32Array(nodeSets.buffer)[nodeSets.length - 1], 1, 'up to a power of two')
})
