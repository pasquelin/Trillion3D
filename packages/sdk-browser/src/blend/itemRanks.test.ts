// The transparent pass at a compaction of the session's ranks (`itemRanks.ts`): the items let go for
// good leave it and their copies the session's list — a copy still waiting to join kept —, those that
// stay take the first ranks in their order, the counts and the draw list follow them, the table is
// the one an open of them makes, its rows written again into the compaction's buffers, and every
// corner of the occlusion test is derived again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebgpuBlendState, type BlendGpuItem } from './state.ts'
import { createTransparentTable } from './transparent/table.ts'
import type { BlendCopy } from '../geometry/cluster/blendCopyContract.ts'
import { renumberHeld, renumberingOf } from '../placement/ranks/rankMap.ts'
import { holdItemRanks } from './itemRanks.ts'
import { appendAll } from '../../../math/src/sequence/lists.ts'

test('the items let go leave the pass and their copies the list, those that stay at the first ranks', () => {
  const blendState = createWebgpuBlendState()
  const copies = [0, 1, 2, 3].map((k) => ({ renderOrder: k }) as unknown as BlendCopy)
  // The first parked by a class move, the second let go for good, the third transmissive; the last
  // copy waits to join.
  const items = [0, 1, 2].map(
    (k) =>
      ({
        copy: copies[k],
        surface: {},
        retired: k < 2,
        left: k === 1 || undefined,
        transmissive: k === 2,
      }) as unknown as BlendGpuItem,
  )
  appendAll(blendState.blendGpu, items)
  appendAll(blendState.visibleBlend, items)
  Object.assign(blendState, { retiredItems: 2, transmissive: 1, occlusionEpoch: 3 })
  blendState.table = createTransparentTable([], [], items)
  let rewritten = 0
  blendState.compaction = { rewrite: () => void rewritten++ } as never
  const layout = {},
    setup = { blendCopies: [...copies] }
  holdItemRanks({ layout, blendState, setup, vis: {} } as never)
  const none = renumberingOf(0, () => true)
  renumberHeld(layout, { roots: none, packed: none, items: renumberingOf(3, (old) => old !== 1) })
  assert.deepEqual(blendState.blendGpu, [items[0], items[2]])
  assert.deepEqual(blendState.visibleBlend, [items[0], items[2]], 'the draw list with them')
  assert.deepEqual(setup.blendCopies, [copies[0], copies[2], copies[3]], 'the waiting copy kept')
  assert.deepEqual([blendState.retiredItems, blendState.transmissive], [1, 1])
  assert.deepEqual(blendState.table.pagedItems, [items[0], items[2]])
  assert.equal(rewritten, 1, 'the table’s rows written again')
  assert.equal(blendState.occlusionEpoch, -1, 'every corner derived again')
  assert.equal(blendState.blendIndex.revision, 1, 'the index by node made again')
})
