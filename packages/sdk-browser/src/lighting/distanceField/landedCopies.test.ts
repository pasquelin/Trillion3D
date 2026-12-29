// The first field of a mesh made at run time lands: its first copies name their region at once, the
// others are looked at as those of a mesh that took a mip (`refinedCopies.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RayTracingTree } from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { rig } from './frameRig.fixture.ts'
import { holdRefined, type HeldBox } from './heldBox.ts'
import {
  addObject,
  createObjectTable,
  noteRefined,
  removeObject,
  takeRefined,
} from './objectTable.ts'
import { createObjectTracker } from './objectTracker.ts'
import { atlas, elementsOf, field, type Root } from './objectTracker.fixture.ts'
import { copyAt, square } from './refinedCopies.fixture.ts'
import { rootsRevision, rootWritten, writtenRank } from '../../geometry/selection/rootsRevision.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'

test('the first field of a mesh lands as a mip: its copies are composited a few cells an image, and the field grows to them', () => {
  const tree = {} as RayTracingTree
  const roots = square(142 ** 2, 40, 0.5).map((root) => ({
    ...root,
    runtime: true,
    rayTracing: tree,
  }))
  const landed = { version: 0 }
  const tracker = createObjectTracker(
    new Map(),
    atlas,
    () => (landed.version ? field : undefined),
    {
      get version() {
        return landed.version
      },
      endedSince: () => [tree],
      readTo: () => undefined,
    },
  )
  tracker.sync(roots, () => false, 0, 1e9, 0)
  assert.equal(tracker.objects.length, 0)
  landed.version++
  // A part of them an image, each once.
  for (let placed = 0; placed < roots.length; placed = tracker.objects.length) {
    tracker.sync(roots, () => false, 0, 1e9, 0)
    const part = tracker.objects.length - placed
    assert.ok(part > 0 && part < 1.1 * 8192, `${part} copies placed in an image`)
    assert.equal(tracker.landing(), tracker.objects.length < roots.length)
  }
  assert.equal(tracker.objects.length, roots.length)
  assert.deepEqual(
    tracker.takeModified().map((boxes) => boxes.length / 6),
    [16, 0],
    'a few regions are named at once, whatever the copies',
  )
  const held: HeldBox = { box: undefined, grew: false }
  let handed = 0
  while (tracker.refined()) holdRefined(held, tracker.refined())!(() => void handed++)
  assert.equal(handed, roots.length)
  assert.deepEqual([...held.box!], [-2050, -50, -2050, 2050, 50, 2050])
})

test('a landing taken up while its copies change leaves the placements a whole read leaves; a barrier waits for none', () => {
  const tree = {} as RayTracingTree
  const standing = () =>
    square(20_000, 400, 0.5).map((root) => ({ ...root, runtime: true, rayTracing: tree }))
  /** What `change` between the second image and the third leaves, as each placement's rank and place. */
  const left = (change: (roots: Root[]) => void, all = false) => {
    const roots: Root[] = standing()
    // Two roots at one world are one placement, whatever part they land in.
    for (const rank of [5, 700, 19_000]) roots.push({ ...roots[rank] })
    const landed = { version: 0 }
    const read = () => (landed.version ? field : undefined)
    const tracker = createObjectTracker(new Map(), atlas, read, {
      get version() {
        return landed.version
      },
      endedSince: (since) => (since === landed.version ? [] : since >= 0 ? [tree] : undefined),
      readTo: () => undefined,
    })
    const image = (whole = false) =>
      tracker.sync(roots, () => false, 0, 1e9, rootsRevision(), writtenRank, 0, whole)
    image()
    landed.version++
    image(all)
    const first = tracker.objects.length
    change(roots)
    for (let k = 0; k < 9 && (k === 0 || tracker.landing()); k++) image()
    const placed = (of: typeof tracker) =>
      of.objects.map(({ rank, world }) => [rank, world[12], world[14]].join()).sort()
    const whole = createObjectTracker(new Map(), atlas, read)
    whole.sync(roots, () => false, 0, 1e9, 0)
    assert.deepEqual(placed(tracker), placed(whole))
    return first
  }
  const none = () => {}
  assert.ok(left(none) < 9000)
  assert.equal(left(none, true), 20_000, 'a barrier: them all')
  // Whichever part each is in: every hundredth moves, is let go, is replaced by another generation.
  left((roots) => {
    for (let rank = 0; rank < 18_000; rank += 100) {
      ;(roots[rank].world.elements as Float64Array)[12] += 0.25
      worldMoved(roots[rank], rank)
    }
  })
  left((roots) => {
    for (let rank = 50; rank < 18_000; rank += 100) {
      Object.assign(roots[rank], { retired: true })
      rootWritten(rank)
    }
  })
  left(
    (roots) => void roots.push({ ...roots[3], world: { elements: elementsOf(copyAt(900, 0, 1)) } }),
  )
})

/** A tracker over `roots` cut at run time, each awaiting the field of its own tree, and what lands some of them. */
function awaiting(roots: Root[]) {
  const built = new Set<RayTracingTree>()
  const ended: RayTracingTree[] = []
  const tracker = createObjectTracker(
    new Map(),
    atlas,
    ({ rayTracing }) => (built.has(rayTracing!) ? field : undefined),
    {
      get version() {
        return ended.length
      },
      endedSince: (since) => (since >= 0 ? ended.slice(since) : undefined),
      readTo: () => undefined,
    },
  )
  return {
    tracker,
    image: () => tracker.sync(roots, () => false, 0, 1e9, rootsRevision(), writtenRank),
    land(tree: RayTracingTree) {
      built.add(tree)
      ended.push(tree)
    },
  }
}

const runtimeRoots = (count: number, side: number, treeOf: (rank: number) => RayTracingTree) =>
  square(count, side, 0.5).map((root, rank): Root => ({
    ...root,
    runtime: true,
    rayTracing: treeOf(rank),
  }))

// Mutant: one landing taken an image, however few copies it has.
test('fields of few copies that land one an image behind a large landing do not queue behind one another', () => {
  const COPIES = 20_000,
    SMALL = 12
  const large = {} as RayTracingTree
  const small = Array.from({ length: SMALL }, () => ({}) as RayTracingTree)
  const roots = runtimeRoots(COPIES + SMALL, 400, (rank) =>
    rank < COPIES ? large : small[rank - COPIES],
  )
  const { tracker, image, land } = awaiting(roots)
  image()
  land(large)
  image()
  for (const tree of small) {
    land(tree)
    image()
  }
  assert.equal(tracker.objects.length, roots.length)
  assert.ok(!tracker.landing())
})

// Mutants: the copies a whole read places in place of a landing named at once; every placement it adds taken for one of them.
test('a root that comes and one that moves while copies wait name their regions at once, the copies that waited do not', () => {
  const tree = {} as RayTracingTree
  const roots = runtimeRoots(20_000, 400, () => tree)
  const { tracker, image, land } = awaiting(roots)
  image()
  land(tree)
  image()
  tracker.takeModified()
  const moved = tracker.objects[0].root
  elementsOf(moved)[13] += 300
  Object.assign(moved, { worldAt: 1 })
  rootWritten(roots.indexOf(moved))
  roots.push({ ...roots[3], world: { elements: elementsOf(copyAt(900, 0, 1)) } })
  image()
  const { length } = tracker.objects
  assert.equal(tracker.objects.filter(({ root }) => root === roots.at(-1)).length, 1, 'it came')
  assert.ok(length < 17_000, `the copies still land a part an image: ${length} placed`)
  assert.deepEqual(
    tracker.takeModified().map((boxes) => boxes.length / 6),
    [3, 0],
    'where the one that moved stood and stands, and the one that came',
  )
  assert.ok(tracker.refined(), 'they are looked at a few an image')
  image()
  assert.equal(tracker.objects.length, roots.length, 'each is placed once')
})

test('a root that comes where a copy that waits stands is the same placement', () => {
  const tree = {} as RayTracingTree
  const roots = runtimeRoots(20_000, 400, () => tree)
  const { tracker, image, land } = awaiting(roots)
  image()
  land(tree)
  image()
  const placed = new Set(tracker.objects.map(({ root }) => root))
  const waits = roots.findIndex((root) => !placed.has(root))
  roots.push({ ...roots[waits], world: { elements: elementsOf(roots[waits]) } })
  for (let n = 0; n < 3; n++) image()
  assert.equal(tracker.objects.length, roots.length - 1)
})

test('copies turned about one place land a part an image too', () => {
  const tree = {} as RayTracingTree
  const roots = runtimeRoots(20_000, 400, () => tree)
  roots.forEach((root, rank) => {
    const [c, s] = [Math.cos(rank), Math.sin(rank)]
    elementsOf(root).set([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1])
  })
  const { tracker, image, land } = awaiting(roots)
  image()
  land(tree)
  image()
  assert.ok(tracker.objects.length < 9000, `${tracker.objects.length} placed in an image`)
})

test('copies that land where the last of the mesh before them left, its mip still waiting, are looked at', () => {
  const table = createObjectTable(atlas)
  const add = (landed: boolean) =>
    square(100, 40, 0.5).forEach((root, rank) =>
      addObject(table, rank, root, field, new Float64Array(6), false, landed),
    )
  add(false)
  noteRefined(table, new Set([0]))
  while (table.objects.length) removeObject(table, table.objects.length - 1, [])
  add(true)
  let handed = 0
  takeRefined(table, () => void handed++)
  assert.equal(handed, 100)
})

test('the last copies that waited composited, every view is told: what it gathered is of the field before', async () => {
  const { rt, told, image } = rig(1)
  await image()
  const scene = { refining: true, left: 2, update: () => (scene.refining = --scene.left > 0) }
  Object.assign(rt.distanceFields!, { scene })
  told.length = 0
  await image()
  assert.deepEqual(told, [], 'some wait still')
  await image()
  await image()
  assert.deepEqual(told, [CAUSE.distanceFieldBuilt], 'once')
})
