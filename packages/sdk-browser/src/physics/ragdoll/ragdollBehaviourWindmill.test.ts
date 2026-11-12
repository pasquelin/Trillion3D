// Windmill (`ragdollReflexes.h` law 9, `ragdollWindmill.cpp`): falling far, the arms circle about
// the shoulders the way the body pitches, taking its spin, then brace as the ground comes.
// Realism: a person pitching forward off a roof windmills the arms forward, one behind the other,
// and reaches for the ground before landing; a topple from standing leaves no time for it — the
// hands go straight for the ground.
import test from 'node:test'
import assert from 'node:assert/strict'
import { minOf } from '../../../../math/src/sequence/lists.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  centreOf,
  FRONT,
  HUMANOID,
  lowestOf,
  made,
  minus,
  personJoints,
  STEP,
  tipOf,
} from './ragdollBehaviour.fixture.ts'
import {
  at,
  circleAngle,
  jointOf,
  n,
  rankOf,
  setMotion,
  swept,
  tuned,
  wrap,
} from './ragdollBehaviourBody.fixture.ts'
import { foldPoses, shove } from './ragdollReflexes.fixture.ts'

/** Its soles' height as it falls, m; its pitch forward about its right (`x`), rad/s, and its
 *  drift forward, m/s: a person pitching off a roof's edge. */
const HEIGHT = 13
const PITCH = -2
const DRIFT = 1.5
/** Gravity, m/s², and the chest capsule's radius, m. */
const G = 9.81
const CHEST_RADIUS = 0.13
/** The arms, hanging as the fall begins, are given this long to come up to their circle's rate
 *  before it is measured, s; it is measured while the chest is further than this from the
 *  ground, s: pitched head first, its hands leave the circle for its head `PROTECT_TIME` (0.8 s)
 *  before the head strikes, a little before the chest would. */
const SETTLE = 0.4
const FAR = 0.9
/** The last seconds before the trunk lands, when the arms brace. */
const BRACE = 0.25

/** The seconds the chest at `y`, m, falling at `vy`, m/s, has before it reaches the ground. */
const toGround = (y: number, vy: number) => {
  const h = Math.max(0, y - CHEST_RADIUS)
  return (vy + Math.sqrt(vy * vy + 2 * G * h)) / G
}

/** The humanoid let fall from `HEIGHT`, every fall reflex at its default and `windmill`, pitched
 *  forward: frame by frame its hands' angles about the shoulders from the trunk, their distances
 *  from the shoulders, its chest and its velocity, its forearms' tips, and whether the trunk has
 *  landed. */
async function pitchedFall(windmill: number) {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, HEIGHT, 0], { asset: personJoints })
  ragdoll.reflexes = { windmill, getUp: 0 }
  ragdoll.fall()
  world.run(1)
  setMotion(world, ragdoll, [FRONT[0] * DRIFT, 0, FRONT[2] * DRIFT], [PITCH, 0, 0])
  const sides = [0, 1]
  const uppers = [rankOf(ragdoll, 'upperArm', -1), rankOf(ragdoll, 'upperArm', 1)]
  const lowers = [rankOf(ragdoll, 'lowerArm', -1), rankOf(ragdoll, 'lowerArm', 1)]
  const chest = rankOf(ragdoll, 'chest')
  const trunk = [0, rankOf(ragdoll, 'spine'), chest, rankOf(ragdoll, 'head')]
  let before = centreOf(ragdoll, chest)
  const frames = []
  for (let f = 0; f < 150; f++) {
    world.run(1)
    const c = centreOf(ragdoll, chest)
    const v = minus(c, before).multiplyScalar(1 / STEP)
    before = c
    const tips = lowers.map((k) => tipOf(ragdoll, k))
    const shoulders = uppers.map((k) => jointOf(ragdoll, k))
    frames.push({
      chest: c,
      v,
      tips,
      angles: sides.map((s) => circleAngle(ragdoll, shoulders[s], tips[s])),
      reach: sides.map((s) => tips[s].distanceTo(shoulders[s])),
      landed: minOf(trunk.map((k) => lowestOf(ragdoll, k))) <= 0.02,
    })
  }
  // The windmill's frames: the arms settled, the ground still far.
  const circling = frames.filter(
    (frame, f) => (f + 1) * STEP >= SETTLE && toGround(frame.chest.y, frame.v.y) > FAR,
  )
  const landing = frames.findIndex((frame) => frame.landed)
  return { frames, circling, landing }
}

const each = <T>(f: (s: number) => T) => [f(0), f(1)]

test('pitching forward off a roof, both arms circle forward at the windmill rate, one a phase behind, then brace for the ground', async () => {
  const { frames, circling, landing } = await pitchedFall(1)
  const span = circling.length * STEP
  assert.ok(span >= 0.25, `the windmill had ${n(span)} s to circle`)
  const rates = each((s) => swept(circling.map((frame) => frame.angles[s])) / span)
  const [slow, fast] = [tuned('windmill.slow'), tuned('windmill.fast')]
  const told = `rates ${rates.map((r) => n(r)).join(', ')} rad/s over ${n(span)} s`
  for (const rate of rates) {
    assert.ok(Math.sign(rate) === Math.sign(PITCH), `the hands circle the way it pitches: ${told}`)
    assert.ok(
      Math.abs(rate) >= 0.9 * slow && Math.abs(rate) <= 1.1 * fast,
      `within ${slow} to ${fast} rad/s ±10 %: ${told}`,
    )
  }
  const lags = circling
    .map((frame) => wrap(frame.angles[1] - frame.angles[0]))
    .filter((lag) => !Number.isNaN(lag))
  const lag = lags.reduce((sum, value) => sum + value, 0) / lags.length
  const phase = tuned('windmill.phase')
  assert.ok(
    Math.abs(Math.abs(lag) - phase) <= 0.25,
    `one arm ${n(Math.abs(lag))} rad behind the other, ${phase} ±0.25 asked`,
  )
  // Spun this fast the arms fly out past the circle asked, to their length: none folds inside it.
  const asked = HUMANOID.arm * tuned('windmill.reach')
  const near = minOf(circling.map((frame) => Math.min(frame.reach[0], frame.reach[1])))
  assert.ok(
    near >= 0.85 * asked,
    `the hands at least ${n(near)} m from their shoulders, ${n(asked)} asked`,
  )
  assert.ok(landing > 0, `its trunk landed (${at(landing)})`)
  // The ground is under it: its hands are between it and its chest, none still circling above.
  const late = frames.slice(Math.max(0, landing - Math.round(BRACE / STEP)), landing)
  for (const [k, frame] of late.entries())
    for (const tip of frame.tips) {
      const below = frame.chest.y - tip.y
      assert.ok(
        below > 0,
        `${n((late.length - k) * STEP)} s before landing, a hand ${n(below)} m below its chest`,
      )
    }
})

test('its windmill off, the same fall does not circle its arms: kept toward the ground as the trunk pitches, they turn the way it pitches under a quarter of what the slowest windmill turns them', async () => {
  const { circling } = await pitchedFall(0)
  const most = 0.25 * tuned('windmill.slow') * circling.length * STEP
  for (const s of [0, 1]) {
    const turn = Math.sign(PITCH) * swept(circling.map((frame) => frame.angles[s]))
    assert.ok(
      turn < most,
      `a hand turned ${n(turn)} rad the way it pitches, under ${n(most)} asked`,
    )
  }
})

test('a topple from standing leaves no time to circle: windmill on or off, the same fall bit for bit', async () => {
  const digests = []
  for (const windmill of [1, 0]) {
    const world = await ragdollWorld()
    const { ragdoll } = made(world, [0, 0, 0], { asset: personJoints })
    ragdoll.reflexes = { windmill, getUp: 0 }
    ragdoll.mode = 'active'
    world.run(20)
    shove(ragdoll, FRONT, 180)
    let hash = 2166136261
    for (let f = 0; f < 120; f++) {
      world.run(1)
      hash = foldPoses([ragdoll], hash)
    }
    digests.push(hash)
  }
  assert.equal(digests[0], digests[1], 'the windmill moved the arms of a topple')
})
