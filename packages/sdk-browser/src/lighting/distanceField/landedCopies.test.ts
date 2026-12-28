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
import { atlas, field } from './objectTracker.fixture.ts'
import { square } from './refinedCopies.fixture.ts'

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
  tracker.sync(roots, () => false, 0, 1e9, 0)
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
