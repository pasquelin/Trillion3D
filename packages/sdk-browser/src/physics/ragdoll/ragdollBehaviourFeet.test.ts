// The humanoid on real feet (`ragdollFeet.fixture.ts`, `ragdollReflexes.h` law 1): a body with
// feet balances on their footprints, heel to toes, plants each foot flat where it comes down and
// steps onto the ground found under its landing (`ragdollBalance.cpp` standsOn, footprint,
// plantFeet, aimLeg; `ragdollStep.cpp` onGround, swingStep). Realism: a person stands still on
// flat feet; a light shove is caught on the toes where a body standing on its shins' ends must
// step; a harder one is caught by one step, the foot set down flat and neither foot sliding; a kerb
// is stepped down and up onto; pushed over, the feet end on the ground and never through it.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  block,
  centreOf,
  FRONT,
  HUMANOID,
  lowestOf,
  made,
  personJoints,
  STEP,
  type World,
} from './ragdollBehaviour.fixture.ts'
import { at, n, reader } from './ragdollBehaviourBody.fixture.ts'
import { flatGap, massOf, solesOf, stepsOf, tiltOf } from './ragdollBehaviourStand.fixture.ts'
import { FOOTED, withFeet } from './ragdollFeet.fixture.ts'
import type { RagdollReflexes } from './ragdollTypes.ts'
import { shove } from './ragdollReflexes.fixture.ts'

/** The humanoid on feet, with a person's joints. */
const shod = (asset: RagdollAsset) => withFeet(personJoints(asset))
/** Frames it settles before anything is asked of it. */
const SETTLE = 30
const max = (values: readonly number[]) => values.reduce((m, v) => Math.max(m, v), -Infinity)

/**
 * The humanoid with its soles `at`, on feet (`shod`, tuned for `FOOTED`) or on its calves' ends
 * (`personJoints`, tuned for `HUMANOID`), in a world `scene` builds first, active with `reflexes`
 * over the defaults, its get-up off, settled `SETTLE` frames.
 */
async function standing(
  feet: boolean,
  at: readonly number[] = [0, 0, 0],
  scene?: (world: World) => void,
  reflexes: Partial<RagdollReflexes> = {},
) {
  const world = await ragdollWorld()
  scene?.(world)
  const { ragdoll, id } = made(
    world,
    at,
    feet ? { asset: shod, measures: FOOTED } : { asset: personJoints },
  )
  ragdoll.reflexes = { getUp: 0, ...reflexes }
  ragdoll.mode = 'active'
  const run = reader(world, id)
  run.run(SETTLE)
  return { ragdoll, run }
}

/** Seconds it stands; seconds its feet are given to settle before they are read. */
const STAND = 3
const FLAT_FROM = 0.5
/** How far its pelvis may stand across the ground from its model's place once in its ready stance,
 *  m: its knees bent some 23° (`LEG_REACH`) put its thighs' and calves' centres some 4.5 cm ahead
 *  of the hip-to-ankle line, and the stance keeps its centre of mass where the animation's stands,
 *  its pelvis going back by their share of the mass over the rest's, some 1.7 to 1.9 cm (the
 *  module's evened masses, the asset's own). How far it may wander from there standing still, m;
 *  how far from level a standing foot's long axis may lie, rad; how far from the ground its
 *  lowest point, m. */
const READY = 0.03
const WANDER = 0.02
const LEVEL = 0.1
const ON_GROUND = 0.01

test('on its feet, it stands 3 s still: no step, no fall, its pelvis within 2 cm of where it stands, both feet flat on the ground', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model, id } = made(world, [0, 0, 0], { asset: shod, measures: FOOTED })
  ragdoll.mode = 'active'
  const run = reader(world, id)
  const feet = solesOf(ragdoll)
  // Where its pelvis stands from its ready stance on.
  const places: Vector3[] = []
  let tilt = 0,
    off = 0
  run.run(Math.round(STAND / STEP), (frame) => {
    if (frame * STEP < FLAT_FROM) return
    places.push(ragdoll.parts[0].position.clone())
    for (const k of feet) {
      tilt = Math.max(tilt, tiltOf(ragdoll, k))
      off = Math.max(off, Math.abs(lowestOf(ragdoll, k)))
    }
  })
  const aside = flatGap(places[0], model.position)
  const wander = max(places.map((place) => flatGap(place, places[0])))
  const told = `its pelvis stood ${n(aside)} m from its model's place and wandered ${n(wander)} m from there; its feet ${n(tilt)} rad from level and ${n(off)} m from the ground at most; stumbled ${at(run.rose.get(S.stumbling))}, fell ${at(run.rose.get(S.fallen))}`
  assert.ok(!run.rose.has(S.stumbling), `no step: ${told}`)
  assert.ok(!run.rose.has(S.fallen), `no fall: ${told}`)
  assert.ok(aside <= READY, `its pelvis within ${READY} m of its model's place: ${told}`)
  assert.ok(wander <= WANDER, `its pelvis within ${WANDER} m of where it stands: ${told}`)
  assert.ok(tilt <= LEVEL, `its feet within ${LEVEL} rad of level: ${told}`)
  assert.ok(off <= ON_GROUND, `its feet within ${ON_GROUND} m of the ground: ${told}`)
})

/** The shove the toes catch, in legs a second of the footless humanoid's leg and mass
 *  (`ragdollPerform.ts` pushOf): 0.55 × 0.9 m × 68.4 kg, some 34 N·s. Its capture point jumps
 *  J / (M ω), some 0.16 m, ahead (ω ≈ 3 rad/s: its centre some 1.05 to 1.1 m over its soles as Jolt
 *  weighs its parts) — past what the footless one holds on its calves' ends, their 0.05 m radius
 *  and the hips' 0.04 m; short of what the footed one holds on its toes, 0.19 m ahead of its ankles
 *  and the hips' 0.04 m, a step only past 0.24 m. */
const TOES_SPEED = 0.55
/** How near its place its pelvis comes back, m, within how long, s. */
const BACK = 0.03
const BACK_TIME = 2

test("a shove that steps the humanoid on its shins' ends is caught on the toes of the one on feet: no step, back in place within 2 s", async () => {
  const bare = await standing(false)
  const push = TOES_SPEED * HUMANOID.leg * massOf(bare.ragdoll)
  shove(bare.ragdoll, FRONT, push)
  bare.run.run(Math.round(1 / STEP))
  assert.ok(bare.run.rose.has(S.stumbling), `${n(push)} N·s steps the humanoid with no feet`)
  const { ragdoll, run } = await standing(true)
  const place = ragdoll.parts[0].position.clone()
  const away = () => flatGap(ragdoll.parts[0].position, place)
  shove(ragdoll, FRONT, push)
  let farthest = 0
  run.run(Math.round(BACK_TIME / STEP), () => {
    farthest = Math.max(farthest, away())
  })
  const back = away()
  const told = `${n(push)} N·s: its pelvis went ${n(farthest)} m, ended ${n(back)} m from its place; stumbled ${at(run.rose.get(S.stumbling))}`
  assert.ok(!run.rose.has(S.stumbling), `no step on feet: ${told}`)
  assert.ok(back <= BACK, `back within ${BACK} m of its place in ${BACK_TIME} s: ${told}`)
})

/** The harder shove, in legs a second of the footed humanoid's leg and mass: 1.05 × 0.95 m ×
 *  70.4 kg, some 70 N·s — its capture point some 0.33 m ahead, past its toes' 0.24 m, caught
 *  by the one step whose landing follows it. */
const STEP_SPEED = 1.05
/** How far from level the stepping foot may lie, rad, over how long after it touches, s; how far a
 *  foot may slide across the ground, m, over how long after the landing, s. */
const LANDS_FLAT = 0.2
const LANDING = 0.1
const SLIDE = 0.01
const PLANTED = 0.5

test('shoved harder, it takes one step: the stepping foot lands flat, and no planted foot slides', async () => {
  const { ragdoll, run } = await standing(true)
  const feet = stepsOf(ragdoll, 0)
  const frames: { tilts: number[]; places: Vector3[] }[] = []
  shove(ragdoll, FRONT, STEP_SPEED * FOOTED.leg * massOf(ragdoll))
  run.run(Math.round(2 / STEP), (frame) => {
    // Each step's frames are counted as `frames`' indices.
    feet.read(frame - SETTLE - 1)
    frames.push({
      tilts: feet.soles.map((k) => tiltOf(ragdoll, k)),
      places: feet.soles.map((k) => centreOf(ragdoll, k)),
    })
  })
  const told = `${feet.steps.map((s) => `sole ${s.sole} up ${at(s.up)}, down ${at(s.down)}`).join('; ') || 'no step'}; lost ${at(run.rose.get(S.lost))}`
  assert.ok(!run.rose.has(S.lost), `its balance kept: ${told}`)
  assert.equal(feet.steps.length, 1, `one step: ${told}`)
  const [step] = feet.steps
  assert.ok(step.down !== undefined, `its foot came down: ${told}`)
  const s = feet.soles.indexOf(step.sole)
  const landing = frames.slice(step.down, step.down + Math.round(LANDING / STEP) + 1)
  const tilt = max(landing.map((frame) => frame.tilts[s]))
  assert.ok(tilt <= LANDS_FLAT, `it landed within ${LANDS_FLAT} rad of level (${n(tilt)}): ${told}`)
  const planted = frames.slice(step.down, step.down + Math.round(PLANTED / STEP) + 1)
  const slid = feet.soles.map((_, j) =>
    max(planted.map((frame) => flatGap(frame.places[j], planted[0].places[j]))),
  )
  assert.ok(
    max(slid) <= SLIDE,
    `its feet slid ${slid.map((d) => n(d)).join(', ')} m over ${PLANTED} s after it landed: ${told}`,
  )
})

/** A kerb's height, m, and its edge ahead of the ankles: 6 cm past the toes. */
const KERB = 0.1
const KERB_EDGE = -0.25
/** How near the ground it steps onto the stepping foot's lowest point ends, m; seconds run. */
const ON_KERB = 0.02
const KERB_RUN = 2

test('shoved at a kerb, it steps down it and up one: the stepping foot ends on the ground it stepped onto, its balance kept', async () => {
  for (const down of [true, false]) {
    const [from, to] = down ? [KERB, 0] : [0, KERB]
    // Down: the ground it stands on is the kerb. Up: the kerb is ahead.
    const kerb = (world: World) =>
      void block(world, [4, KERB, 4], [0, KERB / 2, down ? KERB_EDGE + 2 : KERB_EDGE - 2])
    const { ragdoll, run } = await standing(true, [0, from, 0], kerb)
    const feet = stepsOf(ragdoll, from)
    shove(ragdoll, FRONT, STEP_SPEED * FOOTED.leg * massOf(ragdoll))
    run.run(Math.round(KERB_RUN / STEP), (frame) => feet.read(frame))
    const name = down ? 'down' : 'up'
    const [step] = feet.steps
    assert.ok(step, `${name}: it stepped (lost ${at(run.rose.get(S.lost))})`)
    const place = centreOf(ragdoll, step.sole),
      low = lowestOf(ragdoll, step.sole)
    const told = `${name}: its stepping foot's middle at z ${n(place.z)}, its lowest point ${n(low)} m, the ground there ${to} m; lost ${at(run.rose.get(S.lost))}`
    assert.ok(!run.rose.has(S.lost), `its balance kept: ${told}`)
    assert.ok(place.z < KERB_EDGE, `it stepped past the kerb's edge at ${KERB_EDGE}: ${told}`)
    assert.ok(Math.abs(low - to) <= ON_KERB, `its foot on the ground it stepped onto: ${told}`)
  }
})

/** The shove that loses its balance forward, N·s (`ragdollBalance.test.ts`), and the seconds it is
 *  given to fall, writhe and rest. */
const OVER = 180
const FALL_RUN = 6
/** How near the ground its feet lie at rest, m; how deep under the ground any part may go, m:
 *  bodies rest up to 0.02 m into each other (Jolt's penetration slop, the engine's own), and a
 *  landing goes a little deeper before it is pushed back. */
const FEET_DOWN = 0.03
const UNDER = 0.03

test('pushed over forward, bracing, it falls and rests with its feet on the ground, no part ever 3 cm under it', async () => {
  const { ragdoll, run } = await standing(true, [0, 0, 0], undefined, { brace: 1 })
  shove(ragdoll, FRONT, OVER)
  let deepest = Infinity
  run.run(Math.round(FALL_RUN / STEP), () => {
    for (let k = 0; k < ragdoll.parts.length; k++) deepest = Math.min(deepest, lowestOf(ragdoll, k))
  })
  const feet = solesOf(ragdoll).map((k) => lowestOf(ragdoll, k))
  const told = `fell ${at(run.rose.get(S.fallen))}, rested ${at(run.rose.get(S.rested))}; its feet ${feet.map((h) => n(h)).join(', ')} m over the ground; its deepest part ${n(deepest)} m`
  assert.ok(run.rose.has(S.fallen), `it fell: ${told}`)
  assert.ok(run.rose.has(S.rested), `it came to rest: ${told}`)
  assert.ok(
    feet.every((h) => Math.abs(h) <= FEET_DOWN),
    `its feet on the ground: ${told}`,
  )
  assert.ok(deepest >= -UNDER, `no part more than ${UNDER} m under the ground: ${told}`)
})
