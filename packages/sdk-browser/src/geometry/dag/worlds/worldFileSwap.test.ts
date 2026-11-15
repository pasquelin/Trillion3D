// A cell file shown as its main cell draws its placements' source meshes; the actor of its HLOD 0
// cell — HLOD 1, merged from every file of the cell — stands for the whole cell until that cell
// shows. Flown into fast, a file near the eye was loaded while another file of its cell was not
// placed yet, or a placement of it not resident: the file showed and the actor drew over its
// sources — simplified window panes through the facades, painted yellow in the HLOD view. On the
// world the gate's proofs cut (`worldScene`), read through the gate's host twin
// (`placementDraws`): no placement drawn by itself and by an actor standing over its cell at once,
// the swap one sync; under no actor, a file loaded shows at once (`worldFiles.ts`,
// `worldFollow.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { worldScene } from './worldScene.fixture.ts'
import { placementDraws, type PackedWorld } from './worldLinks.ts'
import { CELL_TOLD, createLinkFollower } from './worldFollow.ts'

/** The world of `worldScene`, its chain as `shape` leaves it — every HLOD 0 cell a top whose actor,
 *  always loaded, is built, as made —, followed: no placement linked yet, every page resident but
 *  those `away` holds. */
function followed(shape: (world: PackedWorld) => void = () => {}) {
  const s = worldScene()
  const world = s.packed.world!
  world.links.fill(0xffffffff)
  shape(world)
  const follower = createLinkFollower({ packed: s.packed, cold: () => {} })!
  const away = new Set<number>()
  /** The pages as `away` leaves them, told to the cut. */
  const reach = () =>
    follower.residency({ length: s.packed.pageCount, flag: (page) => +!away.has(page) })
  reach()
  /** Per placement of `placements`, whether it draws itself, and whether the actor of `cell`
   *  draws. */
  const drawn = (placements: readonly number[], cell = 0) =>
    placements.map((w) => [placementDraws(world, w), follower.draws(0, cell)])
  return { follower, world, away, reach, drawn }
}

test("a cell file loaded under its HLOD 0 cell's actor waits for that cell: never both drawn, the swap one sync", () => {
  const { follower, away, reach, drawn } = followed()
  // Objects 0 and 1 lie in cell 0, in files 0 and 1, their main cell wished. File 0 placed, its
  // page resident; file 1 not placed yet: the cell wished, not placed whole.
  follower.placeInCell(0, 0, 0, 0, true)
  follower.show(0, 0, CELL_TOLD.wished)
  follower.sync()
  assert.deepEqual(drawn([0]), [[false, true]], 'a file of the cell not placed: its actor alone')
  // File 1 placed, its page on its way: the cell placed whole, a placement of it not resident.
  away.add(1)
  reach()
  follower.placeInCell(1, 0, 0, 1, true)
  follower.show(0, 0, CELL_TOLD.wished | CELL_TOLD.placed)
  follower.sync()
  assert.deepEqual(
    drawn([0, 1]),
    [
      [false, true],
      [false, true],
    ],
    'a placement of the cell not resident: its actor alone',
  )
  assert.equal(follower.fileShown(0, 0), false, 'the file loaded waits for its cell')
  // The placements of the file held ask their pages meanwhile (`heldWarm.ts`); file 1's are not
  // resident: not loaded, it is not held.
  const held = () => {
    const placements: number[] = []
    follower.heldPlacements((w) => placements.push(w))
    return placements
  }
  assert.deepEqual(held(), [0], 'the placements of the file held')
  // Its page resident: the cell shows, its actor hidden and both files shown, in one sync.
  away.clear()
  reach()
  follower.sync()
  assert.deepEqual(
    drawn([0, 1]),
    [
      [true, false],
      [true, false],
    ],
    'the cell shown: its placements alone',
  )
  assert.deepEqual(
    [follower.visible(0, 0), follower.fileShown(0, 0), follower.fileShown(0, 1)],
    [true, true, true],
  )
  assert.equal(follower.shown, true, 'everything wished shows its own content')
  assert.deepEqual(held(), [], 'none held any more')
})

// The hold is one rule both ways (`worldHeld.ts`): a file shown before an actor came over its
// cell — that actor's roots landing after the file's, the HLOD actors on again — is hidden again in
// the sync the actor comes, never drawn with it.
test("a cell file shown before its cell's actor landed is hidden again as it lands, and shows with its cell", () => {
  const { follower, world, away, reach, drawn } = followed()
  // Cell 0's actor's root on its way; file 0 placed and resident, file 1 of the cell not yet.
  away.add(follower.pageBase(0) + world.rootsOf[0][0])
  reach()
  follower.placeInCell(0, 0, 0, 0, true)
  follower.show(0, 0, CELL_TOLD.wished)
  follower.sync()
  assert.equal(follower.fileShown(0, 0), true, 'no actor there over its cell: it shows')
  away.clear()
  reach()
  follower.sync()
  assert.deepEqual(drawn([0]), [[false, true]], 'the actor landed: the file hidden again, under it')
  follower.show(0, 0, CELL_TOLD.wished | CELL_TOLD.placed)
  follower.sync()
  assert.deepEqual(drawn([0]), [[true, false]], 'its cell shown: the file with it')
})

test('a cell file shown while the HLOD actors were off is hidden again under its actor once on', () => {
  const { follower, drawn } = followed()
  follower.placeInCell(0, 0, 0, 0, true)
  follower.show(0, 0, CELL_TOLD.wished)
  follower.sync()
  assert.deepEqual(drawn([0]), [[false, true]], 'held under the actor of its cell')
  // The actors off, the partition wishes no HLOD cell: the file shows alone.
  follower.hlodEnabled(false)
  follower.show(0, 0, 0)
  follower.sync()
  assert.deepEqual(drawn([0]), [[true, false]], 'the actors off: its sources')
  follower.hlodEnabled(true)
  follower.show(0, 0, CELL_TOLD.wished)
  follower.sync()
  assert.deepEqual(drawn([0]), [[false, true]], 'on again: under the actor, never both')
})

// What the held files' warm-up reads (`heldPlacements`) is what is held as it stands: a slot the
// last sync held, given back and taken by another file since, lists none of that file's placements.
test('the placements of a held file are read as the slot stands: a slot taken by another file lists none', () => {
  const { follower } = followed()
  const held = () => {
    const placements: number[] = []
    follower.heldPlacements((w) => placements.push(w))
    return placements
  }
  follower.placeInCell(0, 0, 0, 0, true)
  follower.show(0, 0, CELL_TOLD.wished)
  follower.sync()
  assert.deepEqual(held(), [0], 'file 0 held')
  // Placement 0 leaves, its file's slot given back; placement 1, of file 1 not wished, takes it.
  follower.placeInCell(0, -1)
  follower.placeInCell(1, 0, 0, 1, false)
  assert.equal(follower.fileSlot(0, 1), 0, 'the slot taken again')
  assert.deepEqual(held(), [], 'file 1 is not held')
})

test('a cell file waits under the actor of a cell above its own, and shows once no actor stands over its cell', () => {
  // Cell 0 lies in cell 1, a top whose actor, always loaded, is built; cell 0's own actor is not
  // built: it stands for nothing.
  const { follower, drawn } = followed((world) => {
    world.parent[0] = 1
    world.actor[0] = 0
  })
  follower.placeInCell(0, 0, 0, 0, true)
  follower.show(0, 0, CELL_TOLD.wished)
  follower.show(0, 1, CELL_TOLD.wished)
  follower.sync()
  assert.deepEqual(
    drawn([0], 1),
    [[false, true]],
    "cell 1 not shown: its actor alone over cell 0's",
  )
  // Cell 1 shown: no actor stands over cell 0, which still waits for its other file.
  follower.show(0, 1, CELL_TOLD.wished | CELL_TOLD.placed)
  follower.sync()
  assert.deepEqual([follower.visible(0, 1), follower.visible(0, 0)], [true, false])
  assert.deepEqual(drawn([0], 1), [[true, false]], 'its file loaded draws its sources at once')
})

// What holds a file back is what the cells' words draw (`actorDrawn`, `worldReady.ts`), an actor
// there to be seen: no file is held where nothing draws over its cell.
test('a cell file under a cell only loaded, whose own actor stands for nothing, shows once loaded', () => {
  // Cell 0 lies in cell 1, a top whose actor is not built; cell 1 is visible and only loaded
  // (`dormant`): the actor of cell 0 is not drawn in it, and nothing stands over its area.
  const { follower } = followed((world) => {
    world.parent[0] = 1
    world.actor[1] = 0
  })
  follower.placeInCell(0, 0, 0, 0, true)
  follower.show(0, 1, CELL_TOLD.wished | CELL_TOLD.placed | CELL_TOLD.dormant)
  follower.show(0, 0, CELL_TOLD.wished)
  follower.sync()
  assert.deepEqual([follower.visible(0, 1), follower.visible(0, 0)], [true, false])
  assert.equal(follower.draws(0, 0), false, "cell 0's actor is not drawn in a cell only loaded")
  assert.equal(follower.fileShown(0, 0), true, 'its file loaded draws its sources')
})

// A load blocking on slow streaming waits for the files near the eye, one held under an actor too,
// and the cells swap as they load meanwhile, with no warm-up: the first image after the block draws
// the sources it waited for, never the actor over them nor both (`worldHeld.ts`,
// `../../partition/slowStreaming.ts`).
test('a load blocking on slow streaming waits for a held file, its cell swapping in within the block', () => {
  const { follower, drawn } = followed()
  follower.placeInCell(0, 0, 0, 0, true)
  follower.show(0, 0, CELL_TOLD.wished)
  // The load waits for file 0, near the eye.
  follower.blockingLoad(0, new Set([0]))
  follower.sync()
  assert.deepEqual(drawn([0]), [[false, true]], "held under its cell's actor while the load blocks")
  assert.equal(follower.fileShown(0, 0), false, 'not shown: the load still waits for it')
  // The cell placed whole while the load blocks: it swaps in, its file with it, in the block.
  follower.show(0, 0, CELL_TOLD.wished | CELL_TOLD.placed)
  follower.sync()
  assert.deepEqual(drawn([0]), [[true, false]], 'shown within the block')
  assert.equal(follower.fileShown(0, 0), true, 'the load waits for it no more')
  follower.blockingLoad(0, new Set())
  follower.sync()
  assert.deepEqual(drawn([0]), [[true, false]], 'the first image after the block: its sources')
})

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
  failed.away.add(failed.follower.pageBase(0) + failed.world.rootsOf[2][0])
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

test('a cell file under an actor whose hold failed for good shows once loaded: that actor never draws', () => {
  // Cell 0, a top, its actor's hold failed and its root page never resident.
  const { follower, world, away, reach } = followed()
  away.add(follower.pageBase(0) + world.rootsOf[0][0])
  reach()
  follower.placeInCell(0, 0, 0, 0, true)
  follower.show(0, 0, CELL_TOLD.wished | CELL_TOLD.failed)
  follower.sync()
  assert.equal(follower.visible(0, 0), false, 'the cell waits for its other file')
  assert.equal(follower.fileShown(0, 0), true, 'its file loaded draws its sources')
})
