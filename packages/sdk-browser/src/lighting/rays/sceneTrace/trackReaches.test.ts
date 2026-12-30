// How far a bank's track moves each joint's vertices (`trackReaches.ts`), held over every second of the clip, between its keys too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { trackOfKeys, type BankKey } from './bankTrack.fixture.ts'
import { JOINT_REACH } from './sceneTraceReaches.ts'
import { allowTrackKeys, KEYS_AN_IMAGE, trackReaches } from './trackReaches.ts'

/** A joint turned by `angle` about z at the origin. */
const turned = (angle: number): BankKey => [0, 0, 0, 0, 0, Math.sin(angle / 2), Math.cos(angle / 2)]
const STILL: BankKey = turned(0)

test('an arm brought down along the body reaches as far as it goes at every second, a joint that stays reaches nothing', () => {
  // The body, then the arm: a ball of 0.1 m, 0.8 m from its shoulder, out sideways at rest and 2.6 rad further by keys far apart.
  const angles = [0, -1.3, -2.6]
  const track = trackOfKeys(angles.map((angle) => [STILL, turned(angle)]))
  const balls = new Float32Array([0, 0, 0, 0.3, 0.8, 0, 0, 0.1])
  const { joints, most } = trackReaches(track, balls)
  const reachOf = (joint: number) => joints![joint * JOINT_REACH.floats + JOINT_REACH.reach]!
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

// Review of #1874, #7 (#1867): a clip was measured whole in the image that met it, tens of milliseconds for a long one. The cost law: an
// image reads `KEYS_AN_IMAGE` keys and one joint's more at most, all clips together; until the measure is whole the clip's own bounds stand
// for it, never short of it. Red before: every joint measured by the first call.
test('a long clip is measured over several images, its bounds standing for it meanwhile', () => {
  const joints = 8,
    frames = KEYS_AN_IMAGE / 4
  const track = trackOfKeys(
    Array.from({ length: frames }, (_, k) =>
      Array.from({ length: joints }, () => turned(0.5 * Math.sin(k / 50))),
    ),
  )
  track.banks.items[0].bounds.set([-1, -1, -1, 1, 1, 1])
  const balls = new Float32Array(
    Array.from({ length: joints }, (_, j) => [0.1 * j, 0, 0, 0.1]).flat(),
  )
  allowTrackKeys()
  const first = trackReaches(track, balls)
  assert.equal(first.joints, undefined, 'four joints of eight: not whole')
  assert.equal(trackReaches(track, balls), first, 'nothing more in the same image')
  allowTrackKeys()
  const whole = trackReaches(track, balls)
  assert.ok(whole.joints, 'whole at the second image')
  assert.ok(whole.most > 0 && whole.most <= first.most, `${whole.most} within ${first.most}`)
  assert.equal(trackReaches(track, balls), whole, 'kept')
})

// Second review of #1874, A (#1867): what stands for a track not measured yet was the bounds' diagonal, which count no turn: 3.47 m for the
// tip of a bar of 2 m whose half turn carries it 4 m, and pieces were missing in the reflections. Red before: 3.47.
test('what stands for a track not measured yet holds the turns its bounds do not count', () => {
  const track = trackOfKeys([[STILL], [turned(Math.PI)]])
  // The mesh's box, which no translation grows, about its one joint at the origin; its ball holds the bar.
  track.banks.items[0].bounds.set([0, -1, -1, 2, 1, 1])
  const balls = new Float32Array([1, 0, 0, 1])
  allowTrackKeys()
  // Another track takes the image's keys.
  trackReaches(trackOfKeys(Array.from({ length: KEYS_AN_IMAGE }, () => [STILL])), balls)
  const stand = trackReaches(track, balls)
  assert.equal(stand.joints, undefined, 'not measured')
  assert.ok(stand.most >= 4, `${stand.most} for 4 m`)
  allowTrackKeys()
  const whole = trackReaches(track, balls)
  assert.ok(whole.joints && whole.most >= 4, `${whole.most}`)
})
