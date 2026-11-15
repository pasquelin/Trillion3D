// The regions a placement names to the caches as it moves, stops, parks or leaves: the boxes the
// cards and the fields must draw again, each placement its own (`objectTracker.ts`).

import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshDistanceField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { AtlasState } from './atlasState.ts'
import { measure } from './objectTable.ts'
import { CACHE_FULL, CACHE_STATIC, createObjectTracker } from './objectTracker.ts'
import { atlas, field, IDENTITY, type Root } from './objectTracker.fixture.ts'

/** A root at `x` metres, its box 2 metres wide, and the tracker that placed it, nothing left to take. */
function placed(x = 0) {
  const elements = new Float64Array(IDENTITY)
  elements[12] = x
  const root = { mesh: 0, world: { elements }, worldAt: 0 } as Root & { worldAt: number }
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  const moving = { now: false }
  const roots = [root]
  const sync = () => tracker.sync(roots, () => moving.now, 0, 1e9)
  sync()
  tracker.takeUpload()
  tracker.takeModified()
  /** The root taken to `to` metres. */
  const moveTo = (to: number) => {
    elements[12] = to
    root.worldAt++
    sync()
  }
  return { root, tracker, moving, sync, moveTo, elements }
}

/** The six numbers of the box about `x` metres, or holding `from` and `to`, in centimetres. */
const boxAt = (from: number, to = from) => [(from - 1) * 100, -100, -100, (to + 1) * 100, 100, 100]

test('a placement that moves a little names the box that holds both its places, and keeps the new one', () => {
  const seen = placed()
  seen.moveTo(1)
  assert.deepEqual(seen.tracker.takeUpload(), [0])
  assert.deepEqual(seen.tracker.takeModified(), [boxAt(0, 1), []])
  assert.deepEqual([...seen.tracker.objects[0].box], boxAt(1))
  seen.moveTo(1.5)
  assert.deepEqual(
    seen.tracker.takeModified()[CACHE_STATIC],
    boxAt(1, 1.5),
    'from where it was left',
  )
})

test('a placement that moves far names both its places, the old one first', () => {
  const seen = placed()
  seen.moveTo(100)
  assert.deepEqual(seen.tracker.takeModified(), [[...boxAt(0), ...boxAt(100)], []])
})

test('a placement that begins or stops moving names its regions in both kinds of cache', () => {
  const seen = placed()
  seen.moving.now = true
  seen.sync()
  assert.deepEqual(seen.tracker.takeModified(), [boxAt(0), boxAt(0)], 'in place')
  seen.moving.now = false
  seen.moveTo(100)
  const both = [...boxAt(0), ...boxAt(100)]
  assert.deepEqual(seen.tracker.takeModified(), [both, both], 'and far')
  seen.moving.now = true
  seen.moveTo(100.5)
  assert.deepEqual(seen.tracker.takeModified(), [boxAt(100, 100.5), boxAt(100, 100.5)], 'and near')
  seen.moveTo(101)
  assert.deepEqual(seen.tracker.takeModified(), [[], boxAt(100.5, 101)], 'moving: the full cache')
})

test('a root written again as it was names nothing, and its record is written again', () => {
  const seen = placed()
  seen.moveTo(0)
  assert.deepEqual(seen.tracker.takeUpload(), [0])
  assert.deepEqual(seen.tracker.takeModified(), [[], []])
})

test('a placement parked where it stands names its box', () => {
  const seen = placed(2)
  seen.root.parked = true
  seen.sync()
  assert.deepEqual(seen.tracker.takeModified(), [boxAt(2), []])
})

test('a placement the scene refuses names the box it last took, and is gone', () => {
  const seen = placed()
  seen.moveTo(3)
  seen.tracker.takeUpload()
  seen.tracker.takeModified()
  seen.elements.fill(0, 0, 3)
  seen.moveTo(5)
  assert.equal(seen.tracker.objects.length, 0)
  assert.deepEqual(seen.tracker.takeUpload(), [])
  assert.deepEqual(seen.tracker.takeModified(), [boxAt(3), []])
})

test('the regions taken stay as they are while the placement moves on', () => {
  const seen = placed()
  seen.moveTo(1)
  const taken = seen.tracker.takeModified()[CACHE_STATIC]
  seen.moveTo(2)
  assert.deepEqual(taken, boxAt(0, 1))
})

test('placements moved in one frame each keep their own box', () => {
  const at = (x: number) => {
    const elements = new Float64Array(IDENTITY)
    elements[12] = x
    return { mesh: 0, world: { elements }, worldAt: 0 } as Root & { worldAt: number }
  }
  const roots = [at(0), at(10), at(20)]
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  tracker.sync(roots, () => false, 0, 1e9)
  for (const root of roots) {
    ;(root.world.elements as Float64Array)[12] += 1
    root.worldAt++
  }
  tracker.sync(roots, () => false, 0, 1e9)
  assert.deepEqual(
    tracker.objects.map((entry) => [...entry.box]),
    [boxAt(1), boxAt(11), boxAt(21)],
  )
  // The table's measure and a kept box are not one array.
  const box = measure(roots[0], field, 1e9)!
  assert.notEqual(box, tracker.objects[0].box)
  assert.notEqual(box, measure(roots[0], field, 1e9))
  assert.deepEqual(tracker.takeModified()[CACHE_FULL], [])
})

test('a placement whose rank changes names its box, where the object grid named it by the old one', () => {
  const at = (x: number) => ({
    mesh: 0,
    world: { elements: Float64Array.from(IDENTITY, (v, k) => (k === 12 ? x : v)) },
  })
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  const kept = at(0)
  tracker.sync([kept], () => false, 0, 1e9)
  tracker.takeUpload()
  tracker.takeModified()
  // A root before it: the placement that stood still is the second now, its records written again.
  tracker.sync([at(50), kept], () => false, 0, 1e9)
  assert.equal(tracker.objects.find((entry) => entry.root === kept)?.instance, 1)
  assert.deepEqual(tracker.takeModified(), [[...boxAt(0), ...boxAt(50)], []])
  // Read again as it stands, it names nothing.
  tracker.sync([at(50), kept], () => false, 0, 1e9)
  assert.deepEqual(tracker.takeModified(), [[], []])
})

test('a mesh that took a mip names the regions of its shown placements, and none of another mesh', () => {
  const other = { ...field, mesh: 1 } as MeshDistanceField
  const assets = new Map([
    [field, 0],
    [other, 1],
  ])
  const tracker = createObjectTracker(
    new Map([
      [0, [field]],
      [1, [other]],
    ]),
    {
      reference: (f: MeshDistanceField) => assets.get(f)!,
      release: () => undefined,
    } as unknown as AtlasState,
  )
  // Mesh 0 placed at 1 m, 100 m and, hidden, at 300 m; mesh 1 at 500 m.
  const at = (mesh: number, x: number, hidden = false) => ({
    mesh,
    hidden,
    world: { elements: Float64Array.from(IDENTITY, (v, k) => (k === 12 ? x : v)) },
  })
  tracker.sync([at(0, 1), at(0, 100), at(0, 300, true), at(1, 500)], () => false, 0, 1e9)
  tracker.takeModified()
  tracker.noteRefined(new Set([0]))
  const boxes = tracker.takeModified()[CACHE_STATIC]
  // Each box's lower x, the field's -1 m to 1 m at the placement, in centimetres.
  assert.deepEqual(
    Array.from({ length: boxes.length / 6 }, (_, k) => boxes[6 * k] / 100 + 1),
    [1, 100],
  )
})
