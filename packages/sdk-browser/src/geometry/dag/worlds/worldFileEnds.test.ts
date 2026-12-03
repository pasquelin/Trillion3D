// A cell file held under the actor over its HLOD 0 cell waits for that cell's swap (`worldHeld.ts`),
// and no longer than what can come: a cell waiting on what does not come — a file refused for good,
// an actor whose hold failed or whose rows wait for room the session refused — waits for nothing,
// and its files show their sources, there, rather than a coarser actor alone for good; nor is a
// file held under an actor that draws nothing, every root of it given up for good — one with a part
// of its roots given up, or rows, holds it. On the world the gate's proofs cut, followed
// (`worldFileSwap.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { followed } from './worldFileSwap.fixture.ts'
import { CELL_TOLD } from './worldFollow.ts'

// A hold lasts only while its cell is waited for: a cell that can never show — a file of it
// refused for good, or held back by a child whose actor failed and cannot show along — waits for
// nothing (`worldUnshown.ts`), and its files show their sources, there, rather than a coarser actor
// alone for good.
test('a cell file whose cell can never show draws its sources: no hold that cannot end', () => {
  // A file of cell 0 refused for good.
  const lost = followed()
  lost.follower.placeInCell(0, 0, 0, 0, true)
  lost.follower.show(0, 0, CELL_TOLD.wished | CELL_TOLD.lost)
  lost.follower.sync()
  assert.equal(lost.follower.fileShown(0, 0), true, 'a file of its cell refused for good')
  // Cell 0 and cell 2 lie in cell 1, a top; cell 2's actor failed for good, and cell 2, wished no
  // more, cannot show along: cell 1 stays on its own actor, and cell 0 under it waits for nothing.
  const failed = followed((world) => {
    world.parent[0] = world.parent[2] = 1
  })
  failed.away.add(failed.rootOf(2))
  failed.reach()
  failed.follower.placeInCell(0, 0, 0, 0, true)
  failed.follower.show(0, 2, CELL_TOLD.failed)
  failed.follower.show(0, 1, CELL_TOLD.wished)
  failed.follower.show(0, 0, CELL_TOLD.wished)
  failed.follower.sync()
  assert.equal(failed.follower.visible(0, 1), false, 'cell 1 held back for good')
  assert.equal(failed.follower.fileShown(0, 0), true, 'a cell above it held back for good')
})

// A sibling's actor whose rows wait for room the session refused is told failed while it lasts
// (`roomless`, `../../hlod/hlodRows.ts`): the cell above stops waiting for it, the file held under
// that cell's actor shows and everything wished shows its own content; the room come and the rows
// placed, the cell above swaps in and the file waits again, under its own cell's actor.
test('a file held while a sibling actor waits for refused room shows, and is held again once room comes', () => {
  // Cell 0 and cell 2 lie in cell 1, of HLOD 1; cell 2's actor places rows.
  const { follower, drawn } = followed((world) => {
    world.parent[0] = world.parent[2] = 1
    world.layer[1] = 1
    world.rowsOf[2] = 1
  })
  follower.placeInCell(0, 0, 0, 0, true)
  follower.show(0, 1, CELL_TOLD.wished)
  follower.show(0, 0, CELL_TOLD.wished)
  follower.sync()
  assert.deepEqual(
    drawn([0], 1),
    [[false, true]],
    "cell 2's rows on their way: held under cell 1's actor",
  )
  follower.show(0, 2, CELL_TOLD.failed)
  follower.sync()
  assert.deepEqual(
    drawn([0], 1),
    [[true, true]],
    'room refused: the file shows, cell 1 waiting for nothing',
  )
  assert.equal(follower.shown, true, 'everything wished shows its own content')
  follower.show(0, 2, CELL_TOLD.rows)
  follower.sync()
  assert.deepEqual(
    [follower.visible(0, 1), ...drawn([0])],
    [true, [false, true]],
    "room come: cell 1 shown, the file held under its own cell's actor",
  )
})

// An actor every root of which is given up for good, with no row, draws nothing (`refused`,
// `worldPlacements.ts`; `drawsNothing`, `worldReady.ts`): no file is held under it, its sources
// drawn there rather than nothing.
test('a cell file under an actor whose every root is given up for good is not held: its sources fill the hole', () => {
  const { follower, away, refused, reach, drawn, rootOf } = followed()
  const root = rootOf(0)
  away.add(root)
  refused.add(root)
  reach()
  follower.placeInCell(0, 0, 0, 0, true)
  follower.show(0, 0, CELL_TOLD.wished)
  follower.sync()
  assert.equal(follower.fileShown(0, 0), true, "nothing of its cell's actor drawn: the file shows")
  // Taken back and resident: the actor whole again, the file waits under it.
  away.clear()
  refused.clear()
  reach()
  follower.sync()
  assert.deepEqual(drawn([0]), [[false, true]], 'the actor whole: held again')
})

// One with a part of its roots given up, or rows, draws the rest — a hole where they lie, as it
// shows from afar —: a file under it stays held, its sources never drawn with that actor.
test('a cell file under an actor with a part of its roots given up for good stays held: the actor draws the rest', () => {
  // Cell 0's actor wears a second root, its level 0 page; its first root given up for good.
  const { follower, away, refused, reach, drawn, rootOf } = followed((world) => {
    const [first] = world.rootsOf[0]
    world.rootsOf[0].push(world.hlod.findIndex((cell, rank) => cell === 0 && rank !== first))
  })
  const root = rootOf(0)
  away.add(root)
  refused.add(root)
  reach()
  follower.placeInCell(0, 0, 0, 0, true)
  follower.show(0, 0, CELL_TOLD.wished)
  follower.sync()
  assert.deepEqual(drawn([0]), [[false, true]], 'the rest of its actor drawn: held under it')
})

test('a cell file under an actor whose roots are all given up for good but whose rows are placed stays held', () => {
  // Cell 0's actor places rows beside its one root, given up for good.
  const { follower, away, refused, reach, drawn, rootOf } = followed((world) => {
    world.rowsOf[0] = 1
  })
  const root = rootOf(0)
  away.add(root)
  refused.add(root)
  reach()
  follower.placeInCell(0, 0, 0, 0, true)
  follower.show(0, 0, CELL_TOLD.wished | CELL_TOLD.rows)
  follower.sync()
  assert.deepEqual(drawn([0]), [[false, true]], 'its rows drawn: the file held under it')
})

test('a cell file under an actor whose hold failed for good shows once loaded: that actor never draws', () => {
  // Cell 0, a top, its actor's hold failed and its root page never resident.
  const { follower, away, reach, rootOf } = followed()
  away.add(rootOf(0))
  reach()
  follower.placeInCell(0, 0, 0, 0, true)
  follower.show(0, 0, CELL_TOLD.wished | CELL_TOLD.failed)
  follower.sync()
  assert.equal(follower.visible(0, 0), false, 'the cell waits for its other file')
  assert.equal(follower.fileShown(0, 0), true, 'its file loaded draws its sources')
})
