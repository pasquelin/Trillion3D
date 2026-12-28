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
    assert.equal(tracker.landing(), placed > 0)
    tracker.sync(roots, () => false, 0, 1e9, 0)
    const part = tracker.objects.length - placed
    assert.ok(part > 0 && part < 1.1 * 8192, `${part} copies placed in an image`)
  }
  assert.equal(tracker.objects.length, roots.length)
  assert.ok(!tracker.landing())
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

test('copies that land where the last of the mesh before them left, its mip still waiting, are looked at', () => {
  const table = createObjectTable(atlas)
  const add = (landed: boolean) =>
    square(100, 40, 0.5).forEach((root, rank) =>
      addObject(table, rank, root, field, new Float64Array(6), false, landed),
    )
  add(false)
  noteRefined(table, new Set([0]))
  while (table.objects.length) removeObject(table, table.objects.length - 1)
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
