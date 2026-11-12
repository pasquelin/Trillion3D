// The aim's limits (`ragdollAim.cpp` aimArm, `ragdollTargets.cpp` setTarget): an aim taken up
// again sweeps from where the arm is, a point near the hand draws the arm in, and a point behind
// turns it no further round than out past its side. Realism: a person who lowered an arm raises
// it again from where it hangs; points at something within reach without reaching past it, the
// hand never turned back on itself; never points behind the back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  angleOf,
  centreOf,
  dot,
  HUMANOID,
  made,
  minus,
  personJoints,
  STEP,
  tipOf,
  withHands,
} from './ragdollBehaviour.fixture.ts'
import {
  acrossOf,
  AHEAD,
  armsForward,
  at,
  DEG,
  deg,
  frontOf,
  jointOf,
  n,
  rankOf,
  reader,
  tuned,
} from './ragdollBehaviourBody.fixture.ts'

/** Frames it stands first; seconds it aims at a point, then lowered. */
const SETTLE = 60
const AIM = 2
const LOWERED = 1
/** How far the far points are from its eyes, metres. */
const FAR = 5
const SPEED = tuned('aim.speed')
/** How much faster than aim.speed the arm may sweep, rad/s. */
const SWEEP_SLACK = 1
/** The clip's arms: hanging, 20° out from its sides. */
const HANGING = [0.34, -0.94, 0]
/** How far under its shoulder a hand let go of its aim hangs once the clip lowered it, at least, a
 *  share of its arm (some 0.94 at rest); how near the second aim's point its eye line through the
 *  tip ends, radians — `ragdollBehaviourAim.test.ts` holds a settled aim within 3°. */
const HUNG = 0.5
const THERE_WITHIN = 10 * DEG

/** The humanoid with hands standing, balance on, its arms the clip's (`animate`, written on
 *  `model` each frame; the T pose without): its ragdoll, its reader, the frames' animation, its
 *  right hand's and shoulder's ranks and its eyes. */
async function aimer(animate?: (model: LoadedModel) => () => void) {
  const world = await ragdollWorld()
  const { ragdoll, model, id } = made(world, [0, 0, 0], {
    asset: (a) => withHands(personJoints(a)),
  })
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  const clip = animate?.(model)
  const run = reader(world, id)
  run.run(SETTLE, undefined, clip)
  const [hand, shoulder] = [rankOf(ragdoll, 'hand', 1), rankOf(ragdoll, 'upperArm', 1)]
  const eye = centreOf(ragdoll, rankOf(ragdoll, 'head'))
  return { ragdoll, run, clip, hand, shoulder, eye }
}

test('aimed ahead, let go while the clip lowers the arm, then aimed aside: it sweeps from where the arm hangs, never faster than aim.speed + 1 rad/s', async () => {
  const { ragdoll, run, clip, hand, shoulder, eye } = await aimer((model) =>
    armsForward(model, HANGING, HANGING),
  )
  ragdoll.aim(eye.clone().add(new Vector3(0, 0, -FAR)), 1)
  run.run(Math.round(AIM / STEP), undefined, clip)
  ragdoll.aim(null, 1)
  run.run(Math.round(LOWERED / STEP), undefined, clip)
  const arm = () => minus(tipOf(ragdoll, hand), jointOf(ragdoll, shoulder))
  // Let go, the clip lowered it: what the second aim sweeps from.
  const hung = -arm().y
  assert.ok(hung >= HUNG * HUMANOID.arm, `let go, its hand ${n(hung)} m under its shoulder`)
  let [before, fastest, when, frame] = [arm(), 0, 0, 0]
  const aside = eye.clone().add(new Vector3(Math.SQRT1_2, 0, -Math.SQRT1_2).multiplyScalar(FAR))
  ragdoll.aim(aside, 1)
  run.run(
    Math.round(AIM / STEP),
    () => {
      const now = arm(),
        speed = angleOf(now, before) / STEP
      if (speed > fastest) [fastest, when] = [speed, frame + 1]
      before = now
      frame++
    },
    clip,
  )
  assert.ok(
    fastest <= SPEED + SWEEP_SLACK,
    `its arm swept at ${n(fastest)} rad/s ${at(when)} after the second aim, ${SPEED} + ${SWEEP_SLACK} at most`,
  )
  // And it got there: the eye line through its tip on the point aside.
  const head = centreOf(ragdoll, rankOf(ragdoll, 'head'))
  const off = angleOf(minus(tipOf(ragdoll, hand), head), minus(aside, head))
  assert.ok(off <= THERE_WITHIN, `aimed aside, the eye line through its tip ${deg(off)} off`)
})

/** How near its eyes the near point is, metres; seconds the arm is given to get there; how far
 *  past the point the hand may reach, metres. */
const NEAR = 0.3
const THERE = 0.5
const PAST = 0.02

test('a point 0.3 m before its eyes: its hand never reaches past it by more than 2 cm, never turned back on itself', async () => {
  const { ragdoll, run, hand, shoulder, eye } = await aimer()
  const point = eye.clone().add(new Vector3(0, 0, -NEAR))
  ragdoll.aim(point, 1)
  let [past, flip, frame] = [-Infinity, Infinity, 0]
  run.run(Math.round(AIM / STEP), () => {
    if (++frame * STEP < THERE) return
    const from = jointOf(ragdoll, shoulder),
      wrist = jointOf(ragdoll, hand),
      tip = tipOf(ragdoll, hand)
    const way = minus(point, from),
      far = way.length()
    way.multiplyScalar(1 / far)
    past = Math.max(past, dot(minus(wrist, from), way) - far, dot(minus(tip, from), way) - far)
    flip = Math.min(flip, dot(minus(tip, wrist), minus(wrist, from)))
  })
  assert.ok(past <= PAST, `its hand ${n(past)} m past the point at most`)
  assert.ok(flip > 0, `its hand turned back toward its shoulder (${n(flip, 4)} m²)`)
})

/** How far right of its right shoulder its wrist stays, at least, metres, aiming straight back:
 *  out past its side, where the way round ends; over the aim's last seconds. */
const OUT_SIDE = 0.05
const HELD_LAST = 1

test('a point straight behind it: its arm turns no further round than out past its side, its wrist kept to the right of its shoulder', async () => {
  const { ragdoll, run, hand, shoulder, eye } = await aimer()
  ragdoll.aim(eye.clone().add(new Vector3(0, 0, FAR)), 1)
  let [least, frame] = [Infinity, 0]
  run.run(Math.round(AIM / STEP), () => {
    if (++frame * STEP < AIM - HELD_LAST) return
    const out = minus(jointOf(ragdoll, hand), jointOf(ragdoll, shoulder))
    least = Math.min(least, dot(out, acrossOf(ragdoll)))
  })
  assert.ok(least >= OUT_SIDE, `its wrist ${n(least)} m right of its shoulder at the least`)
})

/** How far forward of its shoulder-to-wrist line an elbow may stand, a sine (some 15°): an elbow
 *  bends its forearm forward and in, and one standing before the line bends it backward. How far
 *  off that line it must stand for its side to be read, metres. */
const FORWARD_MOST = 0.26
const OFF_LINE = 0.01

test('arms the clip holds straight ahead, the right aimed 90° to its right: its elbow never stands forward of its shoulder-to-wrist line as the arm sweeps', async () => {
  const { ragdoll, run, clip, hand, shoulder, eye } = await aimer((model) =>
    armsForward(model, AHEAD, AHEAD),
  )
  const elbow = rankOf(ragdoll, 'lowerArm', 1)
  ragdoll.aim(eye.clone().add(new Vector3(FAR, 0, 0)), 1)
  let [forward, when, frame] = [-1, 0, 0]
  run.run(
    Math.round(AIM / STEP),
    () => {
      frame++
      const from = jointOf(ragdoll, shoulder)
      const line = minus(jointOf(ragdoll, hand), from).normalize()
      const off = minus(jointOf(ragdoll, elbow), from)
      off.sub(line.multiplyScalar(dot(off, line)))
      if (off.length() < OFF_LINE) return
      const ahead = dot(off, frontOf(ragdoll)) / off.length()
      if (ahead > forward) [forward, when] = [ahead, frame]
    },
    clip,
  )
  assert.ok(
    forward <= FORWARD_MOST,
    `its elbow ${deg(Math.asin(forward))} forward of its arm's line ${at(when)} after the aim`,
  )
})
