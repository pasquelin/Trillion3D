// The poses the last drawn frame drew cross a cut's swap (`previousPoses.ts`, `adopt`), and the
// worlds they were kept from with them (`adoptKept`): by rank where the new cut grew over the old
// one's placements, run by run where it was packed over those a compaction keeps — each pose at its
// placement's new rank, so no velocity jumps for it.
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

/** The kept poses of `count` placements on a device, and those of the cut they replace, laid out
 *  for `room` placements and holding `before`, whose worlds' and kept poses' tables note what is
 *  copied out of them. */
function swapped(count: number, before: number, room = before) {
  const { device } = fakeDevice()
  const poses = createPreviousPoses(device, noting().table, count),
    worlds = noting(),
    older = noting()
  const kept = {
    ...poses.kept,
    worlds: worlds.table,
    table: older.table,
    count: room,
    held: () => before,
  }
  return { poses, older: { kept }, worlds, table: older }
}

test('a cut packed over the placements a compaction keeps takes each kept pose and world at its new rank', () => {
  const { poses, older, worlds, table } = swapped(3, 4)
  // Four placements, the second let go.
  poses.adopt(
    older,
    renumberingOf(4, (old) => old !== 1),
  )
  const runs = [...posesCopied(0, 0, 1), ...posesCopied(2, 1, 2)]
  assert.deepEqual(table.copies, runs, 'the kept poses')
  assert.deepEqual(worlds.copies, runs, 'the worlds they were kept from')
})

test('a cut grown over the old one’s placements takes their poses and worlds by rank', () => {
  const { poses, older, worlds, table } = swapped(5, 3)
  poses.adopt(older)
  assert.deepEqual(table.copies, posesCopied(0, 0, 3), 'the kept poses')
  assert.deepEqual(worlds.copies, posesCopied(0, 0, 3), 'the worlds they were kept from')
})

test('a cut grown over the old one’s placements takes theirs alone, never the room the old one kept', () => {
  // The old cut's tables are laid out for 8 placements and hold 3: past them its worlds hold none,
  // which would overwrite those the new cut packed there.
  const { poses, older, worlds, table } = swapped(8, 3, 8)
  poses.adopt(older)
  assert.deepEqual(table.copies, posesCopied(0, 0, 3), 'the kept poses')
  assert.deepEqual(worlds.copies, posesCopied(0, 0, 3), 'the worlds they were kept from')
})
