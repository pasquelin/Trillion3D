// A placement new to its slot (#1598) takes as its previous pose the one its drawn frame sends: the
// copy waits for that frame's poses — the host's sends, the composition's pass — and lands as the
// cut syncs its tables, before it cuts (`runtime/runtime.ts`, `syncTables`; `previousPoses.ts`,
// `posed`). On the selection's fixture over the kit's device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixtureSelection } from './selection/selectionHelpers.fixture.ts'
import { keptMatrix } from './keptMatrix.fixture.ts'

test('a placement new to its slot takes the pose its drawn frame sent as the cut syncs, before it cuts', async () => {
  const { dag, uniforms, selection } = await fixtureSelection()
  /** Word 0 of placement 0's kept matrix: its scale along x, a word the cut reads. */
  const kept = () => keptMatrix(selection.poses.table, 0)[0]
  const drawn = dag.worlds[0]
  // The page wrote a new instance into placement 0's slot; the frame opens, is drawn, sends it.
  selection.followPoses(Int32Array.of(0, -1), 1)
  selection.keepPoses()
  selection.posesDrawn()
  const next = dag.worlds.slice()
  next[0] = drawn + 0.5
  selection.updateWorlds(next)
  assert.equal(kept(), drawn, 'the pose it was drawn at, until the frame posed it')
  selection.dispatch(uniforms)
  assert.equal(kept(), next[0], 'its own pose: no motion made up')
})
