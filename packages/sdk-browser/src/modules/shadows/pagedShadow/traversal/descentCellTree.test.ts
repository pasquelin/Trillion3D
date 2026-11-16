// The placement tree as the shadow descent walks its cells (`traversalWgsl.ts`): the walk down the tree
// reaches the groups under each cell (`pagedShadowTreeGroupsUnder`), and the classes kernels make each node the
// union of its members' classes (`pagedShadowDescentGroupClasses`, `pagedShadowDescentCellClasses`), none in a frame
// with no view. What a class keeps of a cell is `descentCells.test.ts`'s.

import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../../../math/src/sequence/random.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { pagedShadowDescentWgsl } from './traversalWgsl.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import { placementTreeShape } from '../../../../geometry/dag/placement/placementTree.ts'
import { packPlacementTree } from '../../../../geometry/dag/placement/placementTreePack.ts'
import { DAG_NODE_FLOATS } from '../../../../geometry/dag/types.ts'
import {
  NODE_CHILD_COUNT,
  NODE_FIRST_CHILD,
  NODE_KIND,
} from '../../../../geometry/dag/nodeLayout.ts'
import { TREE_GROUP } from '../../../../geometry/dag/placement/placementTree.ts'

const PROGRAM = pagedShadowDescentWgsl({ ...SUNS_LAYOUT, prefilteredDistant: false })
const C = wgslConstants(PROGRAM)

test('the walk down the tree reaches the groups under each cell, and every group from the top', () => {
  for (const members of [65, 4096, 4097, 300_000]) {
    const tree = placementTreeShape({ members, worlds: members }, 0)!
    tree.count = members
    packPlacementTree({ mark: new Uint32Array(members), worldSources: [] }, tree)
    const ints = new Uint32Array(tree.nodes.buffer)
    const word = (n: number, k: number) => ints[n * DAG_NODE_FLOATS + k]!
    const { pagedShadowTreeGroupsUnder } = shaderRun<{
      pagedShadowTreeGroupsUnder(a: number, b: number): number[]
    }>(PROGRAM, ['pagedShadowTreeGroupsUnder'], { ...C, treeWord: word })
    // The groups under node `t`, as `openCell` opens them level by level.
    const groupsUnder = (t: number): number[] =>
      word(t, NODE_KIND) === TREE_GROUP
        ? [t]
        : Array.from({ length: word(t, NODE_CHILD_COUNT) }, (_, k) =>
            groupsUnder(word(t, NODE_FIRST_CHILD) + k),
          ).flat()
    const groups = tree.levels.at(-1)!
    assert.deepEqual(pagedShadowTreeGroupsUnder(0, tree.levels[0]!.count - 1), [
      groups.base,
      groups.base + groups.count,
    ])
    for (let t = 0; t < groups.base; t++) {
      const under = groupsUnder(t)
      assert.deepEqual(pagedShadowTreeGroupsUnder(t, t), [under[0], under.at(-1)! + 1], `cell ${t}`)
      assert.equal(under.length, under.at(-1)! + 1 - under[0]!, `cell ${t}: its groups run on`)
    }
  }
})

test('the classes kernels make each node of the tree the union of its members’, and none in a frame with no view', () => {
  const random = mulberry32(15780)
  for (const members of [70, 4097]) {
    const tree = placementTreeShape({ members, worlds: members }, 0)!
    tree.count = members
    packPlacementTree({ mark: new Uint32Array(members), worldSources: [] }, tree)
    const ints = new Uint32Array(tree.nodes.buffer)
    const word = (n: number, k: number) => ints[n * DAG_NODE_FLOATS + k]!
    const groups = tree.levels.at(-1)!
    const classOf = Array.from({ length: members }, () => 1 << Math.floor(random() * 12))
    const union = (t: number): number => {
      const first = word(t, NODE_FIRST_CHILD),
        count = word(t, NODE_CHILD_COUNT)
      let held = 0
      for (let k = first; k < first + count; k++)
        held |= word(t, NODE_KIND) === TREE_GROUP ? classOf[k]! : union(k)
      return held
    }
    for (const views of [1, 0]) {
      const work = new Uint32Array(1 + groups.base + groups.count).fill(0xdead)
      work[0] = 0
      // A workgroup's lanes run last to first, so that its first lane reads what every lane wrote
      // before the barrier, as the device's does.
      const dispatch = (entry: string, count: number) => {
        for (let g = 0; g < count; g++) {
          const kernel = shaderRun<
            Record<string, (at: number[], n: number[], lane: number) => void>
          >(PROGRAM, [entry], {
            ...C,
            ...{ work, classHeld: 0, classViews: views, classBase: () => 0 },
            ...{ cutView: { treeTop: tree.levels[0]!.count }, treeWord: word },
            pagedShadowDescentMemberClass: (k: number) => classOf[k],
            descentViews: () => views,
            workgroupBarrier: () => {},
            workgroupUniformLoad: (p: { get(): number }) => p.get(),
          })
          for (let lane = 63; lane >= 0; lane--) kernel[entry]!([g, 0, 0], [count, 1, 1], lane)
        }
      }
      dispatch('pagedShadowDescentGroupClasses', groups.count)
      dispatch('pagedShadowDescentCellClasses', Math.max(1, groups.base))
      if (!views) {
        assert.ok(
          work.every((w, i) => w === (i ? 0xdead : 0)),
          'no view: no class made',
        )
        continue
      }
      assert.equal(work[0], 1, 'the classes are made')
      for (let t = 0; t < groups.base + groups.count; t++)
        assert.equal(work[1 + t], union(t), `node ${t} of ${members} members`)
    }
  }
})
