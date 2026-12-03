// The composition at a compaction of the session's ranks (`composeRanks.ts`): each link keeps its
// parent and its local at its root's new rank, the room the roots let go composes none, and the
// composition goes on over the same links — a parent's move composes each root that stays at its
// own local, read at its new rank —, never unlinked nor made again for the shorter list.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { createPlacementRows } from '../rows/rows.ts'
import { forgetRowRoots } from '../update.ts'
import { compactList, renumberHeld, renumberingOf } from '../ranks/rankMap.ts'
import { composeRuntime } from './composeRuntime.fixture.ts'
import { turn } from './composeSession.fixture.ts'
import { composeWebgpuPlacements } from './gpuCompose.ts'
import { composeState } from './gpuComposeLinks.ts'
import { everyComposed, slotRanks } from './gpuComposeState.ts'

/** No packed page, no item: a compaction of the roots alone. */
const none = renumberingOf(0, () => true)

test('a compaction keeps every link at its root’s new rank, the composition going on', () => {
  const rows = createPlacementRows(3)
  const roots = [0, 1, 2].map((index) => ({
    placement: { rows, index },
    world: { elements: new Float64Array(turn(index)) },
  }))
  const rt = composeRuntime(roots)
  // The second and the third follow the parent, each at a local of its own.
  const parent = {}
  composeWebgpuPlacements(
    rt,
    parent,
    turn(0),
    [1, 2].map((index) => ({ rows, index, local: turn(index) })),
    true,
  )
  const state = rt.compose!
  // The first root let go; the lists follow.
  const map = renumberingOf(3, (old) => old !== 0)
  renumberHeld(rt.layout, { roots: map, packed: none, items: none })
  compactList(roots, map)
  forgetRowRoots(roots)
  assert.deepEqual(
    Array.from(state.parentOf.subarray(0, 3)),
    [0, 0, NO_INDEX],
    'each link at its new rank, the room let go composing none',
  )
  assert.equal(state.roots, 2)
  assert.deepEqual(Array.from(everyComposed(state)).sort(), [0, 1])
  assert.deepEqual(Array.from(slotRanks(state, 0)), [0, 1])
  // The parent moves: the root last in the list is composed at its own local, read at its rank.
  const moved = new Float64Array(turn(0.5))
  composeWebgpuPlacements(rt, parent, moved, [], false)
  assert.equal(composeState(rt), state, 'the same composition, never made again')
  const expected = new Float64Array(16)
  multiplyMatrix4(expected, moved, new Float64Array(turn(2)))
  assert.deepEqual(Array.from(roots[1].world.elements), Array.from(expected))
})
