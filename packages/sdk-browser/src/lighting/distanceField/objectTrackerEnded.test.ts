// A run-time field that lands places the placements of its own tree, never reading every root and
// placement again (`placeEnded`, #1606): the table it leaves is the one a whole read of the roots
// leaves — the same placements, in the same order, with the same records and the same regions
// named, or handed over with the copies of the meshes that took a mip —, on generated worlds of several trees of many placements each, their fields landing in
// any order, a few at a time, roots moving, hiding and parking between the landings. Where roots
// move in the very image a field lands, the placements are the same, each with the same numbers:
// a whole read finds a moved placement by the world it last took, so it takes it out and adds it
// again at the end, where a poll — every other image's — moves it in place. Its work follows the
// placements of the tree that landed, not the world's. `objectTrackerEndedWhole.test.ts` holds the
// landings that read the roots as a whole instead.
// Mutants, each red: in `objectTracker.ts`, `s/if (!awaited.read) return false/if (!awaited.read || true) return false/`
// (every landing reads the roots as a whole: the count of roots read); `s/endedRanks.subarray(0, endedCount).sort()/void 0/` (the order).
import test from 'node:test'
import assert from 'node:assert/strict'
import { pair, placementsOf, stir, world } from './objectTrackerEnded.fixture.ts'

for (const seed of [1, 2, 3, 4]) {
  test(`fields landing in any order leave the table a whole read leaves (world ${seed})`, () => {
    const w = world(seed, 24, 30)
    const { told, sync, same } = pair(w)
    sync(false)
    same('opened')
    const order = w.kinds.map((tree, k) => ({ tree, k, at: w.random() }))
    order.sort((a, b) => a.at - b.at)
    for (let next = 0; next < order.length;) {
      // One to three builds end between two images; some images move roots too, some only land.
      const many = 1 + Math.floor(w.random() * 3)
      for (const { tree, k } of order.slice(next, next + many)) told.land(tree, w.fields[k])
      next += many
      sync(false)
      same(`after ${next} landed`)
      if (w.random() < 0.5) {
        stir(w)
        sync(true)
        same(`moved after ${next} landed`)
      }
    }
    assert.ok(w.roots.length > 700, 'a world of many placements')
  })
}

test('fields landing as roots move in the same image leave the placements a whole read leaves', () => {
  for (const seed of [5, 6]) {
    const w = world(seed, 24, 30)
    const { told, placed, whole, sync } = pair(w)
    sync(false)
    w.kinds.forEach((tree, k) => {
      told.land(tree, w.fields[k])
      stir(w)
      sync(true)
      assert.deepEqual(placementsOf(placed, w.roots), placementsOf(whole, w.roots), `${k} landed`)
    })
  }
})

test('a field that lands reads the placements of its tree alone, not the world', () => {
  const w = world(7, 50, 40)
  const { told, placed, sync } = pair(w)
  sync(false)
  const tree = w.kinds[3]
  const ofTree = w.roots.filter((root) => root.rayTracing === tree && !root.retired).length
  assert.ok(ofTree > 10 && w.roots.length > 2000, `${ofTree} of ${w.roots.length} roots`)
  let moved = 0
  const counted = (rank: number) => (moved++, rank % 5 === 0)
  const before = told.asked
  told.land(tree, w.fields[3])
  placed.sync(w.roots, counted, 0, 1e5, 0)
  assert.equal(told.asked - before, ofTree, 'its roots asked their field, no other root')
  assert.ok(moved <= ofTree, `${moved} placements taken, its own at most`)
  assert.ok(
    placed.objects.some((entry) => entry.field.mesh === -4),
    'its placements added',
  )
})
