// Load at best in the world's cells: a root whose bytes never come — given up for good, read beside
// the residency (`PageResidency.refused`) — is no root a cell waits for (`worldPlacements.ts`,
// `rootStands`): its actor and its placement count as loaded, the cell switches, and the cut draws
// the rest; taken back, it is waited for again. On the world the gate's proofs cut (`worldScene`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { followedScene, worldScene } from './worldScene.fixture.ts'
import { createWorldPlacements } from './worldPlacements.ts'
import { createWorldFiles } from './worldFiles.ts'
import { FILE_HOLD } from './worldFileState.ts'

test('a root given up for good is no root its cell waits for: its actor and its placement count as loaded; taken back, waited for again', () => {
  const s = worldScene()
  const world = s.packed.world!
  world.links.fill(0xffffffff)
  const files = createWorldFiles(
    world.files,
    1,
    world.cells,
    () => true,
    () => FILE_HOLD.shows,
  )
  const placed = createWorldPlacements(s.packed, world, files, { mark() {}, markWithParent() {} })
  const h = world.roots.findIndex((count) => count > 0)
  assert.ok(h >= 0, 'an actor with a root')
  const root = s.packed.cutLinks[world.actorAt[h]].pageBase + s.world.actors[h].structure.roots[0]
  // The actor's first root and placement 0's one page: not resident, given up or not.
  const lost = [root, 0]
  const rows = (refused: boolean) => ({
    length: s.packed.pageCount,
    flag: (page: number) => +!lost.includes(page),
    refused: (page: number) => +(refused && lost.includes(page)),
  })
  placed.place(0, 0)
  placed.residency(rows(false))
  const waiting = [placed.missing[h], placed.unready[0]]
  assert.equal(waiting[1], 1, 'its placement waits for its root')
  placed.residency(rows(true))
  assert.deepEqual(
    [placed.missing[h], placed.unready[0]],
    [waiting[0] - 1, 0],
    'given up: loaded with the rest',
  )
  placed.residency(rows(false))
  assert.deepEqual([placed.missing[h], placed.unready[0]], waiting, 'taken back: waited for')
})

test('an HLOD 0 cell whose placement root was given up for good turns visible: it loads what it can', () => {
  // Placement 0's one page never comes; every other page is resident.
  const { follower } = followedScene(
    (page) => +(page !== 0),
    (page) => +(page === 0),
  )
  assert.equal(follower.visible(0, 0), true, 'its given-up root holds the cell back no longer')
})

test('a page named once for the placements of its primitive counts in each', () => {
  const s = worldScene()
  const world = s.packed.world!
  world.links.fill(0xffffffff)
  const files = createWorldFiles(
    world.files,
    1,
    world.cells,
    () => true,
    () => FILE_HOLD.shows,
  )
  const cells = createWorldPlacements(s.packed, world, files, { mark() {}, markWithParent() {} })
  cells.place(0, 0)
  cells.place(1, 1)
  const rows = (flag: number) => ({
    length: s.packed.pageCount,
    flag: () => flag,
    // Pages 0 and 1, one a placement, stand for two copies of one page.
    placed: (page: number, visit: (page: number) => void) =>
      (page === 0 ? [0, 1] : [page]).forEach(visit),
  })
  cells.residency(rows(0))
  assert.deepEqual([cells.unready[0], cells.unready[1]], [1, 1])
  cells.residency(rows(1), { pages: Int32Array.of(0), count: 1 })
  assert.deepEqual([cells.unready[0], cells.unready[1]], [0, 0], 'both loaded by one name')
})
