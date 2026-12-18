// The poses the last drawn frame drew cross a cut's swap (`previousPoses.ts`, `adopt`), and the
// worlds they were kept from before them (`adoptWorlds`): by rank where the new cut grew over the old
// one's placements, run by run where it was packed over those a compaction keeps — each pose at its
// placement's new rank, so no velocity jumps for it —, within the placements the old one holds and
// the new one's room: past them, the new cut's own worlds, written from the rows, stand.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { RecordTexture } from '../../gpu/core/recordTexture.ts'
import { renumberingOf } from '../../placement/ranks/rankMap.ts'
import { WORLD_TABLE } from './worlds/worldTable.ts'
import { createPreviousPoses } from './previousPoses.ts'
import { follows, markDrawn, markEncoded } from './bornMarks.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

/** `mark`'s pyramid encoded and submitted at the poses `k` holds now (`markEncoded`, `markDrawn`). */
function drawnAt(k: Parameters<typeof markEncoded>[0], mark: { bornFirst: number }) {
  const pending = { bornFirst: 0 }
  markEncoded(k, pending)
  markDrawn(mark, pending)
}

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

/** The kept poses of `count` placements on a device, of which the cut holds `held`, and those of
 *  the cut they replace, laid out for `room` placements and holding `before` of them — never more
 *  than it is laid out for —, whose worlds' and kept poses' tables note what is copied out of them. */
function swapped(count: number, room: number, before: number, held = count) {
  assert.ok(before <= room && held <= count, 'a cut holds no more placements than its room')
  const { device } = fakeDevice()
  const poses = createPreviousPoses(device, noting().table, count, undefined, () => held),
    old = createPreviousPoses(device, noting().table, room, undefined, () => before),
    worlds = noting(),
    older = noting()
  const kept = { ...old.kept, worlds: worlds.table, table: older.table }
  return { poses, old, older: { kept }, worlds, table: older }
}

test('a cut packed over the placements a compaction keeps takes each kept pose and world at its new rank', () => {
  const { poses, older, worlds, table } = swapped(3, 4, 4)
  // Four placements, the second let go.
  const ranks = renumberingOf(4, (old) => old !== 1)
  assert.equal(poses.adoptWorlds(older, ranks), 3, 'the three placements kept took theirs')
  poses.adopt(older, ranks)
  const runs = [...posesCopied(0, 0, 1), ...posesCopied(2, 1, 2)]
  assert.deepEqual(table.copies, runs, 'the kept poses')
  assert.deepEqual(worlds.copies, runs, 'the worlds they were kept from')
})

test('a cut grown over the old one’s placements takes theirs alone by rank, never the room the old one kept', () => {
  // The old cut's tables are laid out for 5 placements and hold 3: past them its worlds hold none,
  // which would overwrite those the new cut, laid out for 6, packed there.
  const { poses, older, worlds, table } = swapped(6, 5, 3)
  assert.equal(poses.adoptWorlds(older), 3, 'the three it holds')
  poses.adopt(older)
  assert.deepEqual(table.copies, posesCopied(0, 0, 3), 'the kept poses')
  assert.deepEqual(worlds.copies, posesCopied(0, 0, 3), 'the worlds they were kept from')
})

test('a compaction copies the worlds of the placements the old cut holds alone, within the new cut’s room', () => {
  // The old cut laid out for 6 placements holds 3, the second let go: its room past them holds no
  // world, though the renumbering spans it.
  const held = swapped(6, 6, 3)
  const ranks = renumberingOf(6, (old) => old !== 1)
  assert.equal(held.poses.adoptWorlds(held.older, ranks), 2, 'the two it holds and keeps')
  assert.deepEqual(held.worlds.copies, [...posesCopied(0, 0, 1), ...posesCopied(2, 1, 1)])
  // A new cut of 2 placements over the 4 an old one holds and keeps: its room bounds the copy.
  const room = swapped(2, 4, 4)
  const all = renumberingOf(4, () => true)
  assert.equal(room.poses.adoptWorlds(room.older, all), 2, 'its room alone')
  assert.deepEqual(room.worlds.copies, posesCopied(0, 0, 2))
})

test('a grown cut takes the old one’s follows of the placements it held alone, and the placements it adds arrive', () => {
  // The old cut laid out for 5 placements holds 3, a follow named at its placement 1 and one past
  // what it holds, at 4; the new one, laid out for 6, holds 5.
  const { poses, old, older } = swapped(6, 5, 3, 5)
  old.follow(Int32Array.of(1, 0, 4, 2), 2)
  poses.adopt(older)
  const follows = poses.kept.follows.held()!
  assert.equal(follows.source[1], 0, 'the follow of a placement it held, taken')
  assert.deepEqual([...follows.noted.take()], [1], 'none past those it held')
  // `[3, 5)` arrive, placement 4 among them as a newcomer; placement 5, room past what it holds, not.
  assert.deepEqual([...follows.fresh.take()], [3, 4])
  assert.deepEqual([follows.source[3], follows.source[4]], [-1, -1])
  assert.equal(follows.stamp[5], 0, 'no follow named for the room past them')
})

// The placements made since a pyramid was drawn, which it never saw (#1618, I5): its mark
// (`./bornMarks.ts`) — none of a cut it was never drawn on; reset as the frame that built it is
// submitted; lowered by those a growth appends; at their new ranks in the cut that replaces it, with
// those it adds behind the ones it takes — and nothing else: another view drawn moves it not.
test('a pyramid’s mark holds the placements made since it was drawn, across cuts', () => {
  const compacted = swapped(8, 6, 6),
    { old } = compacted
  const mark = { bornFirst: 0 }
  assert.equal(follows(old.kept, mark), false, 'never drawn: it bounds nothing')
  drawnAt(old.kept, mark)
  assert.equal(mark.bornFirst, 6, 'drawn: none since')
  old.born(4, 2)
  assert.equal(mark.bornFirst, 4, 'two appended')
  old.drawing()
  old.drawn()
  assert.equal(mark.bornFirst, 4, 'another view drawn: still made since this pyramid')
  // A compaction lets the second placement go: the four before them keep three ranks.
  compacted.poses.adopt(
    compacted.older,
    renumberingOf(6, (rank) => rank !== 1),
  )
  assert.deepEqual([follows(compacted.poses.kept, mark), mark.bornFirst], [true, 3], 'new ranks')
  const grown = swapped(8, 6, 5)
  const other = { bornFirst: 0 }
  drawnAt(grown.old.kept, other)
  grown.poses.adopt(grown.older)
  assert.equal(other.bornFirst, 5, 'a growth: those it adds behind the five it takes')
  drawnAt(grown.poses.kept, other)
  assert.equal(other.bornFirst, 8)
})

// A compaction whose kept placements all lie past the new cut's room copies none: no command buffer
// is made and sent for nothing.
test('a compaction that keeps no placement within the new cut’s room submits nothing', () => {
  const { poses, older } = swapped(0, 2, 2)
  let submits = 0
  const queue = poses.kept.device.queue,
    submit = queue.submit.bind(queue)
  queue.submit = (buffers) => (submits++, submit(buffers))
  assert.equal(
    poses.adoptWorlds(
      older,
      renumberingOf(2, () => true),
    ),
    0,
  )
  assert.equal(submits, 0)
})

// The marks of frames encoded and never submitted — their pyramid dropped — leave the kept poses as
// they are collected, whether or not a placement is made: the list stays bounded.
test('the marks of pyramids dropped unsubmitted leave the kept poses, no placement made', async () => {
  const k = { marks: [] as WeakRef<{ bornFirst: number }>[], count: 8 }
  for (let image = 0; image < 64; image++) markEncoded(k, { bornFirst: 0 })
  await collectUntil(() => k.marks.every((held) => !held.deref()))
  const mark = { bornFirst: 0 }
  drawnAt(k, mark)
  assert.equal(k.marks.length, 1, 'the mark drawn alone')
  assert.equal(follows(k, mark), true)
})
