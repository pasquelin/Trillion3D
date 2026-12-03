// A growth appends roots behind those a parent composes: every link stays, the new roots link as
// any; a list shortened unlinks every root through the one unlink path. On a generated session of
// two composed roots, grown root by root to forty.
import { NO_INDEX } from '../../../../math/src/constants.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { composeWebgpuPlacements } from './gpuCompose.ts'
import { createPlacementRows } from '../rows/rows.ts'
import { forgetRowRoots } from '../update.ts'
import { session, turn } from './composeSession.fixture.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'

test('a growth keeps every link; a shortened list unlinks them all', () => {
  const { rt, rows, frame } = session()
  const roots = rt.layout.selectionRoots as unknown as object[],
    unlinked: number[] = []
  rt.run.gpuSelection = joined(rt.run.gpuSelection!, {
    composedPlacement: (w: number, composed: boolean) => void (!composed && unlinked.push(w)),
  })
  const first = {}
  composeWebgpuPlacements(
    rt,
    first,
    turn(0),
    [0, 1].map((index) => ({ rows, index, local: turn(0) })),
    true,
  )
  frame()
  // Roots appended one by one, each placed by rows of its own: a second parent links the last.
  for (let k = 2; k < 40; k++) {
    const own = createPlacementRows(1)
    roots.push({
      placement: { rows: own, index: 0 },
      world: { elements: new Float32Array(turn(k)) },
      pages: [],
    })
    // As a growth adopts its roots (`../webgpuGrownCut.ts`): the rows' index is built again.
    forgetRowRoots(roots)
    if (k === 39)
      composeWebgpuPlacements(rt, {}, turn(1), [{ rows: own, index: 0, local: turn(0) }], true)
  }
  const parentOf = rt.compose!.parentOf
  assert.deepEqual([parentOf[0], parentOf[1]], [0, 0], 'the first parent still poses its two')
  assert.equal(parentOf[39], 1, 'the new root follows its own parent')
  assert.ok(parentOf.subarray(2, 39).every((p) => p === NO_INDEX))
  assert.deepEqual(unlinked, [], 'nothing unlinked')
  // Another, shorter list: every root unlinked, through the one path.
  const dropped = (roots[39] as { world: object }).world
  roots.length = 2
  forgetRowRoots(roots)
  composeWebgpuPlacements(rt, first, turn(0), [], false)
  assert.deepEqual(
    unlinked.sort((a, b) => a - b),
    [0, 1, 39],
  )
  // The root the list no longer names is let go by its view, not by a rank the new list reads.
  assert.equal(Object.getOwnPropertyDescriptor(dropped, 'elements')?.writable, true)
  assert.ok(!('stamp' in dropped), 'its stamp no longer follows the discarded composition')
})
