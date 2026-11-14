// Carry (bodies jointed to parts, `collide: false` — Unreal's attached object and constraint
// set-up —, `ragdollReflexes.cpp` measureParts, `ragdollGrab.cpp`): a box welded to both hands is
// held before the chest, its weight counted in the balance; cuffed wrists stay together through a
// fall; a crate gripped by both hands goes where the hands go until let go. Realism: a person
// holding 10 kg before the chest leans back to stand still and the arms hold it steady; a crate
// whose stand is taken away stays in the hands, and dropped it falls.
import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { block, FRONT, lineOf, once, STEP, tipOf } from './ragdollBehaviour.fixture.ts'
import { armsForward, at, DOWN, n, rankOf, turnBetween } from './ragdollBehaviourBody.fixture.ts'
import { standingBody } from './ragdollBehaviourShot.fixture.ts'
import {
  betweenHands,
  crateBetweenHands,
  holding,
  SETTLE,
} from './ragdollBehaviourObjects.fixture.ts'
import { shove } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'

/** Forearms 25° inward: the wrists 0.15 m apart. */
const INWARD = [-0.42, 0, -0.906]

/** Standing 3 s holding its arms forward, with or without a 10 kg box welded to both hands: its
 *  pelvis's `z` at the end, its status, the hands' fastest turn over the last second and its
 *  chest's most bow from upright, rad. One run a process each. */
const boxHeld = once(async (box: boolean) => {
  const { world, ragdoll, run, animate, hands } = await holding()
  if (box) {
    const { middle, gap } = betweenHands(ragdoll, hands)
    const mesh = block(world, [gap, 0.2, 0.2], middle.toArray(), 10)
    for (const k of hands) world.wanted.add(joint.fixed(ragdoll.part(k), mesh, { collide: false }))
    world.touch()
  }
  let before = hands.map((k) => new Quaternion().copy(ragdoll.parts[k].quaternion))
  let [spin, bow] = [0, 0]
  const chest = rankOf(ragdoll, 'chest')
  const frames = Math.round(3 / STEP)
  run.run(
    frames,
    (frame) => {
      bow = Math.max(bow, Math.acos(Math.min(1, Math.abs(lineOf(ragdoll, chest).y))))
      const now = hands.map((k) => new Quaternion().copy(ragdoll.parts[k].quaternion))
      if (frame > SETTLE + frames - Math.round(1 / STEP))
        for (const [h, q] of now.entries())
          spin = Math.max(spin, turnBetween(before[h].elements, q.elements) / STEP)
      before = now
    },
    animate,
  )
  return { z: ragdoll.parts[0].position.z, run, spin, bow }
})

/** How far a trunk holding 10 kg before its chest may bow from upright, rad: a person stands it
 *  upright, its pelvis back. */
const UNBOWED = 0.1

test('a 10 kg box welded to both hands: it stands 3 s, no stumble, its pelvis further back than without, the arms steady, its trunk upright', async () => {
  const bare = await boxHeld(false)
  const held = await boxHeld(true)
  const back = (held.z - bare.z) * -FRONT[2]
  assert.ok(!held.run.rose.has(S.stumbling), `it stumbled at ${at(held.run.rose.get(S.stumbling))}`)
  assert.ok(!held.run.rose.has(S.fallen), `it fell at ${at(held.run.rose.get(S.fallen))}`)
  assert.ok(
    back >= 0.01,
    `its pelvis ${n(back)} m further back holding the box (${n(held.z)} against ${n(bare.z)})`,
  )
  assert.ok(
    held.spin < 1,
    `settled, a hand turned at ${n(held.spin)} rad/s at most: the box jerks the arm`,
  )
  assert.ok(held.bow <= UNBOWED, `its trunk bowed ${n(held.bow)} rad under the box`)
})

test('cuffed wrists (a distance joint of 0.15 m): they never part past 0.16 m as it topples and braces', async () => {
  const { world, ragdoll, run, animate } = await standingBody({
    animate: (model) => armsForward(model, DOWN, INWARD),
    settle: SETTLE,
  })
  const lowers = [rankOf(ragdoll, 'lowerArm', -1), rankOf(ragdoll, 'lowerArm', 1)]
  const wrists = lowers.map((k) => tipOf(ragdoll, k))
  const cuffs = joint.distance(ragdoll.part(lowers[0]), ragdoll.part(lowers[1]), {
    anchor: wrists[0].toArray(),
    anchorB: wrists[1].toArray(),
    limits: { min: 0, max: 0.15 },
  })
  world.wanted.add(cuffs)
  world.touch()
  run.run(30, undefined, animate)
  shove(ragdoll, FRONT, 180)
  let widest = 0
  run.run(Math.round(2 / STEP), () => {
    widest = Math.max(widest, tipOf(ragdoll, lowers[0]).distanceTo(tipOf(ragdoll, lowers[1])))
  })
  assert.ok(run.rose.has(S.lost), 'it toppled')
  assert.ok(
    widest <= 0.16,
    `its wrists ${n(widest)} m apart at most (cuffed ${n(wrists[0].distanceTo(wrists[1]))} m apart)`,
  )
})

/** What moves a crate held: the body, and the stand under the crate taken away. */
interface Holder {
  ragdoll: Ragdoll
  unstand: () => void
}

/**
 * A crate of `mass` kg (5 by default) on a stand before its chest, gripped at its sides by `hands`
 * (both by default) at `strength` (`crateBetweenHands`), then `frames` frames moved by
 * `move(frame)` (counted from the grip): frame by frame how far the crate has left its place in the
 * right hand's frame, and its height; its status's rises and falls. Its sides stand 5 mm from the
 * hands' faces, half of what a hand closes across: both hands close on it the step they are asked,
 * however the body stands.
 */
async function crateHeld(
  move: (frame: number, holder: Holder) => void,
  frames: number,
  { mass = 5, hands = [-1, 1] as readonly (-1 | 1)[], strength = 0 } = {},
) {
  const held = await crateBetweenHands(mass, { hands, strength })
  const { ragdoll, run, animate, side, unstand } = held
  const hand = ragdoll.parts[held.hands[1]]
  const inHand = () =>
    run.poses[0].position
      .clone()
      .sub(hand.position)
      .applyQuaternion(new Quaternion().copy(hand.quaternion).invert())
  const start = inHand()
  const samples: { off: number; y: number }[] = []
  let frame = 0
  run.run(
    frames,
    () => samples.push({ off: inHand().distanceTo(start), y: run.poses[0].position.y }),
    (f) => {
      animate(f)
      move(frame++, { ragdoll, unstand })
    },
  )
  return { samples, run, side, ragdoll }
}

/** The frames it holds the crate once its stand is taken away, then lets go; how far the crate may
 *  sink meanwhile, m: the hand's own hold — a 3 Hz spring on its 1.6 kg as the page makes it
 *  (`partMasses`) — bearing half the crate's 49 N alone would sink it 4.3 cm; its arm's holds,
 *  9.7 kg in all, share it: some 0.7 cm. (The
 *  balance stands where its feet are: its model carried away, it does not walk after it.) */
const HELD = 90
const SINKS = 0.05

test('a crate gripped by both hands, its stand taken away: it stays in them within 5 cm of its place and sinks under 5 cm; let go, it falls', async () => {
  const { samples, run, side } = await crateHeld((frame, { ragdoll, unstand }) => {
    if (frame === 0) unstand()
    else if (frame === HELD) ragdoll.release()
  }, HELD + 60)
  assert.ok(
    run.rose.has(S.gripping) && run.rose.get(S.gripping)! <= SETTLE + 36,
    `gripping from ${at(run.rose.get(S.gripping))}`,
  )
  const off = samples.slice(0, HELD).reduce((m, sample) => Math.max(m, sample.off), 0)
  assert.ok(off <= 0.05, `the crate left its place in the hands by ${n(off)} m`)
  // Its arms hold it where they gripped it: it does not sink with them.
  const sank = samples[0].y - minOf(samples.slice(0, HELD).map((sample) => sample.y))
  assert.ok(sank <= SINKS, `the crate sank ${n(sank)} m in its hands`)
  assert.ok(run.fell.has(S.gripping), 'let go')
  const y = samples[samples.length - 1].y
  assert.ok(y <= side / 2 + 0.02, `let go, the crate fell to ${n(y)} m`)
})

test('a crate gripped by both hands stays in them as the body falls, within 5 cm of its place', async () => {
  const { samples, run } = await crateHeld((frame, { ragdoll }) => {
    if (frame === 0) ragdoll.fall()
  }, 90)
  const off = samples.reduce((m, sample) => Math.max(m, sample.off), 0)
  assert.ok(off <= 0.05, `the crate left its place in the hands by ${n(off)} m as it fell`)
  assert.ok(!run.fell.has(S.gripping), `its grip opened at ${at(run.fell.get(S.gripping))}`)
})

// What it grips fast it carries: its weight counts in the balance as a welded box's does. A 10 kg
// box some 0.4 m before the chest moves the centre of mass 5 cm forward: the pelvis goes back so.
test('a 10 kg crate gripped by both hands, its stand taken away: its pelvis within 2.5 cm of where a welded 10 kg box puts it', async () => {
  const welded = await boxHeld(true)
  const { run, ragdoll } = await crateHeld(
    (frame, { unstand }) => {
      if (frame === 0) unstand()
    },
    Math.round(3 / STEP),
    { mass: 10 },
  )
  const z = ragdoll.parts[0].position.z
  assert.ok(!run.fell.has(S.gripping), `its grip opened at ${at(run.fell.get(S.gripping))}`)
  assert.ok(
    Math.abs(z - welded.z) <= 0.025,
    `its pelvis at z ${n(z)} gripping, ${n(welded.z)} welded: the crate is not weighed`,
  )
})

// What its hands hold fast weighs as much as they bear of it: a crate its stand still carries,
// nothing — it stands as it does with its hands bare beside it.
test('a 10 kg crate on its stand gripped by both hands: its pelvis within 1 cm of where it stands not gripping', async () => {
  const pelvis: number[] = []
  for (const hands of [[-1, 1], []] as const) {
    const { ragdoll } = await crateHeld(() => undefined, Math.round(1 / STEP), { mass: 10, hands })
    pelvis.push(ragdoll.parts[0].position.z)
  }
  const off = Math.abs(pelvis[0] - pelvis[1])
  assert.ok(off <= 0.01, `its pelvis ${n(off)} m from where it stands not gripping`)
})

/** Grips of a 5 kg crate held by one hand at the middle of its side: its weight (49 N) pulls, and
 *  0.13 m inward twists the hand by 6.4 N·m, held by the fingers across the hand's width (0.07 m):
 *  some 90 N, 140 N in all. One of 100 N opens; one of 170 N holds. */
const TWISTED = [
  [100, true],
  [170, false],
] as const

test('a 5 kg crate gripped at its side by the right hand alone, its stand taken away: its twist opens a grip of 100 N, not one of 170 N', async () => {
  for (const [strength, opens] of TWISTED) {
    const { run } = await crateHeld(
      (frame, { unstand }) => {
        if (frame === 0) unstand()
      },
      Math.round(0.5 / STEP),
      { hands: [1], strength },
    )
    assert.ok(run.rose.has(S.gripping), 'it never gripped the crate')
    const told = `its grip of ${strength} N ${opens ? 'held' : 'opened'} by the crate's side`
    assert.equal(run.fell.has(S.gripping), opens, told)
  }
})
