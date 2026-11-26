// Where its planted soles slip, which way they slide, and what a sole set on two faces holds by
// (`ragdollReflexes.h` law 14, `ragdollGround.cpp` gripGround, restingSlope, meetGround,
// `ragdollStep.cpp` meetEnds), its slip unfelt as made (`slip.felt` 0). On an icy slope just past
// its soles' grip, the test humanoid left standing slides its soles down it; pushed up it on its
// pelvis gently enough that it leans into the push on its soles without a step — the ground's
// whole force on it within their grip, its weight alone past it —, its soles hold their place,
// neither down the slope nor back up it, and it stands all the while; there its soles are read
// only while it stands — before any step, stumble or fall —, from where they settled. Standing
// across a thin rail, its soles' casts meeting the rail's flank where a sole would rest on its
// crown, they stay where they stood, over its crown at the end and, at every frame, no lower
// under it than a landing sinks (`landingSink`). On feet, its heels on a kerb's top and its toes'
// round ends on a ramp rising before the kerb, steeper than their grip, its feet hold where they
// stand and it stands: on a kerb, and on a grate once the pad under its whole feet is taken away
// — both ends of each foot read anew, what it stood on under neither.
// Realism: a person on an icy slope leaning into a pull up it keeps its feet where they stand;
// across a pipe, a person's feet rest on its top; a person on a kerb, its toes against a steep bank
// rising before it, stands on the kerb; a person on a grate, a mat pulled from under its feet,
// stands on the grate. Lengths in metres, a frame one fixed step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HALF_PI } from '../../../../math/src/constants.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { cylinder } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  block,
  landingSink,
  lowestOf,
  made,
  tipOf,
  withPerson,
  type World,
} from './ragdollBehaviour.fixture.ts'
import { at, frames, n, reader } from './ragdollBehaviourBody.fixture.ts'
import { slope } from './ragdollBehaviourGround.fixture.ts'
import { ON_FEET } from './ragdollBehaviourShot.fixture.ts'
import { flatGap, solesOf } from './ragdollBehaviourStand.fixture.ts'
import { FOOT } from './ragdollFeet.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The ice's friction: its soles grip it by 0.115, the ice's and a sole's own 0.2 met as the world
 *  meets two bodies, their mean. */
const ICE = 0.03
/** The icy slope's rise ahead of it, radians: tan 0.12 = 0.121, just past the 0.115 its soles grip
 *  the ice by — its weight alone leans 0.054 m/s² past their grip along the slope. */
const RISE = 0.12
/** The push up the slope, a share of its weight on its pelvis (`act('force')`): leaning into it by
 *  as much of its centre's height, 3.3 cm for 1.1 m — within its calves' 5 cm round ends: it stands
 *  on its soles without a step —, its stance pushes it down the slope, and the ground's whole force
 *  on it leans within their grip on the ice, its weight alone past it. */
const UP_SLOPE = 0.03
/** How long it settles before its soles are read, s: its soles held 5 cm over the slope as its
 *  animation holds them, its stance settles over them and it leans into the push. */
const SETTLE = 0.5
/** How long its soles are read after, s. */
const READ = 3
/** How far a sole that holds may still go while it is read, m: on the slope down it, or back up it
 *  from the farthest down it came; across the rail and on the kerb, any way across up. */
const HELD = 0.01
/** How far down the icy slope its soles go at least, left standing on it, m: they slide. */
const SLID = 0.02
/** What it stands on its feet no more once one rises: a step, a stumble, a fall. */
const OFF_ITS_FEET = [S.stumbling, S.lost, S.fallen]

/** The humanoid made on the icy slope, active, pushed up it on its pelvis by `push` of its weight
 *  (none: left standing), settled `SETTLE` s, then read `READ` s while it stands — none of
 *  `OFF_ITS_FEET` risen since it was made —: the farthest its soles' ends went down the slope —
 *  toward its back, +z — from where they settled, the most one went back up it from the farthest
 *  down it had come, the frames it stood, and all that told. */
async function onIce(push: number) {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world, [0, slope(world, RISE, ICE), 0], { asset: withPerson })
  ragdoll.mode = 'active'
  // Up the slope: its front.
  const pelvis = ragdoll.asset.parts.findIndex((p) => p.role === 'pelvis')
  if (push > 0) ragdoll.act('force', { toward: { x: 0, y: 0, z: -1 }, value: push, part: pelvis })
  const run = reader(world, id)
  const standing = () => !OFF_ITS_FEET.some((bit) => run.rose.has(bit))
  run.run(frames(SETTLE))
  const soles = solesOf(ragdoll)
  const from = soles.map((k) => tipOf(ragdoll, k).z)
  const farthest = [...from]
  let [down, back, stood] = [0, 0, 0]
  run.run(frames(READ), () => {
    if (!standing()) return
    stood++
    for (let s = 0; s < soles.length; s++) {
      const z = tipOf(ragdoll, soles[s]).z
      farthest[s] = Math.max(farthest[s], z)
      down = Math.max(down, z - from[s])
      back = Math.max(back, farthest[s] - z)
    }
  })
  const risen = OFF_ITS_FEET.flatMap((bit) => run.rose.get(bit) ?? [])
  const off = risen.length > 0 ? at(minOf(risen)) : 'never'
  const told =
    `down ${n(down)} m, back up ${n(back)} m, standing ${at(stood)} of the ${READ} s read` +
    ` (off its feet ${off})`
  return { down, back, stood, told }
}

test('on an icy slope its soles slide down it; pushed up it, they hold their place', async () => {
  const [left, pushed] = [await onIce(0), await onIce(UP_SLOPE)]
  const told = `left standing ${left.told}; pushed up it ${pushed.told}`
  assert.ok(left.down > SLID, `its weight alone slid its soles down the icy slope: ${told}`)
  assert.ok(pushed.down < HELD, `leaning into the push, no sole went down the slope: ${told}`)
  assert.ok(pushed.back < HELD, `leaning into the push, no sole went back up: ${told}`)
  assert.ok(pushed.stood === frames(READ), `leaning into the push, it stood on its soles: ${told}`)
})

/** A rail's radius: a pipe lying across under its soles, thinner than they are round (its calves'
 *  ends, 0.05 m). */
const RAIL = 0.03
/** Its crown's height, m: the rail lies on the ground. */
const CROWN = 2 * RAIL
/** How far before its soles' ends the rail's crown runs: their casts meet its flank 37° off up —
 *  past the 24° the ground's grip holds (0.45: its 0.7 and the sole's 0.2) —, where a sole's round
 *  end rests on it 13° off up. */
const OFF_CROWN = 0.018
/** How long its soles are read from where they stand, s: across the rail, and on its feet. */
const STAND = 2

test('standing across a thin rail, its soles stay where they stand, over its crown', async () => {
  const world = await ragdollWorld()
  const rail = new Mesh(cylinder(RAIL, RAIL, 1), new Material('meshStandard'))
  // Lying across, along its right, on the ground.
  rail.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), HALF_PI)
  rail.position.set(0, RAIL, -OFF_CROWN)
  rail.physics = 'static'
  world.scene.add(rail)
  const { ragdoll, id } = made(world, [0, CROWN, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  const run = reader(world, id)
  // From where they stood made, before a step of its balance: a slide sets off at its first.
  const soles = solesOf(ragdoll)
  const from = soles.map((k) => tipOf(ragdoll, k))
  const lowest = () => minOf(soles.map((k) => lowestOf(ragdoll, k)))
  // Over the crown at every frame, but as deep into it as a landing goes (`landingSink`).
  const sunk = CROWN - landingSink(ragdoll, soles[0])
  let [moved, low] = [0, lowest()]
  run.run(frames(STAND), () => {
    moved = Math.max(moved, maxOf(soles.map((k, s) => flatGap(tipOf(ragdoll, k), from[s]))))
    low = Math.min(low, lowest())
  })
  const end = lowest()
  const told =
    `moved ${n(moved)} m, the lower ${n(low)} m up at its lowest and ${n(end)} m at the end` +
    ` (lost ${at(run.rose.get(S.lost))})`
  const over = moved < HELD && low > sunk && end > CROWN
  assert.ok(over, `its soles stayed over the rail's crown: ${told}`)
})

/** A kerb's top over the road, m. */
const KERB = 0.1
/** How far ahead of its ankles the kerb's top ends, m: past its feet's middles, short of their
 *  toes' round ends, whose casts meet the ramp alone. */
const KERB_FRONT = 0.11
/** The ramp's rise toward its front, radians: 40°, steeper than the 24° its soles grip it by
 *  (0.45: its 0.7 and theirs 0.2). */
const RAMP = 0.7
/** The ramp's thickness, and how far it runs along its face each way from where its toes' round
 *  ends touch it — up past their fronts, down past the kerb's front, into the kerb —, m. */
const [THICK, ALONG] = [0.04, 0.1]

/** Where the middle of the ramp before a kerb stands: a slab across, its face rising `RAMP`
 *  toward the body's front from within the kerb and touching each of its toes' round ends — its
 *  feet flat, their soles `sole` m up — where that end comes nearest it, a radius from its middle
 *  against the face's way out. */
function rampAt(sole: number) {
  const [r, sin, cos] = [FOOT.radius, Math.sin(RAMP), Math.cos(RAMP)]
  // Where its face touches an end, and its own middle half its thickness under that.
  const [y, z, half] = [sole + r - r * cos, -(FOOT.toes - r) - r * sin, THICK / 2]
  return [0, y - half * cos, z - half * sin] as const
}

/** The ramp before a kerb whose top is `sole` m up, a static slab of its own (`rampAt`). */
function ramp(world: World, sole: number) {
  const slab = block(world, [1, THICK, 2 * ALONG], rampAt(sole))
  slab.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), RAMP)
}

/** `ragdoll`'s feet over the next `STAND` s, `run` reading it since it was made: the farthest one
 *  goes across up from where it stands now, the frames it stands — none of `OFF_ITS_FEET` risen
 *  since it was made —, and all that told. */
function footing(ragdoll: Ragdoll, run: ReturnType<typeof reader>) {
  const standing = () => !OFF_ITS_FEET.some((bit) => run.rose.has(bit))
  const feet = solesOf(ragdoll)
  const from = feet.map((k) => tipOf(ragdoll, k))
  let [moved, stood] = [0, 0]
  run.run(frames(STAND), () => {
    if (!standing()) return
    stood++
    moved = Math.max(moved, maxOf(feet.map((k, s) => flatGap(tipOf(ragdoll, k), from[s]))))
  })
  const told = `moved ${n(moved)} m, standing ${at(stood)} of the ${STAND} s read`
  return { moved, stood, told }
}

test('heels on a kerb, toes on a ramp too steep for their grip: its feet hold', async (t) => {
  const world = await ragdollWorld()
  // Under its heels and its feet's middles, the kerb's top; past its front, under its toes' round
  // ends, the ramp alone.
  block(world, [1, KERB, 1], [0, KERB / 2, 0.5 - KERB_FRONT])
  ramp(world, KERB)
  const { ragdoll, id } = made(world, [0, KERB, 0], ON_FEET)
  ragdoll.mode = 'active'
  // From where they stood made, before a step of its balance: a slide sets off at its first.
  const feet = footing(ragdoll, reader(world, id))
  t.diagnostic(`its feet ${feet.told}`)
  // A bound on how far its feet settle: a foot thrown down the ramp meets the kerb, which stops
  // it — the step it then takes, not how far it went, tells the two apart (`stood`).
  const settled = `its feet went no farther than they settle, ${HELD} m: ${feet.told}`
  assert.ok(feet.moved < HELD, settled)
  assert.ok(feet.stood === frames(STAND), `it stood on its feet: ${feet.told}`)
})

/** The grate's friction: its soles grip it by 0.125, the grate's and a sole's own 0.2 met as the
 *  world meets two bodies, their mean — less than the 0.45 the pad gives, its 0.7 and theirs. */
const GRATE = 0.05
/** The pad under its whole feet on the grate: its thickness, how far its top stands over the
 *  grate's, and how far it runs along the body each way from its ankles — past its heels' and its
 *  toes' round ends —, m. */
const [PAD, OVER, PAD_RUN] = [0.01, 0.002, 0.25]
/** How long it stands on the pad before the pad is taken away, s: its stance settles on it. */
const ON_PAD = 0.5
/** How far a foot that holds on two faces may still go while it is read, m: less than half the
 *  span its ends are proved over (`step.groundSpan`, 1 cm on this body) — a sole that slips goes
 *  that half at least before what it stands on is read anew. */
const STILL = 0.004

test('its pad taken away, heels on a grate, toes on a steep ramp: its feet hold', async (t) => {
  const world = await ragdollWorld()
  // The grate under its heels and its feet's middles; past its front, under its toes' round ends,
  // the ramp; over both, under its whole feet, the pad.
  const grate = block(world, [1, KERB, 1], [0, KERB / 2, 0.5 - KERB_FRONT])
  grate.physics = { type: 'static', friction: GRATE }
  ramp(world, KERB)
  const pad = block(world, [1, PAD, 2 * PAD_RUN], [0, KERB + OVER - PAD / 2, 0])
  const { ragdoll, id } = made(world, [0, KERB + OVER, 0], ON_FEET)
  ragdoll.mode = 'active'
  const run = reader(world, id)
  run.run(frames(ON_PAD))
  // What stands still changes: both ends of each foot are read anew, the pad under neither.
  world.scene.remove(pad)
  const feet = footing(ragdoll, run)
  t.diagnostic(`its feet ${feet.told}`)
  assert.ok(feet.moved < STILL, `its feet held on the grate: ${feet.told}`)
  assert.ok(feet.stood === frames(STAND), `it stood on the grate: ${feet.told}`)
})
