// What a kept group of the placement tree hands its members in the shadow views' descent
// (`traversalWgsl.ts`, `DescentShape.members`): the group's word — the layers that draw under its box,
// `pagedShadowDescentGroupDraws` — goes into every member's entry (`openCell`), the level hands it to the
// member's test (`levelStep`), which asks the member's gate (`pagedShadowDescentMemberTested`) before its
// root's whole test. The camera's cut hands its members no word and tests each whole, its text as it
// was. What the gate keeps is proved on the shipped text whole by `descentCellPages.test.ts`.

import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { DAG_SELECTION_SHADER } from '../../../../geometry/dag/shader/selectionShader.fixture.ts'
import { LEVEL_LANES } from '../../../../geometry/dag/shader/levelWgsl.ts'
import {
  NODE_CHILD_COUNT,
  NODE_FIRST_CHILD,
  NODE_KIND,
} from '../../../../geometry/dag/nodeLayout.ts'
import { TREE_CELL, TREE_GROUP } from '../../../../geometry/dag/placement/placementTree.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import { pagedShadowDescentWgsl } from './traversalWgsl.ts'

const VIEWS = pagedShadowDescentWgsl({ ...SUNS_LAYOUT, prefilteredDistant: false })
const NODES = 500

/** Tree node 7, a group of five members from 40; node 3, a cell of two children from 10. */
const TREE: Record<number, Record<number, number>> = {
  7: { [NODE_KIND]: TREE_GROUP, [NODE_FIRST_CHILD]: 40, [NODE_CHILD_COUNT]: 5 },
  3: { [NODE_KIND]: TREE_CELL, [NODE_FIRST_CHILD]: 10, [NODE_CHILD_COUNT]: 2 },
}

/** `program`'s `openCell` on `t`: the entries it appends and the cells it tests. */
function openCell(program: string, t: number) {
  const appended: number[][] = [],
    tested: number[] = []
  const run = shaderRun<{ openCell(dst: number, t: number): void }>(program, ['openCell'], {
    cutView: { nodeCount: NODES },
    treeWord: (node: number, word: number) => TREE[node]![word]!,
    queueAppend: (...a: number[]) => void appended.push(a),
    testCell: (_dst: number, child: number) => void tested.push(child),
    pagedShadowDescentGroupDraws: (group: number) => 0x10000 | group,
  })
  run.openCell(2, t)
  return { appended, tested }
}

test('a kept group hands its members its word, the camera’s none; a cell tests its children', () => {
  assert.deepEqual(openCell(VIEWS, 7), { appended: [[2, NODES + 40, 5, 0x10007]], tested: [] })
  assert.deepEqual(openCell(DAG_SELECTION_SHADER, 7).appended, [[2, NODES + 40, 5, 0]])
  assert.deepEqual(openCell(VIEWS, 3), { appended: [], tested: [10, 11] })
})

test('the level hands a member its entry’s word, and the member is tested only where its gate asks', () => {
  // Member entries as a kept group deposits them: the member, its group's word, its view.
  const entries = [
    [NODES + 0, 0x10005, 0],
    [NODES + 1, 0x10005, 0],
    [NODES + 2, 0x10005, 1],
    [NODES + 3, 0, 1],
  ]
  const asked: number[][] = [],
    roots: number[] = []
  const run = shaderRun<{ levelStep(src: number, thread: number, lid: number): void }>(
    VIEWS,
    ['levelStep'],
    {
      ...{ work: new Array<number>(8).fill(0), laneHeld: new Array<number>(16).fill(0) },
      ...{ deformReach: 0, descentView: 0, hasTree: () => true },
      cutView: { nodeCount: NODES, cellBase: 400, nodeBudget: 1 << 20 },
      ...{ queueCounter: () => 0, queueGroups: () => 1, queueStartWord: () => 2 },
      ...{ resetGrid: () => {}, passWord: () => 3, queueAfter: () => 0, nodeTotalWord: () => 4 },
      queueHeld: () => entries.length,
      queueEntry: (_src: number, s: number) => 3 * s,
      flagAt: (i: number) => entries[Math.floor(i / 3)]![i % 3]!,
      ...{ treeMember: (k: number) => 100 + k, opensRoot: () => true, drawnAlways: () => false },
      pagedShadowDescentMemberTested: (k: number, held: number) => {
        asked.push([k, held])
        return k !== 1
      },
      testRoot: (_dst: number, w: number) => void roots.push(w),
      ...{ testCell: () => {}, openCell: () => {}, openNode: () => {} },
    },
  )
  for (let t = 0; t < entries.length * LEVEL_LANES; t++) run.levelStep(1, t, t % 64)
  assert.deepEqual(asked, [
    [0, 0x10005],
    [1, 0x10005],
    [2, 0x10005],
    [3, 0],
  ])
  assert.deepEqual(roots, [100, 102, 103], 'member 1 left at its group, untested')
})
