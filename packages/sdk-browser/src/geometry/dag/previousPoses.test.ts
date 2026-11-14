// The poses the last drawn frame drew cross a cut's swap (`previousPoses.ts`, `adopt`): by rank
// where the new cut grew over the old one's placements, run by run where it was packed over those
// a compaction keeps — each pose at its placement's new rank, so no velocity jumps for it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { RecordTexture } from '../../gpu/core/recordTexture.ts'
import { renumberingOf } from '../../placement/ranks/rankMap.ts'
import { WORLD_TABLE } from './worlds/worldTable.ts'
import { createPreviousPoses } from './previousPoses.ts'

/** A table that notes the texels copied out of it: the field, the first texel, where they land and
 *  how many. */
function noting() {
  const copies: (string | number)[][] = []
  const copyTexels = (
    _: unknown,
    __: unknown,
    field: string,
    from: number,
    at: number,
    n: number,
  ) => void copies.push([field, from, at, n])
  return { table: { copyTexels } as unknown as RecordTexture, copies }
}

/** The copies of the poses of placements `[from, from + n)` to placements from `at`, field by
 *  field, in texels. */
const posesCopied = (from: number, at: number, n: number) =>
  (['Matrix', 'Origin'] as const).map((field) => {
    const texels = WORLD_TABLE.fields[field]
    return [field, from * texels, at * texels, n * texels]
  })

test('a cut packed over the placements a compaction keeps takes each kept pose at its new rank', () => {
  const { device } = fakeDevice()
  const poses = createPreviousPoses(device, noting().table, 3),
    older = noting()
  // Four placements, the second let go.
  poses.adopt(
    { table: older.table, count: 4 },
    renumberingOf(4, (old) => old !== 1),
  )
  assert.deepEqual(older.copies, [...posesCopied(0, 0, 1), ...posesCopied(2, 1, 2)])
})

test('a cut grown over the old one’s placements takes their poses by rank', () => {
  const { device } = fakeDevice()
  const poses = createPreviousPoses(device, noting().table, 5),
    older = noting()
  poses.adopt({ table: older.table, count: 3 })
  assert.deepEqual(older.copies, posesCopied(0, 0, 3))
})
