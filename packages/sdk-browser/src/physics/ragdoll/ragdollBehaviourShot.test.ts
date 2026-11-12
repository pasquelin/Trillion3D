// A shot (`ragdollReflexes.h` law 11, `ragdollShot.cpp`): the bullet's push, then the jerk of the
// struck joints and the turn a hit off the body's axis gives it. Realism: a bullet is a 3 to 8
// N·s push and no more — the body's reactions are its own muscles, adding no momentum —; the
// struck limb twitches at once and is back within a fraction of a second, the joint above it
// kicked the other way; feet on the ground, a hit on a shoulder turns the body toward the push —
// its legs give the turn — and a hit through its middle does not; in the air the bullet's own
// push is all that turns it.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import {
  centreOf,
  cross,
  dot,
  minus,
  personJoints,
  pointOf,
  STEP,
  tipOf,
  UP,
} from './ragdollBehaviour.fixture.ts'
import {
  at,
  jointOf,
  massCentreOf,
  n,
  rankOf,
  tuned,
  twitchOf,
  wrap,
  yawOf,
} from './ragdollBehaviourBody.fixture.ts'
import {
  after,
  BULLET,
  DEFAULT_REACTIONS,
  digestOver,
  fire,
  shotBody,
  type ShotBody,
} from './ragdollBehaviourShot.fixture.ts'
import { evenedMasses } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** Points struck, in their part's bone frame: the chest's front, the right upper arm's front. */
const CHEST_FRONT = [0, 0.15, -0.13]
const ARM_FRONT = [0.14, 0, -0.05]
/** A bullet from in front: travelling back along `z`. */
const FROM_FRONT = [0, 0, BULLET]
const G = new Vector3(0, -9.81, 0)

test("a bare shot — every reaction 0, the arms the animation's — is a plain hit: the same poses 60 frames on", async () => {
  const shot = await shotBody()
  const chest = rankOf(shot.ragdoll, 'chest')
  fire(shot, chest, CHEST_FRONT, FROM_FRONT, {}, 'none')
  const hit = await shotBody()
  hit.ragdoll.hit(pointOf(hit.ragdoll, chest, CHEST_FRONT), { x: 0, y: 0, z: BULLET })
  assert.equal(digestOver(shot, 60), digestOver(hit, 60), 'the bare shot moved it otherwise')
})

/** Every part 5 kg — the masses the module keeps, the page's centre its own —, a person's joints. */
const even = (asset: RagdollAsset): RagdollAsset => ({
  parts: personJoints(asset).parts.map((part) => ({ ...part, mass: 5 })),
})
/** The centre of `body`'s even parts now. */
const evenCentre = (body: ShotBody) => {
  const sum = new Vector3()
  body.ragdoll.parts.forEach((_, k) => sum.add(centreOf(body.ragdoll, k)))
  return sum.multiplyScalar(1 / body.ragdoll.parts.length)
}

test("falling, shot with every reaction and a hand to the wound: its momentum gains the bullet's alone, ±5 %, a frame and half a second on", async () => {
  const body = await shotBody({ aloft: true, asset: even })
  body.ragdoll.damping = { linear: 0, angular: 0 }
  after(body, 2)
  const mass = 5 * body.ragdoll.parts.length
  // The centre's velocity over the last of `frames` frames, m/s.
  const velocity = (frames: number) => {
    after(body, frames - 1)
    const c = evenCentre(body)
    after(body, 1)
    return minus(evenCentre(body), c).multiplyScalar(1 / STEP)
  }
  const before = velocity(1)
  const all = { snap: 1, spin: 1, guts: 1, knees: 1, look: 1 }
  fire(body, rankOf(body.ragdoll, 'upperArm', 1), ARM_FRONT, FROM_FRONT, all, 'wound')
  const bullet = new Vector3(FROM_FRONT[0], FROM_FRONT[1], FROM_FRONT[2])
  for (const [frames, since] of [
    [1, 1],
    [30, 31],
  ]) {
    const v = velocity(frames)
    const gained = minus(v, before)
      .sub(G.clone().multiplyScalar(since * STEP))
      .multiplyScalar(mass)
    const off = minus(gained, bullet).length()
    assert.ok(
      off <= 0.05 * BULLET,
      `${at(since)} after the bullet its momentum gained (${[gained.x, gained.y, gained.z].map((v) => n(v, 2)).join(', ')}) N·s, ${n(off, 2)} off the bullet's`,
    )
  }
})

/** The way back to the shooter of a bullet from in front. */
const TO_SHOOTER = new Vector3(-FROM_FRONT[0], -FROM_FRONT[1], -FROM_FRONT[2]).normalize()

/** The fall's reflexes that pose the arms, off. */
const ARMS_OFF = { brace: 0, protectHead: 0, windmill: 0 }

/** Shot from in front on its right upper arm with `reactions`, and the same body shot bare: frame
 *  by frame for 0.6 s, how far the shoulder's joint and the chest's have turned past the bare
 *  body's (rotation vectors in the world), the axis each twitches about (law 11: across its limb
 *  and the way to the shooter), and how far its pelvis has turned about up past the bare body's.
 *  Falling, its arms neither braced, guarding nor circling (`ARMS_OFF`): each poses an arm from
 *  where it stands now, so a twitch given to it is kept and grows on, and the twins part by far
 *  more than the snap; held to the animation, they part by the snap alone. */
async function snapped(aloft: boolean, reactions: Partial<typeof DEFAULT_REACTIONS>) {
  const reflexes = aloft ? ARMS_OFF : {}
  const [shot, bare] = [await shotBody({ aloft, reflexes }), await shotBody({ aloft, reflexes })]
  const [arm, chest] = [rankOf(shot.ragdoll, 'upperArm', 1), rankOf(shot.ragdoll, 'chest')]
  const axisOf = (k: number) =>
    cross(minus(tipOf(shot.ragdoll, k), jointOf(shot.ragdoll, k)), TO_SHOOTER).normalize()
  fire(shot, arm, ARM_FRONT, FROM_FRONT, reactions)
  fire(bare, arm, ARM_FRONT, FROM_FRONT, {})
  const frames: {
    arm: Vector3
    chest: Vector3
    armAxis: Vector3
    chestAxis: Vector3
    yaw: number
  }[] = []
  for (let f = 0; f < 36; f++) {
    after(shot, 1)
    after(bare, 1)
    frames.push({
      arm: twitchOf(shot.ragdoll, bare.ragdoll, arm),
      chest: twitchOf(shot.ragdoll, bare.ragdoll, chest),
      armAxis: axisOf(arm),
      chestAxis: axisOf(chest),
      yaw: wrap(yawOf(shot.ragdoll) - yawOf(bare.ragdoll)),
    })
  }
  return frames
}

const SNAP_ANGLE = tuned('shot.snapAngle', 0.2)
const SNAP_TIME = tuned('shot.snapTime', 0.05)
/** How near the twitch's peak stands to shot.snapTime, s: a joint answers its drive a step or two
 *  behind, and a flinch peaks some 0.05 to 0.1 s after what startled it. */
const SNAP_SLACK = 0.05
/** The twitch's span, in shot.snapTime (`ragdollShot.cpp` SNAP_OVER): past it the snap asks
 *  nothing. */
const SNAP_OVER = 6

for (const [where, aloft] of [
  ['standing on its balance', false],
  ['falling', true],
] as const)
  test(`snap, ${where}: the struck shoulder twitches shot.snapAngle at shot.snapTime and back, the chest the other way, less`, async () => {
    const frames = await snapped(aloft, { snap: 1 })
    let peak = 0
    frames.forEach((frame, f) => (peak = frame.arm.length() > frames[peak].arm.length() ? f : peak))
    const most = frames[peak].arm.length()
    const told = `the shoulder's twitch peaks at ${n(most)} rad at ${at(peak + 1)}`
    assert.ok(
      most >= 0.5 * SNAP_ANGLE && most <= 1.2 * SNAP_ANGLE,
      `${told}, ${SNAP_ANGLE} ×0.5 to ×1.2 asked`,
    )
    // Falling, no hold carries a part: its joint's motor alone turns it, a spring on the two parts
    // it joins carrying the arm that hangs from it, at the fall's loose muscle once the twitch is
    // over — its peak comes later than a held body's, and it drifts back over seconds. Its peak
    // comes while the snap asks it.
    if (aloft)
      assert.ok(
        (peak + 1) * STEP <= SNAP_OVER * SNAP_TIME,
        `${told}, within ${n(SNAP_OVER * SNAP_TIME)} s asked`,
      )
    else {
      assert.ok(
        Math.abs((peak + 1) * STEP - SNAP_TIME) <= SNAP_SLACK,
        `${told}, at ${SNAP_TIME} ±${SNAP_SLACK} s asked`,
      )
      const back = frames[Math.round(0.4 / STEP) - 1].arm.length()
      assert.ok(
        back < 0.2 * most,
        `0.4 s after the bullet the shoulder is still ${n(back)} rad off (${told})`,
      )
    }
    // Each joint twitches about its own axis, the next one up the other way: the chest's about the
    // axis across its own limb, against the shoulder's about its own.
    const { arm, chest, armAxis, chestAxis } = frames[peak]
    const [struck, above] = [dot(arm, armAxis), dot(chest, chestAxis)]
    assert.ok(
      struck * above < 0 && chest.length() < most,
      `the chest's joint ${n(chest.length())} rad, ${n(above)} about its axis against the shoulder's ${n(struck)} about its own (${told})`,
    )
  })

test('snap 0, the other reactions at their defaults: the struck shoulder turns past the bare shot under a tenth of shot.snapAngle beyond its stance', async () => {
  const frames = await snapped(false, { ...DEFAULT_REACTIONS, snap: 0 })
  const most = maxOf(frames.map((frame) => frame.arm.length()))
  // The spin turns its stance; the struck arm, yielding to the hit (`stagger`), comes round behind
  // its chest, by as much as the stance turned at most.
  const turn = maxOf(frames.map((frame) => Math.abs(frame.yaw)))
  assert.ok(
    most < 0.1 * SNAP_ANGLE + turn,
    `the shoulder turned ${n(most)} rad past the bare shot, its stance ${n(turn)}`,
  )
})

/** `ragdoll`'s inertia about up through `centre`, kg·m²: each part a point at its capsule's centre,
 *  of its mass as the module runs it — a little less than the module counts, its parts' own
 *  turning left out. */
function yawInertia(ragdoll: Ragdoll, centre: Vector3) {
  const masses = evenedMasses(ragdoll.asset)
  return ragdoll.parts.reduce((sum, _, k) => {
    const d = minus(centreOf(ragdoll, k), centre)
    return sum + masses[k] * (d.x * d.x + d.z * d.z)
  }, 0)
}

/** Shot from in front at `local` of part `role` with `spin` (every other reaction 0), and bare:
 *  frame by frame for 0.6 s, how far its pelvis has turned about up past the bare body's; the
 *  bullet's moment about the centre, about up, and the body's inertia there (`yawInertia`). */
async function turned(aloft: boolean, role: 'upperArm' | 'chest', local: readonly number[]) {
  const [shot, bare] = [await shotBody({ aloft }), await shotBody({ aloft })]
  const k = role === 'chest' ? rankOf(shot.ragdoll, 'chest') : rankOf(shot.ragdoll, 'upperArm', 1)
  const point = fire(shot, k, local, FROM_FRONT, { spin: 1 })
  fire(bare, k, local, FROM_FRONT, {})
  const centre = massCentreOf(shot.ragdoll)
  const moment = dot(cross(minus(point, centre), new Vector3(0, 0, BULLET)), UP)
  const inertia = yawInertia(shot.ragdoll, centre)
  const yaws: number[] = []
  for (let f = 0; f < 36; f++) {
    after(shot, 1)
    after(bare, 1)
    yaws.push(wrap(yawOf(shot.ragdoll) - yawOf(bare.ragdoll)))
  }
  return { yaws, way: Math.sign(moment), moment, inertia }
}

const SPIN_TIME = tuned('shot.spinTime')
/** The most a spin in the air turns it past the bare shot over 0.6 s, rad: the bullet's own push
 *  turns both alike. */
const AIR_TURN = 0.05

test('spin, falling: in the air no foot lends a turn — a hit on a shoulder turns it under 0.05 rad past the bare shot', async () => {
  const { yaws } = await turned(true, 'upperArm', ARM_FRONT)
  const most = yaws.reduce((m, yaw) => Math.max(m, Math.abs(yaw)), 0)
  assert.ok(most < AIR_TURN, `turned ${n(most)} rad past the bare shot in 0.6 s`)
})

test('spin: feet on the ground, the same bullet through its middle turns it under 0.05 rad', async () => {
  const { yaws } = await turned(false, 'chest', CHEST_FRONT)
  const most = yaws.reduce((m, yaw) => Math.max(m, Math.abs(yaw)), 0)
  assert.ok(most < 0.05, `turned ${n(most)} rad past the bare shot`)
})

const SPIN_GAIN = tuned('shot.spinGain')
/** The share of the law's turn a foot on the ground shows by twice shot.spinTime: the law
 *  (`ragdollReflexes.h` 11) turns its stance at half shot.spinGain of the bullet's turn of the
 *  body as one piece, fading over shot.spinTime — 1 − e⁻² of shot.spinTime's worth of it by then
 *  —, and the holds bring the body a step or so behind. */
const STANDING_SHARE = 0.5

test('spin: feet on the ground, a hit on a shoulder turns it toward the push by twice shot.spinTime', async () => {
  const by = Math.round((2 * SPIN_TIME) / STEP) - 1
  const { yaws, way, moment, inertia } = await turned(false, 'upperArm', ARM_FRONT)
  const law = 0.5 * SPIN_GAIN * (Math.abs(moment) / inertia) * SPIN_TIME * (1 - Math.exp(-2))
  assert.ok(
    Math.sign(yaws[by]) === way && Math.abs(yaws[by]) >= STANDING_SHARE * law,
    `at ${at(by + 1)} turned ${n(yaws[by])} rad past the bare shot, ${n(STANDING_SHARE * law)} toward the push asked (it turns it ${way > 0 ? 'left' : 'right'})`,
  )
})
