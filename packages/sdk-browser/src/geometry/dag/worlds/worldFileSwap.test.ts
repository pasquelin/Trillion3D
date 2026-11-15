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
  return { follower, away, reach, drawn }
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
