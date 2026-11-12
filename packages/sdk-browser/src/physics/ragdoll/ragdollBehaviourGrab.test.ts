// Grab (`grab`, `release`, GRIPPING; `ragdollReflexes.h` law 10, `ragdollGrab.cpp`): standing, the
// hands reach a bar overhead, lay their ends on it and grip it; the ground taken away, the body
// hangs from it, pulls up by its `pull`, and lets go past its grip's strength or when released.
// Realism: a hand rests on a bar, never in it; a 68 kg person (670 N) hangs at arm's length under
// a bar, swinging no wider than let go; two hands of 250 N cannot hold that, of 500 N they can, one
// alone cannot; a point out of reach is reached for, never pulled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { GRAVITY_PRESETS } from '../../../../sdk-core/src/physics/options.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { RagdollTuningPatch } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  angleOf,
  block,
  centreOf,
  HUMANOID,
  made,
  minus,
  personJoints,
  STEP,
  tipOf,
  tune,
} from './ragdollBehaviour.fixture.ts'
import {
  at,
  jointOf,
  massCentreOf,
  n,
  rankOf,
  reader,
  tuned,
} from './ragdollBehaviourBody.fixture.ts'
import { capOf, LANDS, offBar, offEnd, sweepTime, TOUCH } from './ragdollGrip.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** The bar: across the body, 0.35 m above its shoulders and 0.25 m ahead of them — 0.43 m from
 *  each, within its 0.53 m arm —, 3 cm thick. */
const BAR = new Vector3(0, 1.9, -0.25)
const THICK = 0.03
/** How far a hand's end laid on the bar stands from its line beyond its radius, metres: on a face
 *  half the bar, at an edge half its diagonal, held off by the module's touch at most; and how much
 *  further its grip gives as the body drops onto it and swings. */
const ON_BAR = (THICK / 2) * Math.SQRT2 + TOUCH
const GIVE = 0.02
/** A spread of two hands on one point, arms, past their ends' width: this body's forearms end in
 *  caps of 4 cm radius, which lie side by side 8 cm apart wherever each was asked closer — past its
 *  grab.apart of 6.4 cm. And a grab.near that keeps a gripping hand's grip asked half that spread
 *  aside (`setGrab`). */
const SPREAD = 0.3
const KEEPS = 0.2
/** Frames it stands first, then reaches; seconds it hangs. */
const SETTLE = 30
const REACH = 60
const HANG = 3
/** The trunk from the pelvis's joint to the shoulders' (`ragdoll.fixture.ts` BONES), m. */
const TRUNK = 0.55

/**
 * The humanoid standing, balance on, `tuning` over its own, grabbing `point` (the bar's middle by
 * default) with `hands` at `strength` and `pull` — the hands `then` too once it grips, by a command
 * of their own —, `REACH` frames; then, if `hang`, its ground taken away and `HANG` s run,
 * `released` frames in when given: frame by frame its forearms' ends' distances from the bar's line
 * and from each other, its pelvis's and chest's places, its centre of mass, and its tips' distance
 * from its shoulders and angle to the point; its ragdoll and forearms; its status's rises and
 * falls; the frame the ground went; its centre of mass as the grab was asked; its weight, N.
 */
async function grabbing(
  options: {
    hands?: -1 | 0 | 1
    then?: -1 | 0 | 1
    strength?: number
    pull?: number
    point?: Vector3
    tuning?: RagdollTuningPatch
  } = {},
  hang = true,
  released = -1,
) {
  const { hands = 0, then, strength = 0, pull = 0, point = BAR, tuning } = options
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world, [0, 0, 0], { asset: personJoints })
  if (tuning) tune(world, id, tuning)
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  const run = reader(world, id)
  run.run(SETTLE)
  block(world, [1.2, THICK, THICK], BAR.toArray())
  const stood = massCentreOf(ragdoll)
  const lowers = [rankOf(ragdoll, 'lowerArm', -1), rankOf(ragdoll, 'lowerArm', 1)]
  const uppers = [rankOf(ragdoll, 'upperArm', -1), rankOf(ragdoll, 'upperArm', 1)]
  const chest = rankOf(ragdoll, 'chest')
  ragdoll.grab(point, { hands, strength, pull })
  if (then !== undefined) {
    for (let f = 0; f < REACH && !run.has(S.gripping); f++) run.run(1)
    ragdoll.grab(point, { hands: then, strength, pull })
  }
  const frames: {
    bar: number[]
    apart: number
    pelvis: Vector3
    chest: Vector3
    centre: Vector3
    out: number[]
    toward: number[]
  }[] = []
  const sample = () => {
    const tips = lowers.map((k) => tipOf(ragdoll, k))
    const shoulders = uppers.map((k) => jointOf(ragdoll, k))
    frames.push({
      bar: lowers.map((k) => offBar(ragdoll, k, BAR)),
      apart: capOf(ragdoll, lowers[0]).distanceTo(capOf(ragdoll, lowers[1])),
      pelvis: ragdoll.parts[0].position.clone(),
      chest: centreOf(ragdoll, chest),
      centre: massCentreOf(ragdoll),
      out: tips.map((tip, s) => tip.distanceTo(shoulders[s])),
      toward: tips.map((tip, s) => angleOf(minus(tip, shoulders[s]), minus(point, shoulders[s]))),
    })
  }
  run.run(REACH, sample)
  const dropped = frames.length
  if (hang) {
    const ground = world.scene.children.find((c) => c instanceof Mesh && c.position.y === -0.5)!
    world.scene.remove(ground)
    world.touch()
    run.run(Math.round(HANG / STEP), (frame) => {
      if (frame - SETTLE - REACH === released) ragdoll.release()
      sample()
    })
  }
  // Its weight, N: evening its parts' masses keeps their total.
  const weight =
    ragdoll.asset.parts.reduce((sum, part) => sum + part.mass, 0) * GRAVITY_PRESETS.earth
  return { frames, ragdoll, lowers, run, dropped, stood, weight }
}

/** `frame` of a reader counted from the start of what `grabbing` samples. */
const sampled = (frame: number | undefined) => (frame === undefined ? undefined : frame - SETTLE)

// An arm swings to a bar at an arm's speed: there in a frame, it would strike what it reaches for.
test('a bar 0.43 m from the shoulders: each end laid on it once its arm has swept there, 0.35 s after at most, gripping then', async () => {
  const { frames, run } = await grabbing({}, false)
  const sweeps = [0, 1].map((s) => sweepTime(frames[0].toward[s]))
  for (const [s, sweep] of sweeps.entries()) {
    const on = (frames.findIndex((frame) => frame.bar[s] <= ON_BAR) + 1) * STEP
    assert.ok(
      on >= sweep && on <= sweep + LANDS,
      `an end came within ${n(ON_BAR)} m of the bar's line ${n(on)} s on (none: 0), its sweep ${n(sweep)} s`,
    )
  }
  const gripped = sampled(run.rose.get(S.gripping))
  const by = Math.round((maxOf(sweeps) + LANDS) / STEP)
  assert.ok(gripped !== undefined && gripped <= by, `gripping from ${at(gripped)}`)
})

// It swings as a pendulum let go from where it stood, which gains no swing: no wider than its
// pelvis stood from under the bar as the ground went, but for the grip on the bar's face, not its
// line — half the bar and the grip's 2 cm give. Its ends hang from the grips on the bar's face.
test('the ground taken away, it hangs: ends on the bar, its pelvis an arm and a trunk below, swinging no wider than it stood', async () => {
  const { frames, run, dropped } = await grabbing()
  const hanging = frames.slice(dropped)
  assert.ok(!run.fell.has(S.gripping), `it let go at ${at(sampled(run.fell.get(S.gripping)))}`)
  for (const frame of hanging.slice(0, Math.round(2 / STEP)))
    for (const gap of frame.bar)
      assert.ok(gap <= ON_BAR + GIVE, `an end ${n(gap)} m off the bar's line while it hangs`)
  const end = hanging[hanging.length - 1]
  const below = BAR.y - end.pelvis.y,
    asked = HUMANOID.arm + TRUNK
  assert.ok(
    Math.abs(below - asked) <= 0.15,
    `its pelvis ${n(below)} m below the bar, ${n(asked)} ±0.15 asked`,
  )
  const fromBar = (frame: (typeof frames)[number]) =>
    Math.hypot(frame.pelvis.x - BAR.x, frame.pelvis.z - BAR.z)
  const stood = fromBar(frames[dropped - 1])
  const swing = maxOf(hanging.slice(Math.round(2 / STEP)).map(fromBar))
  assert.ok(
    swing <= stood + GIVE + THICK / 2,
    `after 2 s its pelvis swings ${n(swing)} m from under the bar, ${n(stood)} as the ground went`,
  )
})

test('a full pull raises its chest at least 0.12 m toward the bar over none', async () => {
  const chests = []
  for (const pull of [0, 1]) {
    const { frames } = await grabbing({ pull })
    chests.push(frames[frames.length - 1].chest.y)
  }
  const raised = chests[1] - chests[0]
  assert.ok(
    raised >= 0.12,
    `pull 1 holds its chest ${n(raised)} m higher than pull 0 (${chests.map((y) => n(y)).join(', ')} m)`,
  )
})

// A grip feels its pull over the body's reaction time (`body.reaction`, a first-order lag): a hand
// bearing `load` N of its weight feels `strength` after −reaction·ln(1 − strength / load) s; and
// the arm, bent standing — the bar 0.43 m from the shoulder, the arm 0.53 m — bears nothing till
// the shoulder has fallen the 0.1 m between, 0.14 s after the ground went, 0.08 s after its pelvis
// sank 2 cm.
const BEARS_AFTER = 0.08
const feels = (strength: number, load: number) =>
  -tuned('body.reaction') * Math.log(1 - strength / load) + BEARS_AFTER

test("its grip's strength: two hands of 250 N let its 670 N go, two of 500 N hold it, one of 500 N does not", async () => {
  for (const [hands, strength, holds] of [
    [0, 250, false],
    [0, 500, true],
    [1, 500, false],
  ] as const) {
    const { frames, run, dropped, weight } = await grabbing({ hands, strength })
    // It hangs from the frame its pelvis has sunk 2 cm under its grip.
    const sunk = frames.findIndex(
      (frame, f) => f >= dropped && frame.pelvis.y < frames[dropped - 1].pelvis.y - 0.02,
    )
    const opened = sampled(run.fell.get(S.gripping))
    const told = `${hands ? 'one hand' : 'two hands'} of ${strength} N: gripping from ${at(sampled(run.rose.get(S.gripping)))}, hanging from ${at(sunk + 1)}, open at ${at(opened)}`
    assert.ok(run.rose.has(S.gripping), told)
    if (holds) assert.ok(opened === undefined, told)
    else {
      const felt = feels(strength, hands ? weight : weight / 2)
      assert.ok(
        opened !== undefined && opened - (sunk + 1) <= Math.ceil(felt / STEP),
        `${told}, ${n(felt)} s felt`,
      )
    }
  }
})

test('released while it hangs, its grip opens at once', async () => {
  const release = 60
  const { run, dropped } = await grabbing({}, true, release)
  const opened = sampled(run.fell.get(S.gripping))
  const after = opened === undefined ? 'never' : `${opened - dropped - release} frames after`
  assert.ok(
    opened !== undefined && opened - dropped - release <= 2,
    `released at frame ${release} of its hang, open ${after}`,
  )
})

// Not dragged: its centre of mass stays over its feet and no step is taken. Its pelvis does move:
// the arm swung ahead shifts the hips the other way, as a person's do — the more for this body's
// arms, evened to 10.3 kg each (`ragdollReflexes.fixture.ts` evenedMasses).
test('a point out of reach (grab.reach arms + 0.3 m): the arm stretches toward it, no grip, the body not dragged', async () => {
  const far = tuned('grab.reach') * HUMANOID.arm + 0.3
  const point = new Vector3(0.18, 1.55, -far)
  const { frames, run, stood } = await grabbing({ hands: 1, point }, false)
  const end = frames[frames.length - 1]
  assert.ok(end.out[1] >= 0.85 * HUMANOID.arm, `its tip ${n(end.out[1])} m from the shoulder`)
  assert.ok(end.toward[1] <= 0.25, `its arm ${n(end.toward[1])} rad off the point`)
  assert.ok(!run.rose.has(S.gripping), `it gripped at ${at(sampled(run.rose.get(S.gripping)))}`)
  const drift = frames.reduce(
    (m, frame) => Math.max(m, Math.hypot(frame.centre.x - stood.x, frame.centre.z - stood.z)),
    0,
  )
  assert.ok(drift <= 0.03, `its centre of mass moved ${n(drift)} m across up`)
  assert.ok(!run.rose.has(S.stumbling), `it stepped at ${at(sampled(run.rose.get(S.stumbling)))}`)
})

// Each end lies where its way from its shoulder meets the bar's face: 4 % of the way out past its
// point, under a centimetre.
test('two hands on one point grip grab.apart apart: their ends that far apart on the bar', async () => {
  const { frames, run } = await grabbing({ tuning: { grab: { apart: SPREAD } } }, false)
  const apart = SPREAD * HUMANOID.arm
  const gap = frames[frames.length - 1].apart
  assert.ok(run.rose.has(S.gripping), 'it gripped')
  assert.ok(Math.abs(gap - apart) <= 0.02, `its ends ${n(gap)} m apart, ${n(apart)} ±0.02 asked`)
})

// The hand that comes second takes its place beside the first, never on it: two hands closed on
// one point would close on each other — asked alone, or with the first, which keeps its grip.
// Each end lies on the bar's face at its place.
test('two hands on one point, the right first, then the left alone or both once it grips: the right on the point, the left grab.apart to its left', async () => {
  const apart = SPREAD * HUMANOID.arm
  const places = [BAR.clone().add(new Vector3(-apart, 0, 0)), BAR]
  const tuning = { grab: { apart: SPREAD, near: KEEPS } }
  for (const then of [-1, 0] as const) {
    const { ragdoll, lowers, run } = await grabbing({ hands: 1, then, tuning }, false)
    const off = lowers.map((k, s) => offEnd(ragdoll, k, places[s]))
    const told = `${then ? 'the left' : 'both'} asked: its ends ${off.map((d) => n(d)).join(', ')} m from their places`
    assert.ok(run.rose.has(S.gripping), `${told}, never gripping`)
    assert.ok(maxOf(off) <= ON_BAR, told)
  }
})
