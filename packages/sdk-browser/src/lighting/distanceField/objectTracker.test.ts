// The placements the distance fields track carry how their root casts: a shadow unless its mark says
// none, and that they are made of clusters, which a sun's shadow maps draw (the cascade leaves them out).

import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshDistanceField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import {
  MARK_BITS,
  NO_DISTANCE_FIELD_ROOT,
  SHADOWLESS_ROOT,
  WORLD_SPACE_ROOT,
} from '../../visibility/shader/castingMark.ts'
import type { AtlasState } from './atlasState.ts'
import { OBJECT_FLAGS as F } from './layout.ts'
import { cardRootVisible, measure, rootVisible } from './objectTable.ts'
import { CACHE_FULL, CACHE_STATIC, createObjectTracker } from './objectTracker.ts'
import { atlas, field, IDENTITY, tracked, type Root } from './objectTracker.fixture.ts'

const CASTS = F.castShadow | F.visible

test('a placement casts unless its mark says it casts none', () => {
  assert.equal(tracked().flags(), CASTS, 'a mark of nothing')
  for (const mark of [MARK_BITS.worldRoot, MARK_BITS.movable])
    assert.equal(tracked(mark).flags(), CASTS, `the other bits are the maps’: ${mark}`)
  assert.equal(tracked(SHADOWLESS_ROOT).flags(), F.visible, 'casts none')
  assert.equal(
    tracked(WORLD_SPACE_ROOT).flags(),
    F.visible,
    'casts into the first-person clipmaps alone',
  )
})

test('a root that leaves the distance fields’ scene is neither shown nor casting, and enters it again with its mark', () => {
  const seen = tracked(NO_DISTANCE_FIELD_ROOT)
  assert.equal(seen.flags() & (F.visible | F.castShadow), 0, 'left out of the scene')
  seen.tracker.takeUpload()
  seen.root.mark = 0
  seen.tracker.sync(seen.roots, () => false, 0, 1e9)
  assert.equal(seen.flags() & (F.visible | F.castShadow), F.visible | F.castShadow, 'back in it')
  assert.deepEqual(seen.tracker.takeUpload(), [0], 'its record is written again')
})

test('a root left out of the distance fields’ scene keeps its cards where the rays are traced in hardware', () => {
  const root = {
    mesh: 0,
    world: { elements: new Float64Array(IDENTITY) },
    mark: NO_DISTANCE_FIELD_ROOT,
  }
  assert.deepEqual(
    [rootVisible(root), cardRootVisible(root, false), cardRootVisible(root, true)],
    [false, false, true],
  )
  assert.equal(cardRootVisible({ ...root, hidden: true }, true), false, 'a hidden root has none')
})

test('a root whose mark changes has its placement polled again and written with its new flags', () => {
  const seen = tracked(MARK_BITS.movable)
  seen.tracker.takeUpload()
  seen.root.mark = SHADOWLESS_ROOT
  seen.tracker.sync(seen.roots, () => false, 0, 1e9)
  assert.equal(seen.flags(), F.visible)
  assert.deepEqual(seen.tracker.takeUpload(), [0], 'its record is written again')
})

test('a hidden root still casts, a parked one casts none, and a hidden root that is then parked is written again', () => {
  const seen = tracked()
  seen.root.hidden = true
  seen.tracker.sync(seen.roots, () => false, 0, 1e9)
  assert.equal(seen.flags(), F.castShadow, 'hidden: still casts')
  seen.tracker.takeUpload()
  seen.root.parked = true
  seen.tracker.sync(seen.roots, () => false, 0, 1e9)
  assert.equal(seen.flags(), 0, 'parked: casts none')
  assert.deepEqual(seen.tracker.takeUpload(), [0], 'its record is written again')
})

test('a root cut at run time is placed as the field built for it, once there is one', () => {
  const built = { ...field, mesh: -1 } as MeshDistanceField
  let given: MeshDistanceField | undefined
  const tracker = createObjectTracker(new Map(), atlas, () => given)
  const root: Root = { runtime: true, world: { elements: new Float64Array(IDENTITY) } }
  const roots = [root]
  tracker.sync(roots, () => false, 0, 1e9)
  assert.equal(tracker.objects.length, 0, 'none while its field is built')
  given = built
  tracker.sync(roots, () => false, 0, 1e9)
  assert.equal(tracker.objects.length, 0, 'the roots are read again when the epoch moves')
  tracker.sync(roots, () => false, 1, 1e9)
  assert.equal(tracker.objects.length, 1)
  assert.equal(tracker.sourceOf(0).field, built)
  given = undefined
  tracker.sync(roots, () => false, 2, 1e9)
  assert.equal(tracker.objects.length, 0, 'gone when its field is')
})

test('a compiled mesh keeps its compiled field whatever the run-time resolver says', () => {
  const tracker = createObjectTracker(
    new Map([[0, [field]]]),
    atlas,
    () => ({ ...field, mesh: -1 }) as MeshDistanceField,
  )
  tracker.sync([{ mesh: 0, world: { elements: new Float64Array(IDENTITY) } }], () => false, 0, 1e9)
  assert.equal(tracker.sourceOf(0).field, field)
})

/** A fake atlas that numbers the fields it is given and counts the placements it holds of each. */
function countingAtlas() {
  const ids = new Map<MeshDistanceField, number>()
  const held = new Map<number, number>()
  const atlas = {
    reference(placed: MeshDistanceField) {
      if (!ids.has(placed)) ids.set(placed, ids.size)
      const id = ids.get(placed)!
      held.set(id, (held.get(id) ?? 0) + 1)
      return id
    },
    release: (id: number) => held.set(id, held.get(id)! - 1),
  } as unknown as AtlasState
  return { atlas, ids, held }
}

test('a mesh of two tiles is placed as two objects, each with its own field, and both go with the root', () => {
  const tiles = [
    { ...field, tile: 0, max: [0, 1, 1] },
    { ...field, tile: 1, min: [0, -1, -1] },
  ] as unknown as MeshDistanceField[]
  const { atlas, ids, held } = countingAtlas()
  const tracker = createObjectTracker(new Map([[0, tiles]]), atlas)
  const roots: Root[] = [{ mesh: 0, world: { elements: new Float64Array(IDENTITY) } }]
  tracker.sync(roots, () => false, 0, 1e9)
  assert.equal(tracker.objects.length, 2)
  assert.equal(new Set(tracker.objects.map((entry) => entry.key)).size, 2, 'distinct keys')
  assert.deepEqual(
    tracker.objects.map((entry) => entry.field),
    tiles,
    'the file’s order',
  )
  assert.deepEqual(
    tracker.objects.map((entry) => entry.asset),
    tiles.map((tile) => ids.get(tile)),
    'each its own asset',
  )
  assert.equal(tracker.sourceOf(1).field, tiles[1])
  tracker.sync([], () => false, 1, 1e9)
  assert.equal(tracker.objects.length, 0, 'both gone with the root')
  assert.deepEqual([...held.values()], [0, 0], 'their assets let go')
})

test('a mesh of one record is placed as one object, whose key names tile 0', () => {
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  tracker.sync([{ mesh: 0, world: { elements: new Float64Array(IDENTITY) } }], () => false, 0, 1e9)
  assert.equal(tracker.objects.length, 1)
  assert.equal(tracker.objects[0].key, `0.0:${IDENTITY.join(',')}`)
})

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
