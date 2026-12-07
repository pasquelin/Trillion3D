// The placement tree: cells and instance groups above the placements change no cut, and a
// frame reads the placements its kept groups hold, not the world's; a change refits what it moved.
import test from 'node:test'
import assert from 'node:assert/strict'
import { WORKGROUP_THREADS } from '../../../gpu/dispatch/grid.ts'
import { fieldCamera, fieldCut, placementField } from './placementTree.fixture.ts'
import { refitLevels } from '../refitSchedule.ts'
import { leafBoxes, refitTree } from '../tree/treeRefitRun.fixture.ts'
import { packDagSelection } from '../pack/pack.ts'
import { dagRootCounts } from '../pack/packCapacity.ts'
import { appendDagRoots } from '../pack/packAppend.ts'
import { SPRITE_UNCULLED } from '../../../visibility/shader/spriteWgsl.ts'
import { mirrorKey } from '../../cut/adoption/denseKeys.ts'
import { DAG_NODE_FLOATS, type DagRoot } from '../types.ts'
import { kernelUniforms } from '../selection/selectionHelpers.fixture.ts'
import { evaluateDagSelectionKernel } from '../oracle/oracle.fixture.ts'
import { levelsDispatched } from '../encode.ts'
import { dagOracleDescent } from '../oracle/descent.fixture.ts'
import { dagViewFrames } from '../oracle/math.fixture.ts'
import { outsideRootDrawDistance } from '../oracle/nodeVerdict.fixture.ts'

const views = [
  // Inside the field, looking along a row; from above its corner; past its edge, looking away.
  fieldCamera([30, 2, -30], [30, 0, -200]),
  fieldCamera([-10, 40, 10], [60, 0, -60]),
  fieldCamera([-50, 2, 50], [-200, 0, 200]),
]

test('the tree over a generated field changes no cut, whatever the view', () => {
  const roots = placementField(40, 6)
  for (const camera of views) {
    const tree = fieldCut(roots, camera, true),
      flat = fieldCut(roots, camera, false, tree.dag)
    assert.ok(tree.dag.placementTree, 'a field of 1600 placements takes a tree')
    assert.deepEqual(tree.pages, flat.pages)
    assert.deepEqual(tree.drawn, flat.drawn)
  }
})

test("a frame reads the placements its kept groups hold, never the world's", () => {
  // The same view over fields 4×, 16× and 64× as large: the placements read stay those of the
  // groups the view keeps, the cut the same, where the flat descent reads every placement.
  // A view has no far plane: each placement is drawn within 120 m of the eye, as an object names.
  const camera = fieldCamera([30, 2, -30], [30, 0, -200])
  const cuts = [40, 80, 160, 320].map((side) => {
    const roots = placementField(side, 6, 120),
      tree = fieldCut(roots, camera, true)
    return { tree, flat: fieldCut(roots, camera, false, tree.dag), count: side * side }
  })
  for (const { tree, flat, count } of cuts) {
    assert.equal(flat.reached, count, 'without the tree every placement is prepared')
    assert.deepEqual(tree.drawn, flat.drawn, 'the same cut')
    assert.equal(tree.drawn.length, cuts[0].tree.drawn.length, 'the same view, the same pages')
    assert.ok(tree.reached <= 1.5 * cuts[0].tree.reached, `${tree.reached} read of ${count}`)
  }
  // The groups cull by distance conservatively, so the 1600 placements of the smallest world are
  // mostly read (1088); the 102400 of the largest read no more than the smallest holds.
  assert.ok(cuts.at(-1)!.tree.reached < cuts[0].count)
})

test('moving, parking or opening one placement refits its group and its cell, at any size: the fit names a node per level', () => {
  for (const side of [40, 160]) {
    const roots = placementField(side, 6),
      { dag } = fieldCut(roots, views[0], true),
      tree = dag.placementTree!
    // A group bounds one workgroup's lanes of placements.
    const groupNode = tree.levels.at(-1)!.base + Math.floor(tree.slot[70] / WORKGROUP_THREADS)
    const box = () =>
      Array.from(tree.nodes.subarray(groupNode * DAG_NODE_FLOATS, groupNode * DAG_NODE_FLOATS + 7))
    const before = box()
    // Placement 70 moves 1 km away: its group's box follows, and only a node per tree level is rewritten.
    ;(roots[70].world.elements as Float64Array)[12] = 1000
    const group = Math.floor(tree.slot[70] / WORKGROUP_THREADS)
    assert.deepEqual(
      refitLevels(tree, [group]).map(({ ids }) => ids.length),
      Array(tree.depth).fill(1),
      'a node per level of the tree',
    )
    refitTree(dag, [group])
    assert.ok(box()[4] >= 1000 && box()[4] > before[4])
    // Its cut is the flat one's at the new pose.
    const moved = fieldCut(roots, fieldCamera([990, 2, 0], [1000, 0, -50]), true, dag)
    assert.deepEqual(
      moved.pages,
      fieldCut(roots, fieldCamera([990, 2, 0], [1000, 0, -50]), false, dag).pages,
    )
    assert.ok(moved.pages.length > 0, 'the moved placement is drawn where it went')
    // Parked, its box no longer holds the far pose.
    dag.rootNodes[70] = 0xffffffff
    refitTree(dag, [group])
    assert.ok(box()[4] < 1000)
    // Never culled, it stays a finite leaf of its group and is drawn whatever the view, from the
    // list apart (`always`): a view away from its group draws it as the flat descent does.
    dag.rootNodes[70] = dag.rootBases[70]
    dag.mark[70] = SPRITE_UNCULLED
    mirrorKey(tree.always, 70, true)
    refitTree(dag, [group])
    assert.ok(box()[4] >= 1000 && box()[4] < 1e38 && box()[0] > -1e38, 'its group finite')
    const away = fieldCamera([30, 2, -30], [30, 0, -200])
    const kept = fieldCut(roots, away, true, dag)
    assert.deepEqual(kept.pages, fieldCut(roots, away, false, dag).pages)
    assert.ok(kept.placements.includes(70), 'drawn from queue 0')
  }
})

test("a growth's placements join the tree in place, the cut the flat one's", () => {
  // A field of 100: 80 packed at a capacity of 160, then 20 appended, as a growth in place does.
  const roots = placementField(10, 6),
    counts = dagRootCounts(roots)
  const capacity = { pages: 2 * counts.pages, nodes: 2 * counts.nodes, worlds: 160 }
  const dag = packDagSelection(roots.slice(0, 80), capacity),
    tree = dag.placementTree!
  assert.ok(tree && tree.capacity === 160, 'the tree is laid out for the capacity')
  const added = appendDagRoots(dag, roots.slice(80))!
  assert.ok(added, 'a packing with a tree keeps room')
  // The batch fills new groups from the third: no group holds placements of two batches.
  assert.equal(tree.count, 128 + 20)
  for (let w = 0; w < 100; w++) assert.equal(tree.order[tree.slot[w]], w, `placement ${w}`)
  assert.deepEqual(added.tree.members, [128, 148])
  // The new members' leaves are the GPU's from their worlds, their groups fit.
  refitTree(dag)
  for (const camera of views) {
    const cut = fieldCut(roots, camera, true, dag)
    assert.deepEqual(cut.pages, fieldCut(roots, camera, false, dag).pages)
  }
  const seen = new Set(
    fieldCut(roots, fieldCamera([30, 40, 30], [30, 0, -30], 400), true, dag).placements,
  )
  assert.ok(
    [80, 90, 99].every((w) => seen.has(w)),
    'the appended are read through the tree',
  )
})

test('a member drawn whatever the view is listed apart: every box stays finite, the cut the flat one', () => {
  const roots = placementField(40, 6)
  roots[70] = { ...roots[70], mark: SPRITE_UNCULLED }
  // Deformed by a reach of 2 (`ClusterRoot.reach`), its mark's high bits once packed (`rootMark`):
  // its leaf grows by it, its group holds it, nothing opens.
  roots[71] = { ...roots[71], reach: 2 }
  const dag = packDagSelection(roots),
    tree = dag.placementTree!
  const { set } = tree.always
  assert.deepEqual(Array.from(set.list.subarray(0, set.count)), [70], 'the never culled alone')
  refitTree(dag)
  assert.equal(tree.depth, 2, 'groups under one cell')
  const leaves = leafBoxes(dag)
  for (const w of [70, 71]) {
    const g = Math.floor(tree.slot[w] / WORKGROUP_THREADS),
      group = tree.levels.at(-1)!.base + g,
      cell = tree.levels[0].base + Math.floor(g / WORKGROUP_THREADS)
    const box = tree.nodes.subarray(group * DAG_NODE_FLOATS, group * DAG_NODE_FLOATS + 7),
      leaf = leaves.subarray(w * 6, w * 6 + 6)
    for (let a = 0; a < 3; a++)
      assert.ok(box[a] <= leaf[a] && box[4 + a] >= leaf[3 + a], `member ${w}, axis ${a}`)
    for (const node of [group, cell])
      assert.ok(
        Array.from(tree.nodes.subarray(node * DAG_NODE_FLOATS, node * DAG_NODE_FLOATS + 7)).every(
          (v) => Math.abs(v) < 1e38,
        ),
        `node ${node} finite`,
      )
  }
  // The reach grows the leaf past the rest one's on every side.
  const grown = leaves.slice(71 * 6, 71 * 6 + 6)
  dag.mark[71] = 0
  const rest = leafBoxes(dag).slice(71 * 6, 71 * 6 + 6)
  for (let a = 0; a < 3; a++) assert.ok(grown[a] < rest[a] && grown[3 + a] > rest[3 + a])
  dag.mark[71] = 0x4000 << 16
  for (const camera of views)
    assert.deepEqual(
      fieldCut(roots, camera, true, dag).pages,
      fieldCut(roots, camera, false, dag).pages,
    )
})

// A placement is out of the distances it names where its world puts it from the eye. The cut holds
// the world at the render origin, the eye already off it, so the descent's test takes the eye off
// nowhere again: a placement near the eye is drawn whatever the eye's distance from the origin.
test('a placement is out of its draw distance by its world from the eye, the eye taken off once', () => {
  const camera = fieldCamera([30, 2, -30], [30, 0, -200])
  const eye = camera.position.toArray()
  // The root verdicts of the flat descent over `roots`: true where it rejected the placement's root.
  const rejected = (roots: DagRoot[]) => {
    const dag = { ...packDagSelection(roots), placementTree: undefined },
      flags = dagOracleDescent(dag, dagViewFrames(dag, kernelUniforms(dag, roots, camera, 1)))
    return { dag, out: roots.map((_, w) => flags.at(w, dag.rootNodes[w]) === 2) }
  }
  const named = placementField(10, 6, 25),
    free = rejected(placementField(10, 6)).out,
    { dag, out } = rejected(named)
  let beyond = 0
  named.forEach((root, w) => {
    const at = dag.rootNodes[w] * DAG_NODE_FLOATS
    const past = outsideRootDrawDistance(
      root.drawDistance,
      root.world.elements,
      eye,
      dag.nodes.subarray(at, at + 3),
      dag.nodes.subarray(at + 4, at + 7),
    )
    if (past) beyond++
    // Rejected for the frustum or the error with no distance named, or by the distance it names.
    assert.equal(out[w], free[w] || past, `placement ${w}`)
  })
  assert.ok(beyond > 10 && beyond < 90, `${beyond} of 100 beyond 25 m`)
})

// The cut dispatches as many levels as its packing counts (`levelsDispatched`), and a node deposited
// at a later one is never read. A tree's members stand below its groups, so the count holds them:
// the levels dispatched read the whole descent, and one fewer loses the clusters of the last.
test('the levels the cut dispatches hold every node the tree’s members open, one fewer loses clusters', () => {
  const roots = placementField(71, 6),
    camera = views[0]
  const { dag } = fieldCut(roots, camera, true)
  const uniforms = kernelUniforms(dag, roots, camera, 1)
  const drawn = (levels?: number) =>
    evaluateDagSelectionKernel(dag, uniforms, [], undefined, undefined, levels).drawablePageIds ??
    []
  const dispatched = levelsDispatched({ packed: dag, levelSizes: dag.levelSizes })
  assert.equal(dispatched, dag.levelSizes.length, 'no residency followed: every level')
  assert.deepEqual(drawn(dispatched), drawn(), 'the levels dispatched read the whole descent')
  assert.ok(drawn(dispatched - 1).length < drawn().length, 'a level fewer loses clusters')
})
