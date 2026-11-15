// The wake's geometry (`wake.ts`), with no GPU: a box is seen where a pinhole camera at the pose sees
// it — straight ahead at the image's middle, as wide as its distance and the field make it, to the
// right and up where it stands right of and above the aim, rows counted from the bottom as the
// capture lays them —; a pixel's age is the images since its last cover; an image is drawn at the
// stepped scale from the motion's middle to its stop; the regions at rest part the wake from the
// mover's edges and the room, the wake counting the pixels a reading holds of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  coverAges,
  coverOf,
  grown,
  MOVER,
  NEVER,
  restRegions,
  RIM,
  ROOM,
  shareAt,
  WAKE,
  wakeOf,
  type Screen,
} from './wake.ts'
import type { ChartPose } from '../../../bench/kit/charts/chart.ts'

const SCREEN: Screen = { width: 320, height: 180, fov: 40 }
const POSE: ChartPose = { mover: [0, 0, 0], eye: [0, 0, 5], target: [0, 0, 0] }
const at = (x: number, y: number) => y * SCREEN.width + x

test('a box straight ahead covers the middle, as wide as the pinhole makes it', () => {
  const mask = coverOf(SCREEN, POSE, [{ centre: [0, 0, 0], half: [0.5, 0.5, 0.01] }])
  // Half a metre at 5 m under a 40° field on 180 rows: 0.5 / (5 tan 20°) × 90 = 24.7 rows.
  const reach = (0.5 / (5 * Math.tan(Math.PI / 9))) * 90
  assert.equal(mask[at(160, 90)], 1, 'the middle')
  assert.equal(mask[at(160 + Math.floor(reach) - 1, 90)], 1, 'inside its right edge')
  assert.equal(mask[at(160 + Math.ceil(reach) + 1, 90)], 0, 'past its right edge')
  assert.equal(mask[at(160, 90 - Math.ceil(reach) - 1)], 0, 'past its lower edge')
})

// Mutant: the camera's right taken as up × forward (the image mirrored), red on the right side.
test('a box right of and above the aim lands right of and above the middle, rows from the bottom', () => {
  const mask = coverOf(SCREEN, POSE, [{ centre: [1, 0.6, 0], half: [0.1, 0.1, 0.1] }])
  const covered = [...mask.keys()].filter((p) => mask[p])
  assert.ok(covered.length > 0, 'seen')
  for (const p of covered) {
    assert.ok(p % SCREEN.width > 160, `column ${p % SCREEN.width} right of the middle`)
    assert.ok(Math.floor(p / SCREEN.width) > 90, `row ${Math.floor(p / SCREEN.width)} above it`)
  }
})

test('a box behind the eye covers nothing', () => {
  const mask = coverOf(SCREEN, POSE, [{ centre: [0, 0, 6], half: [0.5, 0.5, 0.5] }])
  assert.equal(
    mask.reduce((sum, v) => sum + v, 0),
    0,
  )
})

// Mutant: `cover` keeping the first image a pixel was covered at, red on the second pixel.
test('a pixel’s age is the images since it was last covered, however far back', () => {
  const ages = coverAges(4)
  const masks = [Uint8Array.of(1, 1, 0, 0), Uint8Array.of(0, 1, 0, 0), Uint8Array.of(0, 0, 0, 1)]
  masks.forEach((mask, j) => ages.cover(mask, j))
  assert.deepEqual(
    [0, 1, 2, 3].map((p) => ages.age(p, 2)),
    [2, 1, NEVER, 0],
  )
  assert.deepEqual(
    [0, 1, 2, 3].map((p) => ages.age(p, 40)),
    [40, 39, NEVER, 38],
  )
  assert.deepEqual([...ages.swept], [1, 1, 0, 1])
})

// Mutant: the stop's image drawn at the stepped share (`j <= frames`), red on it.
test('an image is drawn at the stepped share from the motion’s middle to its stop, whole elsewhere', () => {
  assert.deepEqual(
    [0, 4, 5, 9, 10].map((j) => shareAt(j, 10, 0.9)),
    [1, 1, 0.9, 0.9, 1],
  )
  assert.deepEqual(
    [0, 5, 10].map((j) => shareAt(j, 10, null)),
    [1, 1, 1],
    'a fixed scale',
  )
})

test('at rest, the wake is what was swept and left, off the mover’s edges and the room’s', () => {
  const screen = { width: 12, height: 1, fov: 40 }
  const sweep = Uint8Array.of(0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0)
  const rest = Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0)
  assert.deepEqual([...grown(screen, rest, 1)], [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0])
  const regions = [ROOM, ROOM, RIM, RIM, WAKE, WAKE, WAKE, MOVER, MOVER, MOVER, MOVER, MOVER]
  assert.deepEqual([...restRegions(screen, sweep, rest, 2)], regions)
  const exact = [ROOM, ROOM, ROOM, ROOM, WAKE, WAKE, WAKE, WAKE, WAKE, MOVER, ROOM, ROOM]
  assert.deepEqual([...restRegions(screen, sweep, rest, 0)], exact, 'no reach, no edges')
})

// Mutant: the wake counted with the mover's edges (`regions[p] !== WAKE` made
// `regions[p] === ROOM`), red on both.
test('the wake counts its pixels, and of them those a reading holds, every one where none is named', () => {
  const regions = Uint8Array.of(ROOM, WAKE, WAKE, MOVER, RIM, WAKE)
  assert.deepEqual(wakeOf(regions, Uint8Array.of(1, 0, 1, 1, 1, 0)), { pixels: 3, read: 1 })
  assert.deepEqual(wakeOf(regions, new Uint8Array(6)), { pixels: 3, read: 0 }, 'none read')
  assert.deepEqual(wakeOf(regions), { pixels: 3, read: 3 }, 'every one')
})
