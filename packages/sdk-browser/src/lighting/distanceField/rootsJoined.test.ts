// Roots that come to a list, or leave it, change their own placements alone: what the tracker then
// holds is what a whole read of the roots would, whatever came, left, moved or was drawn again
// between, and nothing of the others is read, written or named.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { rootsRevision, rootWritten, writtenRank } from '../../geometry/selection/rootsRevision.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { createObjectTracker, type RuntimeField } from './objectTracker.ts'
import { elementsOf, field, rootAt, type Root } from './objectTracker.fixture.ts'
import { countingAtlas } from './objectTrackerEnded.fixture.ts'

const fieldOf = (mesh: number) => ({ ...field, mesh }) as MeshField
const FIELDS = new Map([
  [0, [fieldOf(0)]],
  [1, [fieldOf(1), { ...fieldOf(1), tile: 1 } as MeshField]],
])
const still = () => false

/** A tracker of `roots` over the real log of writes, and how many placements each sync asked of. */
function tracking(roots: Root[], runtime?: RuntimeField) {
  const tracker = createObjectTracker(FIELDS, countingAtlas(), runtime)
  let asked = 0
  const sync = () => {
    asked = 0
    tracker.sync(roots, () => (asked++, false), 0, 1e9, rootsRevision(), writtenRank)
    return asked
  }
  sync()
  tracker.takeUpload()
  tracker.takeModified()
  return { tracker, sync }
}
/** What a tracker holds, whatever its order and whichever of the roots that stand in one place it reads. */
const heldBy = ({ objects }: ReturnType<typeof createObjectTracker>) =>
  objects
    .map((o) => [o.field.mesh, o.field.tile ?? 0, o.world[12], o.visible, o.parked].join())
    .sort()
/** The placements a whole read of `roots` finds: those of a tracker made over them. */
function wholeOf(roots: Root[]) {
  const whole = createObjectTracker(FIELDS, countingAtlas())
  whole.sync(roots, still, 0, 1e9)
  return heldBy(whole)
}
const retire = (root: Root, rank: number, left = false) => {
  Object.assign(root, { parked: true, retired: true, left })
  rootWritten(rank)
}

test('a root added, then let go, among ten thousand asks of its own placements alone', () => {
  const roots = Array.from({ length: 10_000 }, (_, k) => rootAt(k * 10))
  const { tracker, sync } = tracking(roots)
  roots.push({ ...rootAt(-50), mesh: 1 })
  assert.equal(sync(), 2, 'its two tiles')
  assert.deepEqual(tracker.takeUpload(), [10_000, 10_001])
  assert.equal(tracker.takeModified()[0].length, 12, 'their boxes')
  retire(roots[10_000], 10_000, true)
  assert.equal(sync(), 0)
  assert.equal(tracker.objects.length, 10_000)
  assert.equal(tracker.takeModified()[0].length, 12)
  assert.deepEqual(tracker.takeUpload(), [])
  // The next write finds its placement with no index made again.
  elementsOf(roots[7])[12] = 3
  Object.assign(roots[7], { worldAt: 1 })
  rootWritten(7)
  assert.equal(sync(), 1)
  assert.deepEqual(tracker.takeUpload(), [7])
})

test('the generation a class move brings takes the placement, its mesh never let go', () => {
  const roots = [rootAt(0), rootAt(10)]
  const { tracker, sync } = tracking(roots)
  const [held] = tracker.objects
  roots.push(rootAt(0))
  retire(roots[0], 0)
  sync()
  assert.equal(tracker.objects.length, 2)
  assert.equal(tracker.objects[0], held, 'the same placement')
  assert.equal(held.root, roots[2])
  assert.equal(held.rank, 2)
  // The move back: the first generation, which placed nothing meanwhile, takes it again.
  Object.assign(roots[0], { parked: false, retired: false })
  rootWritten(0)
  retire(roots[2], 2)
  sync()
  assert.equal(held.root, roots[0])
  assert.equal(tracker.objects.length, 2)
})

test('a second primitive of a mesh keeps the placement its first leaves', () => {
  const roots = [rootAt(0), rootAt(0), rootAt(20)]
  const { tracker, sync } = tracking(roots)
  assert.equal(tracker.objects.length, 2, 'one for both')
  retire(roots[0], 0)
  sync()
  assert.deepEqual(heldBy(tracker), wholeOf(roots))
  roots.push(rootAt(0))
  retire(roots[1], 1)
  sync()
  assert.deepEqual(heldBy(tracker), wholeOf(roots))
})

test('a root left out by its size is placed once a write gives it one', () => {
  const roots = [rootAt(0), rootAt(10)]
  const { tracker, sync } = tracking(roots)
  const saved = [...elementsOf(roots[1])]
  elementsOf(roots[1]).fill(0, 0, 11)
  Object.assign(roots[1], { worldAt: 1 })
  rootWritten(1)
  sync()
  assert.equal(tracker.objects.length, 1)
  elementsOf(roots[1]).set(saved)
  Object.assign(roots[1], { worldAt: 2 })
  rootWritten(1)
  sync()
  assert.deepEqual(heldBy(tracker), wholeOf(roots))
})

for (const seed of [1, 2, 3, 4, 5, 6])
  test(`any order of joins, leaves, moves and returns leaves what a whole read finds (${seed})`, () => {
    const random = lcgRandom(seed),
      pick = (count: number) => Math.floor(random() * count)
    const made = () => ({ ...rootAt(pick(12) * 10), mesh: pick(3) })
    const roots: Root[] = Array.from({ length: 30 }, made)
    const { tracker, sync } = tracking(roots)
    for (let step = 0; step < 300; step++) {
      for (let act = 1 + pick(3); act > 0; act--) {
        const rank = pick(roots.length),
          root = roots[rank]
        if (random() < 0.4) roots.push(made())
        else if (root.left) continue
        else if (root.retired) {
          Object.assign(root, { retired: false, parked: false })
          rootWritten(rank)
        } else retire(root, rank, random() < 0.5)
      }
      sync()
      assert.deepEqual(heldBy(tracker), wholeOf(roots), `step ${step}`)
      for (const { root, rank, world } of tracker.objects) {
        assert.ok(root === roots[rank] && !root.retired, 'by a root drawn')
        assert.equal(world[12], root.world.elements[12])
      }
    }
  })
