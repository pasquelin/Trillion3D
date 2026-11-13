// Load at best in the world's cells: a root whose bytes never come — given up for good, read beside
// the residency (`PageResidency.refused`) — is no root a cell waits for (`worldPlacements.ts`,
// `rootStands`): its actor and its placement count as loaded, the cell switches, and the cut draws
// the rest; taken back, it is waited for again. On the world the gate's proofs cut (`worldScene`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { worldScene } from './worldScene.fixture.ts'
import { createWorldPlacements } from './worldPlacements.ts'
import { createWorldFiles } from './worldFiles.ts'
import { CELL_TOLD, createLinkFollower } from './worldFollow.ts'

test('a root given up for good is no root its cell waits for: its actor and its placement count as loaded; taken back, waited for again', () => {
  const s = worldScene()
  const world = s.packed.world!
  world.links.fill(0xffffffff)
  const files = createWorldFiles(world.files, 1, () => true)
  const placed = createWorldPlacements(s.packed, world, files, { mark() {}, markWithParent() {} })
  const h = world.rootsOf.findIndex((list) => list.length > 0)
  assert.ok(h >= 0, 'an actor with a root')
  // The actor's first root and placement 0's one page: not resident, given up or not.
  const lost = [s.base + world.rootsOf[h][0], 0]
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
  const s = worldScene()
  const world = s.packed.world!
  world.links.fill(0xffffffff)
  world.parent[2] = 0
  const follower = createLinkFollower({ packed: s.packed, cold: () => {} })!
  // Placement 0's one page never comes; every other page is resident.
  follower.residency({
    length: s.packed.pageCount,
    flag: (page) => +(page !== 0),
    refused: (page) => +(page === 0),
  })
  for (let u = 0; u < s.world.leaves; u++) follower.placeInCell(u, u, 0, u, true)
  follower.show(0, 0, CELL_TOLD.wished | CELL_TOLD.placed)
  follower.sync()
  assert.equal(follower.visible(0, 0), true, 'its given-up root holds the cell back no longer')
})
