// A shot's wound clutched as the body loses what it was on or what held it (`ragdollShot.cpp`
// woundOnStump, outwardOf, `ragdollTear.cpp` loseLimbs): a bullet up its neck tears its head — a
// muzzle lying forward (`withMuzzle`) — off on flesh far weaker than a person's, the body standing
// turned about up, and its wound moves to the joint the head was torn at, where its chest holds it;
// its chest's capsule reaching past that joint, the wound lies on the chest's axis, where no way
// out is read from the axis: it faces where the torn head went on — the muzzle's bone as the body
// is built, turned with the chest —, never the chest's own bone, up its neck, nor that bone's way
// in the world. A bullet at its chest's centre, on its axis too, faces where it came from. A wound
// held by a hand torn off as it holds it is held by the hand it has left — a wound is held by a
// hand the body still has —, which comes to it as the first did, over the shot's `armsIn` from when
// it is given it (`armsWeight`), and is not torn off in turn. Each palm where the law lays a lone
// hand (`assertLaid`). On the test humanoid with a person's joints and hands; lengths in metres,
// its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STAGING } from '../../../../sdk-core/src/physics/ragdoll/ragdollStaging.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { finite, ragdollWorld } from './ragdoll.fixture.ts'
import {
  centreOf,
  lineOf,
  made,
  pointOf,
  UP,
  wayOf,
  withPerson,
} from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf } from './ragdollBehaviourBody.fixture.ts'
import {
  armOf,
  assertLaid,
  MUZZLE_AXIS,
  palmTo,
  withMuzzle,
} from './ragdollBehaviourClutch.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** Where the humanoid's head is jointed up its chest's bone, and how far past it the chest's
 *  capsule reaches up its axis, m: its chest's bone 0.3 m from its joint to its head's, its
 *  capsule's centre half way (`capsulePart`), its cylinder 0.17 m each way from there — what no
 *  cooked body does: a stump's wound there lies on its axis. */
const NECK = 0.3
const PAST = 0.02
const throughNeck = (asset: RagdollAsset): RagdollAsset => ({
  parts: asset.parts.map((part) =>
    part.role === 'chest' ? { ...part, halfHeight: NECK / 2 + PAST } : part,
  ),
})

/** A shot that asks a hand on the wound alone, flesh far weaker than a person's, MPa, a bullet's
 *  push up its neck, N·s — measured on this body: its muzzle pulled off along its neck by the
 *  second frame, the body left standing; half of it tears nothing, and as much across the muzzle
 *  tears it by the third frame but fells the body, its palms nowhere near its stump —, and the
 *  seconds past the shot that is read: its arm in, its hand there. */
const CLUTCH = { snap: 0, spin: 0, guts: 0, knees: 0, look: 0, arms: 'wound' } as const
const FLESH = 0.05
const HEAD_PULL = 90
const CLUTCHED = 1.2

/** How far the body is turned about up before it stands, rad: a twelfth of a turn, its front on
 *  no world axis — the muzzle's way read in the world rather than turned with its chest would lay
 *  a palm 0.165 m out of its throat 2 · 0.165 · sin(π/12) = 0.085 m from where the law lays it. */
const TURN = Math.PI / 6

/** A bullet 0.05 m to its left of its chest's middle and 0.1 m before its centre — the body stands
 *  unturned, its right +x —, from before it, N·s, and the seconds it is read after — measured on
 *  this body: standing, its left hand's palm on its chest's surface by then —; a blow down on that
 *  hand, N·s: torn off it at the first frame, the body left standing. The wound's side gives it its
 *  left hand (`ragdollShot.cpp` woundHand), never a lean of its centre of mass, under a millimetre
 *  either way about its middle. */
const BEFORE_CHEST = new Vector3(-0.05, 0, -0.1)
const FROM_BEFORE = { x: 0, y: 0, z: 4 }
const HELD = 0.8
const HAND_BLOW = { x: 0, y: -30, z: 0 }

/** How the palm of the arm on `side` stands to where the law lays a lone palm on part `k` of
 *  `ragdoll` from `point`, on its axis, along `way` (a unit vector) — walked out of the body as
 *  `ragdollArms.h` palmOn walks it, through that part's side, its capsule grown by the hand's
 *  radius: that radius and the part's across its axis, nothing else of the body there —, its arm's
 *  fold counted (`palmTo`). */
function laidFrom(ragdoll: Ragdoll, k: number, point: Vector3, way: Vector3, side: -1 | 1) {
  const across = Math.sqrt(1 - way.dot(lineOf(ragdoll, k)) ** 2)
  const out = (ragdoll.asset.parts[k].radius + armOf(ragdoll, side).radius) / across
  return palmTo(ragdoll, side, point.clone().addScaledVector(way, out), way)
}

/** `laidFrom` for the palm nearer its place: the hand a wound on the body's middle is given, as
 *  its centre of mass leans to one side or the other. */
function laidNearer(ragdoll: Ragdoll, k: number, point: Vector3, way: Vector3) {
  const [left, right] = ([-1, 1] as const).map((side) => laidFrom(ragdoll, k, point, way, side))
  return left.off < right.off ? left : right
}

test('a bullet that tears its head off, the body turned about up, its chest reaching past its neck: the hand laid on the stump lies before its throat — where its head went on as its chest stands, a hand’s radius past its chest’s surface —, not on the stump’s top', async () => {
  const world = await ragdollWorld()
  const body = (asset: RagdollAsset) => withPerson(withMuzzle(throughNeck(asset)))
  const { ragdoll, model } = made(world, [0, 0, 0], { asset: body })
  // Turned on its animation, then on its feet as long as a staging stands a body.
  model.quaternion.setFromAxisAngle(UP, TURN)
  world.run(frames(RAGDOLL_STAGING.wait.place.default))
  ragdoll.mode = 'active'
  world.run(frames(RAGDOLL_STAGING.wait.settle.default))
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.reflexes = { balance: 1 }
  const head = ragdoll.part('head')
  ragdoll.shot(centreOf(ragdoll, head.index), { x: 0, y: HEAD_PULL, z: 0 }, CLUTCH, head)
  world.run(frames(CLUTCHED))
  assert.ok(head.torn, 'its head torn off')
  // Laid where the law lays it, a palm's middle stands out of the chest along the muzzle's way as
  // its chest stands by the chest's radius and its own (0.165 m); on the stump's top — the chest's
  // bone, up —, by the muzzle's rise alone (9 mm).
  const chest = rankOf(ragdoll, 'chest')
  const wound = pointOf(ragdoll, chest, [0, NECK, 0])
  assertLaid(laidNearer(ragdoll, chest, wound, wayOf(ragdoll, chest, MUZZLE_AXIS.toArray())))
})

test('a bullet at its chest’s centre from before it — on its axis, where no way out is read from the axis —: the hand laid on the chest’s front where the bullet came in, a hand’s radius past its surface along the way back to the shooter', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('breakable'))
  ragdoll.reflexes = { balance: 1 }
  const chest = rankOf(ragdoll, 'chest')
  ragdoll.shot(centreOf(ragdoll, chest), FROM_BEFORE, CLUTCH, chest)
  world.run(frames(HELD))
  const back = new Vector3(FROM_BEFORE.x, FROM_BEFORE.y, FROM_BEFORE.z).normalize().negate()
  assertLaid(laidNearer(ragdoll, chest, centreOf(ragdoll, chest), back))
})

test('a wound held by a hand torn off as it holds it: the hand it has left takes it, coming to it as the first did, not torn off in turn — its palm where the law lays a lone hand —, the body standing, every part finite', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('breakable'))
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.reflexes = { balance: 1 }
  const chest = rankOf(ragdoll, 'chest')
  const at = centreOf(ragdoll, chest).add(BEFORE_CHEST)
  // The wound in its chest's frame as the bullet lands, where it is read from on.
  const { position, quaternion } = ragdoll.parts[chest]
  const local = at.clone().sub(position).applyQuaternion(quaternion.clone().invert()).toArray()
  ragdoll.shot(at, FROM_BEFORE, CLUTCH, chest)
  world.run(frames(HELD))
  // Laid as a lone palm: out of its chest from the nearest point of its axis, square to it.
  const onWound = (side: -1 | 1) => {
    const wound = pointOf(ragdoll, chest, local)
    const line = lineOf(ragdoll, chest)
    const foot = centreOf(ragdoll, chest)
    foot.addScaledVector(line, wound.clone().sub(foot).dot(line))
    return laidFrom(ragdoll, chest, foot, wound.sub(foot).normalize(), side)
  }
  const [left, right] = [onWound(-1), onWound(1)]
  assert.ok(
    left.off < right.off,
    `staged: its left hand holds the wound on its left — its palm ${n(left.off)} m from the law's place, its right ${n(right.off)} m`,
  )
  const hand = ragdoll.part('hand', -1)
  ragdoll.hit(centreOf(ragdoll, hand.index), HAND_BLOW, hand)
  world.run(frames(CLUTCHED))
  assert.ok(hand.torn, 'its left hand torn off')
  assert.ok(ragdoll.is('standing'), 'it stands')
  assert.ok(finite(ragdoll), 'every part where a body can be')
  assert.ok(!ragdoll.part('hand', 1).torn, 'its right hand still its own')
  assertLaid(onWound(1))
})
