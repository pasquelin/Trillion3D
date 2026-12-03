// The copy words' notes at a compaction of the session's ranks (`sceneCopies.ts`): the ranks noted
// moved name other roots once the ranks follow, so the notes are let go and the scene trace writes
// every placement's copy words at its new rank.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { createCopyMoves, noteCopyMoved } from '../../../placement/copyMoves.ts'
import { renumberHeld, renumberingOf } from '../../../placement/ranks/rankMap.ts'
import { sceneCopiesOf } from './sceneCopies.ts'

test('a compaction lets the copies noted moved go: the words are written whole', () => {
  const rt = {
    layout: { selectionRoots: [] },
    vis: { copyMoves: createCopyMoves() },
  } as unknown as WebgpuPagesRuntime
  const read = sceneCopiesOf(rt)
  noteCopyMoved(rt.vis.copyMoves, 2)
  assert.deepEqual(read.moved(0)?.ranks, [2])
  // The first root let go.
  const none = renumberingOf(0, () => true)
  renumberHeld(rt.layout, {
    roots: renumberingOf(3, (old) => old !== 0),
    packed: none,
    items: none,
  })
  assert.equal(read.moved(0), undefined, 'a mark the notes held reads none: every word written')
})
