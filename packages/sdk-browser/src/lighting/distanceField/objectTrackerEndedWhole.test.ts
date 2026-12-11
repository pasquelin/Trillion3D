// A run-time field that lands where its placements alone cannot be placed reads the roots again as a
// whole (`placeEnded`, #1606), and the table it leaves is the one a whole read leaves: roots traded
// between ranks since the last whole read, the builds no longer held, roots retired, compacted away
// and added at the same count while their trees await. A whole read lets go of the trees whose
// builds ended up to the version it read. `objectTrackerEnded.test.ts` holds the landings placed
// alone.
// Mutants, each red: in `objectTracker.ts`, `s/if (roots\[held.ranks\[k\]\] !== held.roots\[k\]) return false/void 0/`
// (roots traded between ranks); `s/ranks !== read.ranks/false/` (a root added at the count a compaction left);
// `s/ended?.read(version)//` (the trees a whole read placed held on).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createObjectTracker } from './objectTracker.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { field } from './objectTracker.fixture.ts'
import { builds, countingAtlas, pair, placementsOf, world } from './objectTrackerEnded.fixture.ts'

test('roots traded between ranks since the whole read, or the builds no longer held, reads the roots as a whole', () => {
  for (const change of ['replaced', 'lost'] as const) {
    const w = world(11, 6, 10)
    const { told, sync, same } = pair(w)
    sync(false)
    // Two roots awaiting their fields trade ranks in the same list, as a compaction that left its
    // count may: the one of the tree that lands now stands where no root of it was read.
    const rank = w.roots.findIndex((root) => root.rayTracing === w.kinds[2] && !root.retired)
    const other = w.roots.findIndex((root) => root.rayTracing === w.kinds[4] && !root.retired)
    if (change === 'replaced') [w.roots[rank], w.roots[other]] = [w.roots[other], w.roots[rank]]
    told.land(w.kinds[1], w.fields[1])
    told.land(w.kinds[2], w.fields[2])
    if (change === 'lost') told.lose()
    sync(false)
    same(change)
  }
})

test('roots retired, compacted away and added at the same count while their trees await leave the placements a whole read leaves', () => {
  // A compaction keeps the list and, roots added after it, its count: only the layout's `ranksEpoch`
  // says its ranks name other roots. A root added so, of a tree read awaiting or already built, is
  // placed as a whole read places it — no poll finds it, no placement being its.
  for (const seed of [12, 13, 14, 15]) {
    const w = world(seed, 12, 20)
    const told = builds()
    const fields = new Map([[0, [field]]])
    const placed = createObjectTracker(fields, countingAtlas(), told.runtime, told.ended)
    const whole = createObjectTracker(fields, countingAtlas(), told.runtime)
    const moving = (rank: number) => rank % 5 === 0
    let ranksEpoch = 0,
      reads = 0,
      revision = 0
    const sync = (step: string) => {
      placed.sync(w.roots, moving, 0, 1e5, revision, undefined, ranksEpoch)
      whole.sync(w.roots, moving, ++reads, 1e5, revision)
      assert.deepEqual(placementsOf(placed, w.roots), placementsOf(whole, w.roots), step)
    }
    sync('opened')
    const order = w.kinds.map((tree, k) => ({ tree, k, at: w.random() }))
    order.sort((a, b) => a.at - b.at)
    for (let next = 0; next < order.length;) {
      // A few roots retired, most among the last ranks, where retiring and compacting shifts none.
      for (let k = 1 + Math.floor(w.random() * 3); k > 0; k--) {
        const rank =
          w.random() < 0.8
            ? w.roots.length - 1 - Math.floor(w.random() * 3)
            : Math.floor(w.random() * w.roots.length)
        w.roots[rank].retired = true
      }
      revision++
      sync(`retired after ${next} landed`)
      // Compacted in place, then as many roots added, of any tree, awaited or built.
      const count = w.roots.length
      let kept = 0
      for (const root of w.roots) if (!root.retired) w.roots[kept++] = root
      w.roots.length = kept
      while (w.roots.length < count) {
        const elements = Float64Array.from(IDENTITY_MATRIX4)
        elements[12] = Math.round(w.random() * 1000)
        elements[14] = Math.round(w.random() * 1000)
        const tree = w.kinds[Math.floor(w.random() * w.kinds.length)]
        w.roots.push({ runtime: true, rayTracing: tree, world: { elements }, worldAt: 0 })
      }
      ranksEpoch++
      revision++
      const many = 1 + Math.floor(w.random() * 2)
      for (const { tree, k } of order.slice(next, next + many)) told.land(tree, w.fields[k])
      next += many
      sync(`compacted and added as ${next} landed`)
    }
  }
})

test('a whole read lets go of the trees whose builds ended up to the version it read', () => {
  // The ended trees are held for the reader till it takes them; a whole read places their fields as
  // it finds them, so holding them on keeps meshes no reader will take — the roots read as a whole
  // till the next landing, or never again.
  const w = world(16, 6, 10)
  const told = builds()
  const placed = createObjectTracker(
    new Map([[0, [field]]]),
    countingAtlas(),
    told.runtime,
    told.ended,
  )
  placed.sync(w.roots, () => false, 0, 1e5, 0)
  told.land(w.kinds[0], w.fields[0])
  told.land(w.kinds[1], w.fields[1])
  // The scene changed shape at the image they landed: read as a whole.
  placed.sync(w.roots, () => false, 1, 1e5, 0)
  assert.equal(told.held, 0, 'the trees placed by the whole read let go')
  assert.ok(
    placed.objects.some((entry) => entry.field.mesh === -1),
    'their placements added by the whole read',
  )
  told.land(w.kinds[2], w.fields[2])
  placed.sync(w.roots, () => false, 1, 1e5, 0)
  assert.ok(
    placed.objects.some((entry) => entry.field.mesh === -3),
    'the next landing placed from the version the whole read held',
  )
  assert.equal(told.held, 0)
})
