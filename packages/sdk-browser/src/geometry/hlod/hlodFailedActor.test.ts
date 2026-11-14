// An actor of the promoted tile (`hlodPromotedCell.fixture.ts`) whose hold fails for good, its
// bundle unreadable: whatever the view and wherever it moves, every point of the tile is drawn by
// one actor or one cell's content exactly — the area of the actor that never comes drawn by what is
// coarser or finer than it, resident —, and no image waits for it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ABOVE,
  ALL_BUILT,
  CELLS,
  HINTERLAND,
  LEGS,
  drawers,
  followed,
  miscovered,
  settled,
} from './hlodPromotedCell.fixture.ts'

/** The tile's HLOD 0 cell, whose actor carries the tile's ground under its HLOD 1 cell. */
const TILE = 0

// Behaviour: the hold of the tile's own actor failing for good — its bundle unreadable —, the tile
// placed from no view, the cell it lies in never turns visible over it, the tile not shown along
// with it: the coarser actor that already stood for the tile draws
// on, a swap never made rather than a hole, every point of the tile drawn by one actor carrying its
// ground and one its trees at every frame of every move, the pages on time or late; and nothing
// waits for that cell to show (`shown`): no first image is held back by it. It used to turn visible
// as if the failed actor stood for nothing, the tile's area drawn by no actor: the sky through it.
test('a promoted tile whose own actor cannot be read stays drawn by the coarser actor around it', async () => {
  for (const lag of [0, 4]) {
    const { frame, covers, follower } = followed({ lag, fails: [TILE] })
    const what = `pages ${lag} frames late`
    for (let k = 0; k < settled(lag); k++) await frame(ABOVE)
    assert.deepEqual(miscovered(covers()), [], `${what}: above the city`)
    assert.equal(follower.shown, true, `${what}: no cell waits for the failed actor`)
    follower.firstImageShown()
    for (const [name, eye] of LEGS)
      for (let k = 0; k < settled(lag); k++) {
        await frame(eye(k))
        assert.deepEqual(miscovered(covers()), [], `${what}: ${name}, frame ${k}`)
      }
    assert.deepEqual(drawers(covers()), ['HLOD 2 actor'], what)
  }
})

/** The HLOD 4 cell, the chain's top: its actor always loaded. */
const TOP = CELLS.length - 1
/** A view 25 km from the city, past the top's 12 km: no cell wished. */
const FAR = [20000, 3000, 20000]

// Behaviour: the hold of the top's actor — always loaded, drawn wherever its cell is not shown —
// failing for good, the view leaving past every cell's range keeps the top shown: its children's
// actors draw on, every point of the tile drawn by one actor carrying its ground and one its trees
// at every frame, the pages on time or late, in the end by HLOD 3's actor alone. It used to hide
// as if the failed actor stood for nothing, the top's actor, never resident, drawn over the whole
// world: the sky through it.
test('a top whose own actor cannot be read stays shown as the view leaves it', async () => {
  for (const lag of [0, 4]) {
    const { frame, covers, follower } = followed({ lag, fails: [TOP], built: ALL_BUILT })
    const what = `pages ${lag} frames late`
    for (let k = 0; k < settled(lag); k++) await frame(ABOVE)
    assert.deepEqual(miscovered(covers()), [], `${what}: above the city`)
    follower.firstImageShown()
    for (let k = 0; k < settled(lag); k++) {
      await frame(FAR)
      assert.deepEqual(miscovered(covers()), [], `${what}: far away, frame ${k}`)
    }
    assert.deepEqual(drawers(covers()), ['HLOD 3 actor'], what)
  }
})

/** The trees' HLOD 0 cells, and the HLOD 1 cell their actors lie in. */
const TREES_A = 1
const TREES_B = 2
const TREES_HLOD_1 = 4
/** A view among the trees, the plan placing the tile's and both trees' HLOD 0 cells around it; and
 *  one 2.5 km north of the tile, its HLOD 2 cell within range, its HLOD 1 cells not. */
const NEAR = [1300, 100, -384]
const NORTH = [1536, 1000, 2500]

/** The failures followed, each from the view it settles at first to the one it comes to: a tree
 *  cell's actor, from above the city to among the trees, its cell's content and its neighbours'
 *  placed; and the trees' HLOD 1 actor, from the north — the cell it lies in loaded, its failure
 *  read, before its own children's actors are held — to above the city, those actors then landing
 *  after every other load the cell it lies in waits on. Each with what draws the tile once settled:
 *  the cell of the failed actor shown along with the cell it lies in, drawing its own area — its
 *  content, or its children's actors. */
const FAILURES = [
  {
    name: "a tree cell's actor",
    fails: [TREES_A],
    from: ABOVE,
    eye: NEAR,
    leaves: [TILE, TREES_A, TREES_B],
    drawn: ['tile shown', 'trees a shown', 'trees b shown'],
  },
  {
    name: "the trees' HLOD 1 actor",
    fails: [TREES_HLOD_1],
    from: NORTH,
    eye: ABOVE,
    leaves: [],
    drawn: ['tile actor', 'trees a actor', 'trees b actor'],
  },
] as const

/** The tile followed with `failure`'s actor unreadable, the pages `lag` frames late, `loadingCells`
 *  loading at once — all when left out —: settled at `failure`'s first view, then at the one it
 *  comes to as long as every switch takes, every point drawn once at every frame of it. */
async function shownAlong(failure: (typeof FAILURES)[number], lag: number, loadingCells?: number) {
  const run = followed({ lag, loadingCells, fails: failure.fails })
  const what = `${failure.name}, pages ${lag} frames late, ${loadingCells ?? 'all'} loading at once`
  for (let k = 0; k < settled(lag); k++) await run.frame(failure.from)
  assert.deepEqual(miscovered(run.covers()), [], `${what}: settled at its first view`)
  run.follower.firstImageShown()
  for (let k = 0; k < settled(lag); k++) {
    await run.frame(failure.eye, failure.leaves)
    assert.deepEqual(miscovered(run.covers()), [], `${what}: frame ${k}`)
  }
  return { ...run, what }
}

/** Each failure, the pages on time or late, the cells all loading at once or one at a time. */
const RUNS = FAILURES.flatMap((failure) =>
  [0, 4].flatMap((lag) => [undefined, 1].map((loadingCells) => ({ failure, lag, loadingCells }))),
)

// Behaviour: a child's actor unreadable, the cell it lies in turns visible once that child is
// wished and loaded, the child shown along in the same image, drawing its own area — its content,
// or its own children's actors —, its siblings drawing theirs, nothing waiting on it; every point
// drawn once at every frame. Its parent used to wait for the actor that never comes: the region
// drawn by the parent's coarse actor at any distance, none of its children ever shown.
test("a cell whose child's actor cannot be read shows along with that child, which draws its own area", async () => {
  for (const { failure, lag, loadingCells } of RUNS) {
    const { covers, follower, what } = await shownAlong(failure, lag, loadingCells)
    assert.equal(follower.shown, true, `${what}: nothing waits`)
    assert.deepEqual(drawers(covers()), failure.drawn, what)
  }
})

// Behaviour: the view leaving for the hinterland, the cell of the failed actor, shown along, hides
// with the cell it lies in, in the image that cell's actor takes over: every point drawn once at
// every frame, the tile drawn in the end by its HLOD 2 cell's actor alone, the failed hold let go.
// It used to stay shown for good, its parent and the chain above held visible with it — their
// actors and its content drawn and resident for the session —, its failed hold never let go.
test('a cell whose actor cannot be read hides with the cell it lies in, its hold let go', async () => {
  for (const { failure, lag, loadingCells } of RUNS) {
    const { frame, covers, cells, what } = await shownAlong(failure, lag, loadingCells)
    for (let k = 0; k < settled(lag); k++) {
      await frame(HINTERLAND)
      assert.deepEqual(miscovered(covers()), [], `${what}: from the hinterland view, frame ${k}`)
    }
    assert.deepEqual(drawers(covers()), ['HLOD 2 actor'], what)
    for (const cell of failure.fails) assert.equal(cells.actors.has(cell), false, `${what}: let go`)
  }
})
