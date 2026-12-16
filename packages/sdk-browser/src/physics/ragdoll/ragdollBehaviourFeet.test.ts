// The humanoid on real feet (`ragdollFeet.fixture.ts`, `ragdollReflexes.h` law 1): a body with
// feet balances on their footprints, heel to toes, plants each foot flat where it comes down and
// steps onto the ground found under its landing (`ragdollBalance.cpp` standsOn, footprint,
// plantFeet, aimLeg; `ragdollStep.cpp` onGround, swingStep). Realism: a person stands still on
// flat feet; a light shove is caught on the toes where a body standing on its shins' ends must
// step; a harder one is caught by one step, the foot set down flat and neither foot sliding, the
// other brought beside it after; a kerb
// is stepped down and up onto; pushed over, the feet end on the ground and never through it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  block,
  centreOf,
  FRONT,
  HUMANOID,
  lowestOf,
  made,
  minus,
  pointOf,
  STEP,
  type World,
} from './ragdollBehaviour.fixture.ts'
import { SETTLE } from './ragdollBehaviourBodies.fixture.ts'
import { at, frames, n, reader } from './ragdollBehaviourBody.fixture.ts'
import { flatGap, solesOf, stepsOf, tiltOf } from './ragdollBehaviourStand.fixture.ts'
import { ON_FEET, shod, standingBody } from './ragdollBehaviourShot.fixture.ts'
import { capsuleEnds } from './ragdollEdgeBody.fixture.ts'
import { FOOTED } from './ragdollFeet.fixture.ts'
import { shove } from './ragdollReflexes.fixture.ts'
import { closerOf } from './ragdollStumbleSteps.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { massOf } from './ragdollBehaviourObjects.fixture.ts'

/** Seconds it stands; seconds its feet are given to settle before they are read. */
const STAND = 3
const FLAT_FROM = 0.5
/** How far its pelvis may stand across the ground from its model's place once in its ready stance,
 *  m: its knees bent some 23° (`LEG_REACH`) put its thighs' and calves' centres some 4.5 cm ahead
 *  of the hip-to-ankle line, and the stance keeps its centre of mass where the animation's stands,
 *  its pelvis going back by their share of the mass over the rest's, some 1.7 to 1.9 cm (the
 *  module's masses, `partMasses`, the asset's own). How far it may wander from there standing
 *  still, m; how far from level a standing foot's long axis may lie, rad; how far from the ground
 *  its lowest point, m. */
const READY = 0.03
const WANDER = 0.02
const LEVEL = 0.1
const ON_GROUND = 0.01

/** The humanoid on its feet made at the origin of a world `scene` built first, active, stood
 *  `STAND` s, asserted still there: no step, no fall, its pelvis within `READY` of its model's
 *  place and `WANDER` of where it stands, its feet within `LEVEL` of level and `ON_GROUND` of the
 *  ground, from `FLAT_FROM` on; `name` what is told of the case. */
async function standsStill(name: string, scene?: (world: World) => void) {
  const world = await ragdollWorld()
  scene?.(world)
  const { ragdoll, model, id } = made(world, [0, 0, 0], { asset: shod, measures: FOOTED })
  ragdoll.mode = 'active'
  const run = reader(world, id)
  const feet = solesOf(ragdoll)
  // Where its pelvis stands from its ready stance on.
  const places: Vector3[] = []
  let tilt = 0,
    off = 0
  run.run(frames(STAND), (frame) => {
    if (frame * STEP < FLAT_FROM) return
    places.push(ragdoll.parts[0].position.clone())
    for (const k of feet) {
      tilt = Math.max(tilt, tiltOf(ragdoll, k))
      off = Math.max(off, Math.abs(lowestOf(ragdoll, k)))
    }
  })
  const aside = flatGap(places[0], model.position)
  const wander = maxOf(places.map((place) => flatGap(place, places[0])))
  const told = `${name}: its pelvis stood ${n(aside)} m from its model's place and wandered ${n(wander)} m from there; its feet ${n(tilt)} rad from level and ${n(off)} m from the ground at most; stumbled ${at(run.rose.get(S.stumbling))}, fell ${at(run.rose.get(S.fallen))}`
  assert.ok(!run.rose.has(S.stumbling), `no step: ${told}`)
  assert.ok(!run.rose.has(S.fallen), `no fall: ${told}`)
  assert.ok(aside <= READY, `its pelvis within ${READY} m of its model's place: ${told}`)
  assert.ok(wander <= WANDER, `its pelvis within ${WANDER} m of where it stands: ${told}`)
  assert.ok(tilt <= LEVEL, `its feet within ${LEVEL} rad of level: ${told}`)
  assert.ok(off <= ON_GROUND, `its feet within ${ON_GROUND} m of the ground: ${told}`)
}

test('on its feet, it stands 3 s still: no step, no fall, its pelvis within 2 cm of where it stands, both feet flat on the ground', async () => {
  await standsStill('bare ground')
})

/** A trigger zone about its feet and shins, m: a static sensor 1 m square and `ZONE` high, its
 *  bottom on the ground, over the casts its soles look for their ground from (a sole's end and its
 *  radius over it, 7 cm up), on a channel that stops a ragdoll's parts (`'solid'`). */
const ZONE = 0.4

// A sensor is no surface: nothing rests on it, nothing is stopped by it. Met by its soles' casts —
// at their start, inside it —, a foot coming down would be planted two of its radii over where it
// stands (`ragdollBalance.cpp` plantFeet) on a ground facing down, the sensor's nearest face, its
// underside: standing in the air, holding no lean.
test('on its feet inside a static sensor whose channel stops its parts, it stands 3 s still on the ground under it, as on bare ground', async () => {
  await standsStill('inside a sensor', (world) => {
    const volume = block(world, [1, ZONE, 1], [0, ZONE / 2, 0])
    volume.physics = { type: 'static', sensor: true, collision: { profile: 'solid' } }
  })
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
  const bare = await standingBody()
  const push = TOES_SPEED * HUMANOID.leg * massOf(bare.ragdoll)
  shove(bare.ragdoll, FRONT, push)
  bare.run.run(frames(1))
  assert.ok(bare.run.rose.has(S.stumbling), `${n(push)} N·s steps the humanoid with no feet`)
  const { ragdoll, run } = await standingBody(ON_FEET)
  const place = ragdoll.parts[0].position.clone()
  const away = () => flatGap(ragdoll.parts[0].position, place)
  shove(ragdoll, FRONT, push)
  let farthest = 0
  run.run(frames(BACK_TIME), () => {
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

/** The lowest point of each rounded end of part `k`'s capsule now (`capsuleEnds`), where it stands
 *  in the world (`point`) and as a point of the part (`local`, as `pointOf` reads one): a foot's
 *  toes and its heel. */
function endsOf(ragdoll: Ragdoll, k: number) {
  const { radius } = ragdoll.asset.parts[k]
  const { position, quaternion } = ragdoll.parts[k]
  const turn = quaternion.clone().invert()
  return capsuleEnds(ragdoll, k).map((point) => {
    point.y -= radius
    const local = minus(point, position).applyQuaternion(turn)
    return { point, local: [local.x, local.y, local.z] }
  })
}

/** How far across the ground each end of sole `k` of `ragdoll` slid over the frame just run: its
 *  lowest point at the frame before, `was` (`endsOf`), carried with the part to where it stands
 *  now, where it stood within `ON_GROUND` of the ground then and now — on it to the eye, as feet
 *  flat on the ground stand —; none higher. A heel or toes lifting as the foot rolls carry their
 *  low point only the radius times the turn, some 2 mm by the time they are that high. A foot
 *  turning on its toes or its heel slides none at that end; a flat foot turned about one end
 *  slides by the other. */
function slipsOf(ragdoll: Ragdoll, k: number, was: ReturnType<typeof endsOf>) {
  return was.map(({ point, local }) => {
    const now = pointOf(ragdoll, k, local)
    const on = Math.max(point.y, now.y) <= ON_GROUND
    return on ? new Vector3(now.x - point.x, 0, now.z - point.z) : new Vector3()
  })
}

test('shoved harder, it takes one step: the stepping foot lands flat, and no planted foot slides', async () => {
  const { ragdoll, run } = await standingBody(ON_FEET)
  const feet = stepsOf(ragdoll, 0)
  // What tells a step that closes its stance, made as it stands before the shove.
  const closer = closerOf(ragdoll, 0)
  const kept: { tilts: number[]; slips: Vector3[][] }[] = []
  let ends = feet.soles.map((k) => endsOf(ragdoll, k))
  shove(ragdoll, FRONT, STEP_SPEED * FOOTED.leg * massOf(ragdoll))
  run.run(frames(2), (frame) => {
    // Each step's frames are counted as `kept`'s indices, and as `closer`'s.
    feet.read(frame - SETTLE - 1)
    closer.read()
    kept.push({
      tilts: feet.soles.map((k) => tiltOf(ragdoll, k)),
      slips: feet.soles.map((k, j) => slipsOf(ragdoll, k, ends[j])),
    })
    ends = feet.soles.map((k) => endsOf(ragdoll, k))
  })
  const told = `${feet.steps.map((s) => `sole ${s.sole} up ${at(s.up)}, down ${at(s.down)}`).join('; ') || 'no step'}; lost ${at(run.rose.get(S.lost))}`
  assert.ok(!run.rose.has(S.lost), `its balance kept: ${told}`)
  // One step catches it; the foot it then bears least on may come beside it, its stance closed
  // (`closeStance`): the other sole, once the first is down — a step after the catch, none of it.
  const [step, closing, ...more] = feet.steps
  assert.ok(step, `it stepped: ${told}`)
  assert.ok(step.down !== undefined, `its foot came down: ${told}`)
  assert.ok(
    more.length === 0 && (!closing || (closing.sole !== step.sole && closing.up > step.down)),
    `one step, its stance closed after it at most: ${told}`,
  )
  // Its second step, if it takes one, brings the foot it left behind beside the other: it leaves
  // with its capture point held by its soles and its trunk, where a second catch leaves with it
  // past what they hold (`closerOf`). Read here, told with its slide, asserted after it.
  const off = closing ? closer.offAt(closing.up) : 0
  const point = `its capture point ${n(off)} m off its soles' ends, ${n(closer.holds)} held`
  const shut = closing
    ? `its second step ${off <= closer.holds ? 'closed' : 'did not close'} its stance, ${point}`
    : 'no second step'
  const s = feet.soles.indexOf(step.sole)
  const landing = kept.slice(step.down, step.down + frames(LANDING) + 1)
  const tilt = maxOf(landing.map((frame) => frame.tilts[s]))
  assert.ok(tilt <= LANDS_FLAT, `it landed within ${LANDS_FLAT} rad of level (${n(tilt)}): ${told}`)
  // A sole slides where the end it stands on moves along the ground (`slipsOf`): the foot that
  // closes the stance, turned onto its toes as the body goes on over the other, and the stepping
  // foot, laid flat from its heel, turn on that end and slide none; a sole more than `ON_GROUND`
  // up slides none. Read at its middle till its lowest point was `LIFT` up, the foot left behind
  // was told 4.3 cm slid; at the point it touched the ground at, 2.4 cm, its toes dragged back as
  // it turned about its ankle. How far its slips over those frames carried it from where the step
  // came down, at most.
  const planted = kept.slice(step.down + 1, step.down + frames(PLANTED) + 1)
  const slid = feet.soles.map((_, j) =>
    maxOf(
      [0, 1].map((e) => {
        const way = new Vector3()
        return maxOf(planted.map((frame) => way.add(frame.slips[j][e]).length()))
      }),
    ),
  )
  assert.ok(
    maxOf(slid) <= SLIDE,
    `its feet slid ${slid.map((d) => n(d)).join(', ')} m over ${PLANTED} s after it landed: ${told}; ${shut}`,
  )
  if (closing) assert.ok(off <= closer.holds, `its second step closed its stance: ${shut}; ${told}`)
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
    const { ragdoll, run } = await standingBody({ ...ON_FEET, at: [0, from, 0], scene: kerb })
    const feet = stepsOf(ragdoll, from)
    shove(ragdoll, FRONT, STEP_SPEED * FOOTED.leg * massOf(ragdoll))
    run.run(frames(KERB_RUN), (frame) => feet.read(frame))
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
/** How far a foot's lowest point may lie from the ground at rest, either way, and still be on it,
 *  m: past it, lifted onto something or sunk through. A part at rest sinks up to the penetration
 *  slop (`DEFAULT_PENETRATION_SLOP`, 5 mm) in what bears it, well within. */
const FEET_DOWN = 0.03
/** How deep under the ground any part may go over the whole fall, m: the 5 mm a part rests sunk and
 *  the give of its landing — which its contact then pushes back out — at the speed a body falls
 *  from standing, a few centimetres at most; deeper, the part went through the ground. */
const UNDER = 0.03

test('pushed over forward, bracing, it falls and rests with its feet on the ground, no part ever 3 cm under it', async () => {
  const { ragdoll, run } = await standingBody({ ...ON_FEET, reflexes: { brace: 1 } })
  shove(ragdoll, FRONT, OVER)
  let deepest = Infinity
  run.run(frames(FALL_RUN), () => {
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
