// A sync at the revision of the last walks nothing, a change it did not hear of waits for the next
// one, and what a frame takes of the tracker: the records to write, the regions named, one source.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshDistanceField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { OBJECT_FLAGS as F } from './layout.ts'
import { createObjectTracker, type TrackedRoot } from './objectTracker.ts'
import { atlas, field, IDENTITY, tracked, type Root } from './objectTracker.fixture.ts'

/** Roots at `count` places, the tracker that placed them, how many times it asked whether one moves. */
function placedMany(count: number) {
  const roots: Root[] = Array.from({ length: count }, (_, k) => {
    const elements = new Float64Array(IDENTITY)
    elements[12] = k * 10
    return { mesh: 0, world: { elements }, worldAt: 0 }
  })
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  const asked = { now: 0, moving: false }
  const moving = () => (asked.now++, asked.moving)
  const sync = (revision?: number, list: readonly TrackedRoot[] = roots, epoch = 0) =>
    tracker.sync(list, moving, epoch, 1e9, revision)
  sync(0)
  tracker.takeUpload()
  tracker.takeModified()
  asked.now = 0
  return { roots, tracker, asked, sync }
}

test('at the revision of the last sync no placement is polled, and a change it did not hear stays unread', () => {
  const { roots, tracker, asked, sync } = placedMany(3)
  sync(0)
  assert.equal(asked.now, 0)
  roots[1].worldAt = 1
  sync(0)
  assert.equal(asked.now, 0, 'a write that does not move it is not a write of the engine’s')
  assert.deepEqual(tracker.takeUpload(), [])
  sync(1)
  assert.equal(asked.now, 3, 'moved, every placement is polled')
  assert.deepEqual(tracker.takeUpload(), [1])
  asked.now = 0
  sync(1)
  assert.equal(asked.now, 0, 'and none again')
})

test('with no revision every sync polls', () => {
  const { roots, tracker, asked, sync } = placedMany(3)
  sync()
  sync()
  assert.equal(asked.now, 6)
  roots[2].worldAt = 1
  sync()
  assert.deepEqual(tracker.takeUpload(), [2])
})

test('another list, a list grown or another epoch read the roots at the same revision', () => {
  const { roots, tracker, sync } = placedMany(2)
  const other = roots.slice(0, 1)
  sync(0, other)
  assert.equal(tracker.objects.length, 1, 'another list')
  sync(0, roots)
  assert.equal(tracker.objects.length, 2)
  const elements = new Float64Array(IDENTITY)
  elements[12] = 500
  roots.push({ mesh: 0, world: { elements } })
  sync(0)
  assert.equal(tracker.objects.length, 3, 'grown in place')
  roots.pop()
  sync(0, roots, 1)
  assert.equal(tracker.objects.length, 2, 'taken back, under another epoch')
})

test('a root replaced at its rank is read again once the revision moves', () => {
  const { roots, tracker, sync } = placedMany(2)
  const elements = new Float64Array(IDENTITY)
  elements[12] = 500
  roots[0] = { mesh: 0, world: { elements } }
  sync(1)
  assert.equal(tracker.objects.length, 2)
  assert.deepEqual(
    tracker.objects.map((entry) => entry.root === roots[entry.rank]),
    [true, true],
  )
  assert.ok(tracker.objects.some((entry) => entry.world[12] === 500))
})

test('a sync that throws half way is not taken for one that ended: the next polls at the same revision', () => {
  const { roots, tracker } = placedMany(3)
  let failing = true
  const moving = () => {
    if (failing) throw new Error('refused')
    return false
  }
  roots[0].worldAt = 1
  roots[2].worldAt = 1
  assert.throws(() => tracker.sync(roots, moving, 0, 1e9, 1))
  failing = false
  tracker.sync(roots, moving, 0, 1e9, 1)
  assert.deepEqual(tracker.takeUpload(), [0, 2])
})

test('a whole read that throws is not taken for one that ended: the next polls, the revision the same', () => {
  const { roots, tracker } = placedMany(3)
  let failing = false
  let asked = 0
  const moving = () => {
    asked++
    if (failing) throw new Error('refused')
    return false
  }
  tracker.sync(roots, moving, 0, 1e9, 0)
  failing = true
  assert.throws(() => tracker.sync(roots, moving, 1, 1e9, 0))
  failing = false
  asked = 0
  tracker.sync(roots, moving, 1, 1e9, 0)
  assert.equal(asked, 3)
  asked = 0
  tracker.sync(roots, moving, 1, 1e9, 0)
  assert.equal(asked, 0, 'that one ended')
})

test('the records to write come ascending and once each, however they came', () => {
  const { roots, tracker, sync } = placedMany(5)
  for (const rank of [0, 2, 4]) roots[rank].worldAt = 1
  sync(1)
  tracker.requeue([3, 1, 2], 0)
  assert.deepEqual(tracker.takeUpload(), [0, 1, 2, 3, 4])
  assert.deepEqual(tracker.takeUpload(), [], 'taken')
  tracker.requeue([1, 3], 0)
  assert.deepEqual(tracker.takeUpload(), [1, 3], 'rising')
  tracker.requeue([3, 1], 0)
  assert.deepEqual(tracker.takeUpload(), [1, 3], 'falling')
  tracker.requeue([2], 0)
  assert.deepEqual(tracker.takeUpload(), [2], 'one')
  tracker.requeue([4, 1, 3], 0)
  assert.deepEqual(tracker.takeUpload(), [1, 3, 4], 'neither')
  tracker.requeue([0, 1, 2, 3], 2)
  assert.deepEqual(tracker.takeUpload(), [2, 3], 'those not written, from the first of them')
  tracker.requeue([0, 1], 2)
  assert.deepEqual(tracker.takeUpload(), [], 'all were written')
})

test('a record listed past the end is not taken, and is taken once a placement stands there again', () => {
  const { roots, tracker, sync } = placedMany(3)
  roots[2].worldAt = 1
  sync(1)
  const last = (roots[2].world.elements as Float64Array).slice()
  ;(roots[2].world.elements as Float64Array).fill(0, 0, 3)
  roots[2].worldAt = 2
  sync(2)
  assert.equal(tracker.objects.length, 2, 'refused')
  assert.deepEqual(tracker.takeUpload(), [], 'its record, listed, is past the end')
  roots[1].worldAt = 3
  sync(3)
  tracker.requeue([2], 0)
  assert.deepEqual(tracker.takeUpload(), [1], 'one past the end, listed by hand, is left out')
  ;(roots[2].world.elements as Float64Array).set(last)
  sync(3, roots, 1)
  assert.equal(tracker.objects.length, 3)
  assert.deepEqual(
    tracker.takeUpload(),
    [0, 1, 2],
    'a whole read writes all, and it stands there again',
  )
})

test('what a still frame takes is empty and what a move names is the caller’s, the table starting anew', () => {
  const { roots, tracker, sync } = placedMany(2)
  assert.deepEqual(tracker.takeUpload(), [])
  assert.deepEqual(tracker.takeModified(), [[], []])
  assert.equal(tracker.takeUpload(), tracker.takeUpload(), 'it makes no list')
  assert.equal(tracker.takeModified(), tracker.takeModified(), 'nor any region')
  roots[1].worldAt = 1
  ;(roots[1].world.elements as Float64Array)[12] += 1
  sync(1)
  const [taken] = tracker.takeModified()
  const held = [...taken]
  assert.equal(held.length, 6)
  roots[1].worldAt = 2
  ;(roots[1].world.elements as Float64Array)[12] += 1
  sync(2)
  assert.deepEqual(taken, held, 'taken: no later move writes it')
  const [next] = tracker.takeModified()
  assert.notEqual(next, taken)
  assert.equal(next.length, 6)
  assert.deepEqual(tracker.takeModified(), [[], []], 'nothing left')
})

test('a source is read before the next is asked: the tracker keeps one', () => {
  const tiles = [
    { ...field, tile: 0 },
    { ...field, tile: 1 },
  ] as unknown as MeshDistanceField[]
  const elements = new Float64Array(IDENTITY)
  const drawDistance = { min: 1, max: 2 }
  const tracker = createObjectTracker(new Map([[0, tiles]]), atlas)
  tracker.sync([{ mesh: 0, world: { elements }, drawDistance, standsFor: 7 }], () => true, 0, 1e9)
  const first = tracker.sourceOf(0)
  assert.deepEqual(
    { ...first },
    {
      world: elements,
      field: tiles[0],
      asset: 0,
      instance: 7,
      flags: F.oftenMoving | F.visible | F.castShadow,
      drawDistance,
      // Written over for each record, every field each time: the view distance's scale, whether an
      // instance's distances cull it, and the cull point of a copy that fades alone — none here,
      // none left by the record before (`objectRecordsCopies.test.ts` reads a copy's).
      drawScale: 1,
      instanceDrawDistances: true,
      cullCentre: undefined,
    },
  )
  assert.equal(tracker.sourceOf(1).field, tiles[1])
})

test('the source lets go of what it read once the frame’s records are written', () => {
  const { tracker } = tracked()
  const source = tracker.sourceOf(0)
  assert.ok(source.field)
  assert.ok(source.world.length)
  tracker.requeue([], 0)
  assert.equal(source.field, undefined)
  assert.equal(source.world.length, 0)
})
