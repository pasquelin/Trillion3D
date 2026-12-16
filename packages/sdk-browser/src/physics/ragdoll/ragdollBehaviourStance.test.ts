// The stance under a shove (`ragdollReflexes.h` law 1, `ragdollBalance.cpp` hipBend, centreStance,
// feetDown, plantFeet; `ragdollStep.cpp` swingStep; `ragdollEdge.cpp` drawnBack): the hips bend the
// trunk toward the fall and go back, the planted legs reach their plants from the hips as moved, a
// foot leaves the ground from rest, a body put back on its animation reads anew how high its soles
// stand, and a foot held back at an edge stands on it whole. Realism: a person shoved from behind
// pitches the trunk forward, the hips back (Horak & Nashner's hip strategy); the foot it stands on
// stays flat where it is; a stepping foot is lifted, never flung; no toes are set over a drop.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import {
  angleOf,
  dot,
  FRONT,
  lowestOf,
  minus,
  pointOf,
  STEP,
  tipOf,
  wayOf,
  type World,
} from './ragdollBehaviour.fixture.ts'
import { SETTLE } from './ragdollBehaviourBodies.fixture.ts'
import { at, frames, jointOf, n, rankOf, trunkOf } from './ragdollBehaviourBody.fixture.ts'
import { calvesOf, ON_FEET, standingBody } from './ragdollBehaviourShot.fixture.ts'
import { ledge, solesHeight, solesOf, stepsOf } from './ragdollBehaviourStand.fixture.ts'
import { FOOT, FOOTED } from './ragdollFeet.fixture.ts'
import { massCentre, shove } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { massOf } from './ragdollBehaviourObjects.fixture.ts'

/** A platform's top, m, and its edge ahead of the ankles (`z`; the humanoid faces `-z`). */
const TOP = 2
const EDGE = -0.25

/** The humanoid with its soles `at` in a world `scene` builds first (`standingBody`): on its
 *  calves' ends, or on feet (`ON_FEET`). */
const standing = (at: readonly number[], scene?: (world: World) => void, feet = false) =>
  standingBody({ ...(feet ? ON_FEET : {}), at, scene, settle: SETTLE })

/** A platform `TOP` high whose edge stands `edge` ahead of the ankles. */
const platform = (edge: number) => (world: World) => void ledge(world, TOP, FRONT, -edge)

/** The shove on the trunk, N·s: its capture point some 0.22 m out (ω ≈ 3 rad/s, 68 kg), past its
 *  calves' ends and hips (0.09 m); its first step a reaction later (`body.reaction`, 0.15 s). */
const PUSH = 45
const REACTION = frames(0.15)
/** The least its chest leans toward the shove at its reaction's end, rad — its hips bend it some
 *  0.45 rad by then (`balance.hipSpeed`, 3 rad/s), 0.2 to its side (`HIP_SIDE`) —; how far a
 *  planted sole may rise, m. Its pelvis then stands behind its centre of mass along the shove: the
 *  trunk bent over the hips carries the centre ahead of them, and the shove's own push on the
 *  pelvis (15 N·s of its 45) is spent by then; bent the other way, some 10 cm ahead of it. */
const LEANS = 0.1
const RISE = 0.01

test('shoved forward, aside or back, by its reaction its trunk bends toward the shove, its pelvis behind its centre: no sole lifted', async () => {
  for (const way of [FRONT, [1, 0, 0], [0, 0, 1]] as const) {
    const { ragdoll, run } = await standing([0, 0, 0])
    const legs = calvesOf(ragdoll)
    const chest = rankOf(ragdoll, 'chest')
    const stood = legs.map((k) => lowestOf(ragdoll, k))
    const toward = new Vector3(way[0], way[1], way[2])
    let rise = -Infinity
    shove(ragdoll, way, PUSH)
    run.run(REACTION, () =>
      legs.forEach((k, s) => (rise = Math.max(rise, lowestOf(ragdoll, k) - stood[s]))),
    )
    const lean = Math.asin(dot(wayOf(ragdoll, chest, [0, 1, 0]), toward))
    const behind = dot(minus(ragdoll.parts[0].position, massCentre(ragdoll)), toward)
    const told = `shoved toward [${way.join(', ')}], at ${at(REACTION)}: its chest ${n(lean)} rad toward it, its pelvis ${n(behind)} m along it from its centre of mass; a sole up ${n(rise)} m at most`
    assert.ok(lean >= LEANS, `its trunk bent toward the shove: ${told}`)
    assert.ok(behind <= 0, `its hips went back: ${told}`)
    assert.ok(rise <= RISE, `no sole lifted: ${told}`)
  }
})

/** The scenes a shove steps it in: flat ground, 45 N·s; a platform's edge 0.25 m ahead, 60 N·s. */
const SCENES = [
  { name: 'on flat ground', at: [0, 0, 0], scene: undefined, push: 45 },
  { name: 'at an edge', at: [0, TOP, 0], scene: platform(EDGE), push: 60 },
]
/** Frames watched after the shove; the most the velocity of the ankle it stands on changes in a
 *  frame, m/s: a hold following an aim that stays on its plant gives a few tenths, an aim that
 *  jumped 9 cm off it some 5 (`ragdollDrive.cpp` holdBody, its target's motion followed). */
const WATCHED = 60
const JERK = 1
/** How straight the leg it stands on may come, its hip to its ankle over its thigh and calf: the
 *  stance holds a planted leg at 0.98 of its length (`LEG_REACH`, its knee some 23° bent), its
 *  pelvis lowered as the hips go on over the foot — reaching its plant from hips moved on and not
 *  lowered, the leg goes straight (1), and past it pulls its sole off the ground; 0.99 is a knee
 *  bent 16°. */
const STRAIGHT = 0.99

/** How far leg `s` (0 left, 1 right) reaches now, its hip to its ankle over its thigh and calf. */
function reachOf(ragdoll: Ragdoll, s: number) {
  const side = s ? 1 : -1
  const hip = jointOf(ragdoll, rankOf(ragdoll, 'thigh', side)),
    calf = rankOf(ragdoll, 'calf', side)
  const knee = jointOf(ragdoll, calf),
    ankle = tipOf(ragdoll, calf)
  return hip.distanceTo(ankle) / (hip.distanceTo(knee) + knee.distanceTo(ankle))
}

test('stepping, the foot it stands on stays where it stands: never lifted 1 cm, its ankle never jerked, its knee never straight', async () => {
  for (const { name, at: place, scene, push } of SCENES) {
    const { ragdoll, run } = await standing(place, scene)
    const legs = calvesOf(ragdoll)
    const feet = stepsOf(ragdoll, solesHeight(ragdoll))
    const stood = legs.map((k) => lowestOf(ragdoll, k))
    // Index i: i frames after the shove.
    const ankles = [legs.map((k) => tipOf(ragdoll, k))],
      soles = [stood],
      reaches = [[0, 1].map((s) => reachOf(ragdoll, s))]
    shove(ragdoll, FRONT, push)
    run.run(WATCHED, (frame) => {
      feet.read(frame - SETTLE)
      ankles.push(legs.map((k) => tipOf(ragdoll, k)))
      soles.push(legs.map((k) => lowestOf(ragdoll, k)))
      reaches.push([0, 1].map((s) => reachOf(ragdoll, s)))
    })
    const [first] = feet.steps
    assert.ok(first, `${name}: it stepped`)
    const s = feet.soles.indexOf(first.sole) === 0 ? 1 : 0
    const lost = run.rose.get(S.lost)
    const end = Math.min(first.down ?? WATCHED, lost === undefined ? WATCHED : lost - SETTLE - 1)
    let rise = -Infinity,
      jerk = 0,
      straight = reaches[0][s]
    const velocity = (i: number) => minus(ankles[i][s], ankles[i - 1][s]).multiplyScalar(1 / STEP)
    for (let i = 1; i <= end; i++) {
      rise = Math.max(rise, soles[i][s] - stood[s])
      straight = Math.max(straight, reaches[i][s])
      if (i >= 2) jerk = Math.max(jerk, minus(velocity(i), velocity(i - 1)).length())
    }
    const told = `${name}, ${push} N·s: until ${at(end)} the sole it stood on rose ${n(rise)} m, its ankle's velocity changed by ${n(jerk)} m/s in a frame at most, its leg reached ${n(straight, 4)} of its length at most (${n(reaches[0][s], 4)} before the shove; first step up ${at(first.up)}, down ${at(first.down)}; lost ${at(lost)})`
    assert.ok(rise <= RISE, told)
    assert.ok(jerk <= JERK, told)
    assert.ok(straight <= STRAIGHT, told)
  }
})

/** The shove that steps it once on flat ground, N·s; the frames of a step's first 0.05 s, and
 *  the fastest its knee and its ankle may move then, m/s. Its knee bent some 23° (`LEG_REACH`),
 *  its knee moves 2.5 times as far as its ankle rises: lifted by sin²(π s), its ankle rises at
 *  some 0.6 m/s by then, its knee near 1.2 m/s with the swing's own way forward; a leg held near
 *  straight (0.999 of it) swings its knee eleven times as far, past 3 m/s. How much the knee's
 *  velocity, its hip's taken out, changes in the step's first frame, m/s: sin² lifts the ankle
 *  2 mm then, its knee some 0.2 m/s once its hold follows; sin(π s) lifts it 13 mm, 0.76 m/s,
 *  its knee some 0.9 (`ragdollStep.cpp` swingStep). */
const STEP_PUSH = 35
const STEP_START = frames(0.05)
const KNEE_FASTEST = 1.5
const KNEE_START = 0.45
const ANKLE_FASTEST = 2

test("its foot leaves the ground from rest: over a step's first 0.05 s its knee stays under 1.5 m/s, its ankle under 2, its knee never jerked", async () => {
  const { ragdoll, run } = await standing([0, 0, 0])
  const legs = calvesOf(ragdoll)
  const thighs = ([-1, 1] as const).map((side) => rankOf(ragdoll, 'thigh', side))
  const feet = stepsOf(ragdoll, solesHeight(ragdoll))
  const knees = [legs.map((k) => jointOf(ragdoll, k))],
    hips = [thighs.map((k) => jointOf(ragdoll, k))],
    ankles = [legs.map((k) => tipOf(ragdoll, k))]
  shove(ragdoll, FRONT, STEP_PUSH)
  run.run(WATCHED, (frame) => {
    feet.read(frame - SETTLE)
    knees.push(legs.map((k) => jointOf(ragdoll, k)))
    hips.push(thighs.map((k) => jointOf(ragdoll, k)))
    ankles.push(legs.map((k) => tipOf(ragdoll, k)))
  })
  const began = run.rose.get(S.stumbling)
  const [first] = feet.steps
  assert.ok(began !== undefined && first, `it stepped (${at(began)})`)
  const s = feet.soles.indexOf(first.sole),
    start = began - SETTLE
  const velocity = (points: Vector3[][], i: number) =>
    minus(points[i][s], points[i - 1][s]).multiplyScalar(1 / STEP)
  const bending = (i: number) => minus(velocity(knees, i), velocity(hips, i))
  let knee = 0,
    ankle = 0
  for (let i = Math.max(start, 1); i < start + STEP_START; i++) {
    knee = Math.max(knee, velocity(knees, i).length())
    ankle = Math.max(ankle, velocity(ankles, i).length())
  }
  const jerk = minus(bending(start), bending(start - 1)).length()
  const told = `its step began ${at(start)} after the shove: its knee ${n(knee)} m/s, its ankle ${n(ankle)} m/s at most; its knee's velocity from its hip changed by ${n(jerk)} m/s in the step's first frame`
  assert.ok(knee <= KNEE_FASTEST, told)
  assert.ok(ankle <= ANKLE_FASTEST, told)
  assert.ok(jerk <= KNEE_START, told)
})

/** How far its model is raised from the ground it stood on, m: its animation then holds its soles
 *  0.08 m over the ground where it held them 0.05 m; the shove that steps it, N·s; how far from
 *  the height it stood at a sole may stand after its steps, m. */
const RAISED = 0.03
const RAISED_PUSH = 40
const LANDS = 0.01

test('put back on its animation 3 cm higher and let go again, it reads anew how high its soles stand: its steps land as high', async () => {
  const { ragdoll, model, run } = await standing([0, 0, 0])
  ragdoll.mode = 'animated'
  model.position.y = RAISED
  run.run(10)
  ragdoll.mode = 'active'
  run.run(SETTLE)
  const legs = calvesOf(ragdoll)
  const stood = maxOf(legs.map((k) => lowestOf(ragdoll, k)))
  shove(ragdoll, FRONT, RAISED_PUSH)
  run.run(2 * WATCHED)
  const heights = legs.map((k) => lowestOf(ragdoll, k))
  const told = `its soles stood ${n(stood)} m over the ground, after its steps ${heights.map((h) => n(h)).join(', ')} m; stumbled ${at(run.rose.get(S.stumbling))}, lost ${at(run.rose.get(S.lost))}`
  assert.ok(run.rose.has(S.stumbling) && !run.rose.has(S.lost), `it stepped and stood: ${told}`)
  assert.ok(
    heights.every((h) => Math.abs(h - stood) <= LANDS),
    `its soles within ${LANDS} m of where they stood: ${told}`,
  )
})

/** On feet, an edge 0.3 m ahead of its ankles — 0.11 m past its toes —, shoved as one step catches
 *  on flat ground (`ragdollBehaviourFeet.test.ts`, 1.05 legs a second): its landing past the
 *  edge, drawn back before it. How high over the top a foot down stands at most, m; how far before
 *  the edge its toes come down at the least, a step taken to it, and past it at most, m. */
const FOOT_EDGE = -0.3
const FOOT_SPEED = 1.05
const ON_TOP = 0.01
const TOES_BEFORE = 0.05
const TOES_PAST = 0.02

test('on feet at an edge, a step held back there sets its whole foot on the top: no toes past the edge', async () => {
  const { ragdoll, run } = await standing([0, TOP, 0], platform(FOOT_EDGE), true)
  const feet = solesOf(ragdoll)
  const toes = [0, FOOT.radius - FOOT.ankle, -FOOT.toes]
  let past = -Infinity
  shove(ragdoll, FRONT, FOOT_SPEED * FOOTED.leg * massOf(ragdoll))
  run.run(2 * WATCHED, () => {
    if (run.has(S.lost)) return
    for (const k of feet)
      if (lowestOf(ragdoll, k) <= TOP + ON_TOP)
        past = Math.max(past, FOOT_EDGE - pointOf(ragdoll, k, toes).z)
  })
  const told = `toes down ${n(past)} m past the edge at most; teetered ${at(run.rose.get(S.teetering))}, lost ${at(run.rose.get(S.lost))}`
  assert.ok(run.rose.has(S.teetering), `it was held back at the edge: ${told}`)
  assert.ok(past >= -TOES_BEFORE, `a foot came down at the edge: ${told}`)
  assert.ok(past <= TOES_PAST, `no toes past the edge: ${told}`)
})

/** A shove its hips take with no step, N·s — under the one that steps it once (`STEPS_ONCE`) —;
 *  the least its trunk bends from where it stood as they take it, rad, and the most of that bend
 *  left once its capture point has stood within its feet 2 s. */
const HIPS_TAKE = 25
const BENDS = 0.03
const LEFT = 0.3

test('a shove its hips take with no step: its trunk bends over them, then straightens once its capture point is back within its feet', async () => {
  const { ragdoll, run } = await standing([0, 0, 0])
  const upright = trunkOf(ragdoll)
  const bend = () => angleOf(trunkOf(ragdoll), upright)
  shove(ragdoll, FRONT, HIPS_TAKE)
  let peak = 0
  run.run(frames(1), () => void (peak = Math.max(peak, bend())))
  run.run(frames(2))
  const [left, stepped] = [bend(), run.rose.get(S.stumbling)]
  assert.ok(stepped === undefined, `its hips took it, no step (stepped ${at(stepped)})`)
  assert.ok(peak >= BENDS, `its trunk bent ${n(peak)} rad as its hips took the shove`)
  assert.ok(left <= LEFT * peak, `${n(left)} rad of its ${n(peak)} rad bend left 3 s on`)
})
