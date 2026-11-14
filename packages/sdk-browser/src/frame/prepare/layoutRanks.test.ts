// The layout's tables by root follow a compaction of the session's ranks (`layout.ts`): the
// placements' records keep each record at its new rank as it was last made — the point a copy is
// culled at does not move for the compaction —, and count the placements that stay; the roots the
// views may not draw keep their facts at their new ranks, those of a root let go dropped.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebgpuPagesLayout } from './layout.ts'
import type { WebgpuPagesSetup } from './setup.ts'
import type { PlacementInfoSource } from '../../geometry/clusters/placementInfo.ts'
import { PLACEMENT_INFO_BYTES } from '../../geometry/dag/info/placementInfoLayout.ts'
import { INSTANCE_DATA_STRIDE, type PlacementOf } from '../../placement/rows/rows.ts'
import { compactList, renumberHeld, renumberingOf } from '../../placement/ranks/rankMap.ts'
import { HIDDEN_SHADOW_ROOT, WORLD_SPACE_ROOT } from '../../visibility/shader/castingMark.ts'

/** A layout of no root: its tables by root are the test's. */
const emptyLayout = () =>
  createWebgpuPagesLayout(
    { roots: [], bootstrap: [], cap: 64, census: { unitPages: 1 } } as unknown as WebgpuPagesSetup,
    () => -1,
  )

/** No packed page, no item: a compaction of the roots alone. */
const none = renumberingOf(0, () => true)

test('the placements’ records keep each record at its new rank, as it was last made', () => {
  const layout = emptyLayout(),
    info = layout.clusters.placementInfo
  // Three placements, the last a copy of a model's instances that fades in group 3.
  const instanceData = new Float32Array(INSTANCE_DATA_STRIDE)
  instanceData[1] = 3
  const rows: (PlacementOf | undefined)[] = [
    undefined,
    undefined,
    { rows: { instanceData }, index: 0 } as unknown as PlacementOf,
  ]
  const culled: number[] = []
  info.bind({
    deformWord: () => 0,
    offsets: () => undefined,
    hlod: () => 0,
    infoShift: () => 0,
    pageBase: () => 0,
    outputs: () => undefined,
    pageCount: () => 0,
    row: (rank) => rows[rank],
    centre: (_, into) => into.fill(0),
    drawsCopy: () => {},
    cullMoved: (rank) => void culled.push(rank),
    layer: () => 0,
  } satisfies PlacementInfoSource)
  let bytes = 0
  const device = {
    queue: {
      writeBuffer: (_: GPUBuffer, __: number, data: Uint32Array) => (bytes += data.byteLength),
    },
  } as unknown as GPUDevice
  const buffer = { size: 8 * PLACEMENT_INFO_BYTES } as GPUBuffer,
    outputs = { size: 0 } as GPUBuffer
  info.markAll(3)
  info.flush(device, buffer, outputs, true)
  assert.deepEqual(culled, [2], 'the copy took its fade group')
  // The second placement let go; the lists follow, then the records are made again, as the float
  // pool's tail laid out again makes them (`followPooledBlocks`).
  const roots = renumberingOf(3, (old) => old !== 1)
  renumberHeld(layout, { roots, packed: none, items: none })
  compactList(rows, roots)
  info.layOut(2)
  culled.length = 0
  bytes = 0
  info.flush(device, buffer, outputs, true)
  assert.deepEqual(culled, [], 'the copy, at its new rank, culled where it was')
  assert.equal(bytes, 2 * PLACEMENT_INFO_BYTES, 'the records of the placements that stay')
})

test('the roots the views may not draw keep their facts at their new ranks', () => {
  const layout = emptyLayout(),
    hidden = layout.viewHidden
  // The second root stands for a first-person object, the third hides from its owner's views, the
  // fourth is hidden and casts while hidden.
  hidden.note(1, { mark: WORLD_SPACE_ROOT })
  hidden.setViewed(2, true)
  hidden.note(3, { hidden: true, mark: HIDDEN_SHADOW_ROOT })
  hidden.sync(4, 0, 0)
  assert.deepEqual(hidden.ranks, [1, 2, 3])
  // The first two let go.
  renumberHeld(layout, { roots: renumberingOf(4, (old) => old > 1), packed: none, items: none })
  assert.deepEqual(hidden.ranks, [0, 1], 'the facts of the roots that stay, at their new ranks')
  assert.ok(hidden.isCaster(1) && !hidden.isCaster(0))
  assert.deepEqual(hidden.standInRanks, [], 'the stand-in let go with its root')
})
