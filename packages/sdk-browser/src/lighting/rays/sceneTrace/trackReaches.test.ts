// How far a bank's track moves each joint's vertices (`trackReaches.ts`), held over every second of the clip, between its keys too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { trackOfKeys, type BankKey } from './bankTrack.fixture.ts'
import { JOINT_REACH } from './sceneTraceReaches.ts'
import { trackReaches } from './trackReaches.ts'

/** A joint turned by `angle` about z at the origin. */
const turned = (angle: number): BankKey => [0, 0, 0, 0, 0, Math.sin(angle / 2), Math.cos(angle / 2)]
const STILL: BankKey = turned(0)

test('an arm brought down along the body reaches as far as it goes at every second, a joint that stays reaches nothing', () => {
  // The body, then the arm: a ball of 0.1 m, 0.8 m from its shoulder, out sideways at rest and 2.6 rad further by keys far apart.
  const angles = [0, -1.3, -2.6]
  const track = trackOfKeys(angles.map((angle) => [STILL, turned(angle)]))
  const balls = new Float32Array([0, 0, 0, 0.3, 0.8, 0, 0, 0.1])
  const { joints, most } = trackReaches(track, balls)
  const reachOf = (joint: number) => joints[joint * JOINT_REACH.floats + JOINT_REACH.reach]!
  assert.equal(reachOf(0), 0, 'the body stays')
  assert.equal(most, reachOf(1))
  let farthest = 0
  for (let k = 0; k <= 200; k++) {
    const angle = (-2.6 * k) / 200
    for (let turn = 0; turn < 32; turn++) {
      const x = 0.8 + 0.1 * Math.cos((turn * Math.PI) / 16),
        y = 0.1 * Math.sin((turn * Math.PI) / 16)
      const dx = x * Math.cos(angle) - y * Math.sin(angle) - x,
        dy = x * Math.sin(angle) + y * Math.cos(angle) - y
      farthest = Math.max(farthest, Math.hypot(dx, dy))
    }
  }
  assert.ok(reachOf(1) >= farthest, `${reachOf(1)} for ${farthest}`)
  assert.equal(trackReaches(track, balls), trackReaches(track, balls), 'measured once')
})

test('a swing that comes back between far keys is held by the step from one to the next', () => {
  const track = trackOfKeys([[turned(1.5)], [turned(-1.5)]])
  const { most } = trackReaches(track, new Float32Array([1, 0, 0, 0]))
  assert.ok(most >= 2 * Math.sin(0.75))
})

test('a foot planted while its joint turns around it leaves its place between two keys: held', () => {
  // The ball 1 m under the pivot, which goes round it by 60 degrees.
  const about = (angle: number): BankKey => {
    const [, , , ...q] = turned(angle)
    // The pivot's place for which the point (0, -1, 0) of the joint stays at (0, -1, 0).
    return [-Math.sin(angle), Math.cos(angle) - 1, 0, ...q]
  }
  const { most } = trackReaches(
    trackOfKeys([[about(0)], [about(Math.PI / 3)]]),
    new Float32Array([0, -1, 0, 0.05]),
  )
  const middle = 1 - Math.cos(Math.PI / 6)
  assert.ok(most >= middle + 0.05 * 2 * Math.sin(Math.PI / 12), `${most}`)
})
