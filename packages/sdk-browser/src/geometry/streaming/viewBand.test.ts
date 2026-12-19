import test from 'node:test'
import assert from 'node:assert/strict'
import {
  bandOf,
  holdsFirstImage,
  loadRank,
  priorityValue,
  standInReach,
  veilHolds,
  veilReach,
  viewStep,
} from './viewBand.ts'

const eye = [0, 2, 0],
  ahead = [0, 0, -1]
/** A 2 m box centred at (x, y, z). */
const box = (x: number, y: number, z: number) => [x - 1, y - 1, z - 1, x + 1, y + 1, z + 1]

test('a box ahead, beside and behind within the reach takes bands 1, 2 and 3', () => {
  assert.equal(bandOf(viewStep(eye, ahead, box(0, 2, -20), 0, 100)), 1)
  assert.equal(bandOf(viewStep(eye, ahead, box(20, 2, 0), 0, 100)), 2)
  assert.equal(bandOf(viewStep(eye, ahead, box(0, 2, 20), 0, 100)), 3)
})

test('past the reach, the directions keep their order inside band 4', () => {
  const front = viewStep(eye, ahead, box(0, 2, -200), 0, 100),
    side = viewStep(eye, ahead, box(200, 2, 0), 0, 100),
    back = viewStep(eye, ahead, box(0, 2, 200), 0, 100)
  assert.deepEqual([front, side, back].map(bandOf), [4, 4, 4])
  assert.ok(front < side && side < back)
  assert.ok(viewStep(eye, ahead, box(0, 2, 20), 0, 100) < front)
})

test('the ground under the camera is ahead whatever the view looks at', () => {
  const ground = [-50, -1, -50, 50, 0, 50]
  assert.equal(viewStep(eye, [0, 0, 1], ground, 0, 10), 0)
  assert.equal(viewStep(eye, [0, 1, 0], ground, 0, 10), 0)
})

test('the ground under the camera stays in band 1 however high the eye flies', () => {
  const ground = [-50, -1, -50, 50, 0, 50],
    high = [0, 500, 0]
  assert.equal(viewStep(high, ahead, ground, 0, 10), 0)
  assert.equal(viewStep(high, [0, 0, 0], ground, 0, 10), 0)
})

test('a box the cone only grazes is ahead: its bounding sphere meets the cone', () => {
  // Centre 70° off the axis, its sphere wide enough to reach inside the 60° cone.
  const off = (70 * Math.PI) / 180
  const c = [Math.sin(off) * 10, 2, -Math.cos(off) * 10]
  assert.equal(viewStep(eye, ahead, [c[0] - 2, 0, c[2] - 2, c[0] + 2, 4, c[2] + 2], 0, 100), 0)
})

test('a view with no axis has every box within reach ahead', () => {
  assert.equal(viewStep(eye, [0, 0, 0], box(0, 2, 20), 0, 100), 0)
})

test('the load rank: critical first, deferred last, the step before the priority otherwise', () => {
  const critical = loadRank(5, priorityValue('critical')),
    deferred = loadRank(0, priorityValue('deferred'))
  assert.ok(critical < loadRank(0, priorityValue('high')))
  assert.ok(loadRank(0, priorityValue('low')) < loadRank(1, priorityValue('high')))
  assert.ok(loadRank(1, 64) < loadRank(1, 128))
  assert.ok(loadRank(5, 254) < deferred)
  assert.ok(holdsFirstImage(critical) && holdsFirstImage(loadRank(0, 200)))
  assert.ok(!holdsFirstImage(deferred) && !holdsFirstImage(loadRank(1, 0 + 1)))
  assert.equal(priorityValue(300), 255)
})

test('the veil: ahead within its reach always, ahead past it only bare, beside and behind never', () => {
  const reach = veilReach(400)
  assert.equal(reach, 200)
  const near = viewStep(eye, ahead, box(0, 2, -100), 0, reach),
    far = viewStep(eye, ahead, box(0, 2, -300), 0, reach),
    side = viewStep(eye, ahead, box(100, 2, 0), 0, reach),
    back = viewStep(eye, ahead, box(0, 2, 300), 0, reach)
  assert.ok(veilHolds(near, true) && veilHolds(near, false))
  assert.ok(veilHolds(far, false) && !veilHolds(far, true))
  for (const step of [side, back]) assert.ok(!veilHolds(step, false))
  // A stand-in 1 cm off, seen at 1000 pixels per radian, strays under a pixel past 10 m.
  assert.equal(standInReach(0.01, 1000), 10)
})
