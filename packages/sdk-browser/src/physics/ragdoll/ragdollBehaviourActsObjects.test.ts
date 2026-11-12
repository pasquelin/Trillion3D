// The acts with an object in its hands (`ragdollActs.h` law 12) and the carry they stand on,
// measured as a person's on the test humanoid: a crate its hands close on at different steps sinks
// in them no more than at the same step when its stand goes; a heavy crate is taken up from a
// crouch, its trunk upright, a light one stooped for; one too heavy — its own mass, or half as much
// again — is gripped, strained at and let go of; a heavier crate is pushed leaning further into
// it, and one that will not move — past its strength, or heavier than the body — is strained on; a
// light thing leaves the hand at a person's speed and lands near the point, a heavy one heaved
// slower and shorter; a catch begins a reaction after the throw, and a crate too fast knocks the
// body back or is dropped; a swing's weapon moves at a person's speed after its wind-up. Each
// row's proof first (`OBJECTS_PROOFS`). Lengths in metres, a frame one fixed step; its front -z.
// The scene's bodies are read as the module poses them (`reader`): a step moves only the ragdolls.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import {
  ragdollBehaviour,
  type RagdollBehaviourId,
  type RagdollNeed,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { HUMANOID, STEP, tipOf } from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf, reader, tuned } from './ragdollBehaviourBody.fixture.ts'
import { massCentre } from './ragdollReflexes.fixture.ts'
import { crateBetweenHands } from './ragdollBehaviourObjects.fixture.ts'
import { prove } from './ragdollBehaviourProof.fixture.ts'
import { OBJECTS_PROOFS } from './ragdollBehaviourProofsObjects.fixture.ts'
import { needOf, staged, tiltOf } from './ragdollBehaviourStand.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

prove(OBJECTS_PROOFS)

type Crate = Extract<RagdollNeed, { kind: 'crate' }>

/** Row `id`'s scene, its crate (`RagdollNeed` `'crate'`) as `patch` has it. */
const crateAs = (id: RagdollBehaviourId, patch: Partial<Crate>) =>
  ragdollBehaviour(id).needs.map((need) => (need.kind === 'crate' ? { ...need, ...patch } : need))

/** The humanoid staged as row `id` shows it — in the scene `needs` in place of the row's —, its
 *  object, a reader of its status and its object's pose, and where its object stands now. */
async function watched(id: RagdollBehaviourId, needs?: readonly RagdollNeed[]) {
  const row = ragdollBehaviour(id)
  const { world, ragdoll, object, id: engine } = await staged(needs ? { ...row, needs } : row)
  assert.ok(object, `${id}: its scene holds its object`)
  const run = reader(world, engine, [object])
  // Posed by the module from its first step on: before, where the page placed it.
  run.run(1)
  return { ragdoll, object, run, at: () => run.poses[0].position.clone() }
}

/** How far the trunk bows from upright: its chest's long axis from up, rad. */
const bowOf = (ragdoll: Ragdoll) => Math.PI / 2 - tiltOf(ragdoll, rankOf(ragdoll, 'chest'))

/** How far `ragdoll`'s centre of mass stands before the middle of its ankles, along its front. */
const leanOf = (ragdoll: Ragdoll) => {
  const [left, right] = ([-1, 1] as const).map((s) => tipOf(ragdoll, rankOf(ragdoll, 'calf', s)))
  return (left.z + right.z) / 2 - massCentre(ragdoll).z
}

/**
 * The humanoid holding a crate of `mass` kg between its hands held before its chest, gripped at its
 * sides — the right hand `late` frames after the left — (`crateBetweenHands`), then its stand
 * taken away: how far the crate sank over the next second, m, and how much further its chest bowed
 * than as both hands held it, rad.
 */
async function sunk(mass: number, late: number) {
  const { ragdoll, run, animate, unstand } = await crateBetweenHands(mass, { late })
  const [from, bowed] = [run.poses[0].position.y, bowOf(ragdoll)]
  unstand()
  const ys: number[] = [],
    bows: number[] = []
  const each = () => {
    ys.push(run.poses[0].position.y)
    bows.push(bowOf(ragdoll))
  }
  run.run(frames(1), each, animate)
  assert.ok(ragdoll.is('gripping'), `late ${late}: it holds the crate`)
  return { sank: from - minOf(ys), bow: maxOf(bows) - bowed }
}

test('a 10 kg crate whose hands closed at different steps sinks in them as little as at the same step when its stand goes, its trunk unbowed', async () => {
  const [same, apart] = [await sunk(10, 0), await sunk(10, 10)]
  const told = `same step: sank ${n(same.sank)} m, bowed ${n(same.bow)} rad; 10 frames apart: ${n(apart.sank)} m, ${n(apart.bow)} rad`
  for (const { sank, bow } of [same, apart]) {
    assert.ok(sank <= 0.03, `its arms carry what their grips bear: ${told}`)
    assert.ok(bow <= 0.05, `its trunk bows no more: ${told}`)
  }
  assert.ok(
    Math.abs(apart.sank - same.sank) <= 0.01,
    `the closing steps change nothing: ${told}`,
  )
})

/** The humanoid taking up a crate of `mass` of its own, on a low stand before it: its pelvis's
 *  lowest, its trunk's most bow from upright, the crate's rise over 5 s at most and at its end,
 *  whether it gripped it at all, and whether it holds it. */
async function takenUp(mass: number) {
  const needs = crateAs('carryTwoHands', { mass, high: 0.15 })
  const { ragdoll, object, run, at } = await watched('carryTwoHands', needs)
  const from = at().y
  let [low, bow, rise] = [Infinity, 0, -Infinity]
  ragdoll.act('carry', { object })
  run.run(frames(5), () => {
    low = Math.min(low, ragdoll.parts[0].position.y)
    bow = Math.max(bow, bowOf(ragdoll))
    rise = Math.max(rise, at().y - from)
  })
  const gripped = run.rose.has(S.gripping)
  return { low, bow, rise, gripped, gripping: ragdoll.is('gripping'), end: at().y - from }
}

test('a heavy crate is taken up from a crouch, its trunk near upright, a light one stooped for; both lifted and held', async () => {
  const [light, heavy] = [await takenUp(0.02), await takenUp(0.15)]
  const told = (s: Awaited<ReturnType<typeof takenUp>>) =>
    `pelvis down to ${n(s.low)} m, bowed ${n(s.bow)} rad, risen ${n(s.end)} m`
  const both = `light: ${told(light)}; heavy: ${told(heavy)}`
  assert.ok(light.gripping && heavy.gripping, `it holds both: ${both}`)
  assert.ok(light.end >= 0.2 && heavy.end >= 0.2, `both lifted off the stand: ${both}`)
  assert.ok(heavy.low <= light.low - 0.1, `the heavy one from a deeper crouch: ${both}`)
  assert.ok(heavy.bow <= light.bow - 0.3, `its trunk more upright for the heavy one: ${both}`)
})

// Gripped fast whatever it weighs: its arms' strength, not its grip, says it cannot lift it.
test('a crate past what its arms bear — its own mass, or half as much again — is gripped, strained at, never lifted, then let go of', async () => {
  for (const mass of [1, 1.5]) {
    const s = await takenUp(mass)
    const told = `a crate of ${mass} of its mass rose ${n(s.rise)} m`
    assert.ok(s.gripped, `its hands took it: ${told}`)
    assert.ok(s.rise <= 0.03, told)
    assert.ok(!s.gripping, `it let go once it had strained \`carry.strain\`: ${told}`)
  }
})

/** The humanoid pushing a crate of `mass` of its own on the ground for 6 s — its strength
 *  `strength` of its weight, else its own —: how far its centre of mass stood before its ankles
 *  over the last 3 s on the mean — how far it leans into it —, how far the crate went, and
 *  whether it stands. */
async function pushed(mass: number, strength?: number) {
  const { ragdoll, object, run, at } = await watched('pushPull', crateAs('pushPull', { mass }))
  if (strength !== undefined) ragdoll.tuning = { pushPull: { strength } }
  const from = at()
  ragdoll.act('pushPull', { object, value: 0.3 })
  const leans: number[] = []
  run.run(frames(6), (f) => {
    if (f > frames(3)) leans.push(leanOf(ragdoll))
  })
  return { lean: mean(leans), went: at().distanceTo(from), standing: ragdoll.is('standing') }
}

test('a heavier crate is pushed leaning further into it; one past its strength, or heavier than the body, is strained on, its feet kept', async () => {
  const [light, heavy] = [await pushed(0.1), await pushed(0.6)]
  const told = `a 0.1 crate: lean ${n(light.lean)} m, went ${n(light.went)} m; a 0.6 one: lean ${n(heavy.lean)} m, went ${n(heavy.went)} m`
  assert.ok(light.went >= 0.3, `it walked the light crate along: ${told}`)
  assert.ok(heavy.lean >= light.lean + 0.01, `it leans further into the heavy one: ${told}`)
  const held = await pushed(1, 0.2)
  assert.ok(held.went <= 0.05, `a crate past its strength moved ${n(held.went)} m`)
  assert.ok(held.standing, 'it strained on its feet')
  // Gripped fast whatever it weighs, one heavier than the body is leaned into as hard.
  const heavier = await pushed(1.5)
  const leaned = `a 1.5 crate: lean ${n(heavier.lean)} m, went ${n(heavier.went)} m; ${told}`
  assert.ok(heavier.lean >= heavy.lean, `it leans into one heavier than itself: ${leaned}`)
  assert.ok(heavier.standing, `it strained on its feet: ${leaned}`)
})

/** The speed of a body read by `at` over the last step, m/s, from where it stood before it. */
function speedOf(at: () => Vector3) {
  let last: Vector3 | null = null
  return () => {
    const now = at()
    const speed = last ? now.distanceTo(last) / STEP : 0
    last = now
    return speed
  }
}

/** The humanoid throwing what it carries — its row's crate, `mass` of its own — at a point 3
 *  heights before it on the ground: the object's speed as it left its hand, m/s, and how far
 *  before it it came down, m. */
async function thrown(mass: number) {
  const needs = crateAs('throwObject', { mass })
  const { size } = needOf({ needs }, 'crate')
  const { ragdoll, run, at } = await watched('throwObject', needs)
  ragdoll.act('throwObject', { at: new Vector3(0, 0, -3 * HUMANOID.height) })
  const speed = speedOf(at)
  let [top, landed, released] = [0, NaN, -1]
  for (let f = 0; f < frames(4) && Number.isNaN(landed); f++) {
    run.run(1)
    const now = speed()
    if (released < 0 && !ragdoll.is('gripping')) released = f
    if (released >= 0 && f - released < 5) top = Math.max(top, now)
    if (released >= 0 && at().y <= (size * HUMANOID.height) / 2 + 0.03) landed = -at().z
  }
  assert.ok(released >= 0, `${mass}: it let go`)
  return { speed: top, landed }
}

test('a light thing thrown leaves the hand at a person’s speed and lands near the point; a heavy one is heaved slower and falls short', async () => {
  const [light, heavy] = [await thrown(0.02), await thrown(0.15)]
  const told = `1.4 kg: ${n(light.speed)} m/s, down at ${n(light.landed)} m; 10 kg: ${n(heavy.speed)} m/s, down at ${n(heavy.landed)} m; the point ${n(3 * HUMANOID.height)} m away`
  assert.ok(
    light.speed >= 3 && light.speed <= 20,
    `a person throws 1 kg at 10 to 20 m/s at most: ${told}`,
  )
  assert.ok(heavy.speed <= 7, `and 10 kg at a few m/s: ${told}`)
  assert.ok(Math.abs(light.landed - 3 * HUMANOID.height) <= 1.5, `it lands near the point: ${told}`)
  assert.ok(heavy.landed < light.landed, `the heavy one falls short: ${told}`)
})

/** The humanoid catching the crate its row throws at it — `mass` of its own at `speed` legs a
 *  second —: how far its right hand moved in the first 0.1 s and by 0.6 s, how far its pelvis
 *  went back by 3 s, whether it gripped it at all, and whether it then holds it — in both hands —
 *  and stands. */
async function caught(mass: number, speed: number) {
  const { ragdoll, object, run } = await watched('catchObject', crateAs('catchObject', { mass }))
  const hand = rankOf(ragdoll, 'hand', 1)
  const [from, tip] = [ragdoll.parts[0].position.clone(), tipOf(ragdoll, hand)]
  ragdoll.show('catchObject', { object }, { kind: 'throw', speed })
  run.run(frames(0.1))
  const early = tipOf(ragdoll, hand).distanceTo(tip)
  run.run(frames(0.5))
  const late = tipOf(ragdoll, hand).distanceTo(tip)
  run.run(frames(2.4))
  const back = ragdoll.parts[0].position.z - from.z
  const [gripping, standing] = [ragdoll.is('gripping'), ragdoll.is('standing')]
  const both = run.has(S.leftGripping) && run.has(S.rightGripping)
  return { early, late, back, caught: run.rose.has(S.gripping), gripping, both, standing }
}

// Caught in one hand first — the common case —, the other closes on it as it touches it too.
test('a light crate caught is held in both hands at the end', async () => {
  const soft = await caught(0.03, 2.5)
  assert.ok(soft.both, `held in both hands: gripping ${soft.gripping}, standing ${soft.standing}`)
})

test('a catch begins a reaction after the throw and holds the crate; a crate too heavy and fast knocks it back or is dropped', async () => {
  const soft = await caught(0.03, 2.5)
  const told = `its hand moved ${n(soft.early)} m in 0.1 s, ${n(soft.late)} m by 0.6 s`
  assert.ok(
    soft.early <= 0.03,
    `no move before its reaction (${tuned('body.reaction')} s): ${told}`,
  )
  assert.ok(soft.late >= 0.1, `its hands went to the crate: ${told}`)
  assert.ok(soft.gripping && soft.standing, `it caught it and stands: ${told}`)
  // Caught, then knocked back, dropped or knocked over: it closed on it first.
  const hard = await caught(0.3, 8)
  const met = `a 21 kg crate at 7 m/s: caught ${hard.caught}, took it ${n(hard.back)} m back, held ${hard.gripping}, standing ${hard.standing}`
  assert.ok(hard.caught, `its hands closed on it: ${met}`)
  assert.ok(hard.back >= 0.1 || !hard.gripping || !hard.standing, met)
})

test('a swing moves its weapon at a person’s speed once wound up, and it stays on its feet', async () => {
  const { ragdoll, run, at } = await watched('swing')
  ragdoll.show('swing')
  const speed = speedOf(at)
  const speeds: number[] = []
  run.run(frames(2), () => speeds.push(speed()))
  const top = maxOf(speeds),
    when = speeds.indexOf(top)
  const told = `its weapon at ${n(top)} m/s at most, ${n(when * STEP)} s in`
  assert.ok(top >= 4 && top <= 30, `a swung weapon moves at a few to some 30 m/s: ${told}`)
  assert.ok(when >= frames(tuned('swing.windUp')), `its blow comes after its wind-up: ${told}`)
  assert.ok(ragdoll.is('standing'), `it keeps its feet: ${told}`)
})
