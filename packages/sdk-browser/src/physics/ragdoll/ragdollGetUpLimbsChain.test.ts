// A get-up's limbs as chains (`ragdollLimbs.ts`, `ragdollPose.ts` blendTargets): a limb is every
// part from one nothing hangs from up through each that carries one alone, each of its joints and
// its last part's capsule tip held over its floor, the blend of where it lay and where its clip
// holds it. A hand of its own swept down through the floor about its wrist is held by its tip; a
// chain of four, its top's turn sweeping its shoulder down, by its first joint below its root; an
// arm whose forearm is torn off by its upper arm's own far end, never by where the forearm went;
// and a part torn off weighs nothing in the body's centre the swings are pushed away from. Each
// staged as `sweptDown` stages it: a third of a turn about the spine on its shorter arc, straight
// down half way. On the page alone (no module).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { PART_POSE_WORDS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { withHands } from './ragdollBehaviour.fixture.ts'
import { mm, nameOf } from './ragdollGetUpGround.fixture.ts'
import { withoutPart } from './ragdollHumanoid.fixture.ts'
import {
  armSwept,
  blendOf,
  drawnOf,
  endPoint,
  floorOf,
  jointIn,
  overHigherOf,
  risen,
  sweptDown,
  TOLERANCE,
  underLowerOf,
  worstOf,
  type Drawn,
  type PointOf,
} from './ragdollGetUpLimbs.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** Over `blend` of `ragdoll`, the most `point` of its part `k` stood under its floor — the blend,
 *  at the share its frame drew, of its heights where it lay (in `lay`) and where its clip held it —
 *  in the targets `drawnIn` reads of a frame: how much, and in which frame. */
function deepestUnder(
  ragdoll: Ragdoll,
  lay: Float32Array,
  blend: readonly Drawn[],
  k: number,
  point: PointOf,
  drawnIn: (frame: Drawn) => Float32Array,
) {
  const under = (frame: Drawn) =>
    floorOf(point, lay, frame.clip, k, frame.weight) - point(drawnIn(frame), k).y
  return worstOf(ragdoll, blend, under, [k])
}

/** `ragdoll`'s right hand, a part of its own (`withHands`), swept down across under its forearm
 *  (`sweptDown`): its tip half its length under its wrist as it lies and, the other way, in its
 *  clip; straight down, half its length under that floor; its arm out on the floor throughout. */
const handSwept = (ragdoll: Ragdoll) => sweptDown(ragdoll, ragdoll.part('hand', 1), 'handR')

test('a hand of its own on each forearm, risen from its back, its right hand swept down across under its forearm by a clip that holds it out at its right as far from straight down: through its blend — that hand straight down half way, its tip under its floor, its wrist on its own — its tip stays on or over its floor, and never stands over the higher of its floor and where the plain blend draws it (no module)', () => {
  const { ragdoll, told, frame, made, lay } = risen(handSwept, { asset: withHands })
  assert.equal(ragdoll.mode, 'animated', `it rose by its clip (${told})`)
  const { blend } = blendOf(made, frame, drawnOf)
  const hand = ragdoll.part('hand', 1).index
  const tip: PointOf = (frames, k) => endPoint(ragdoll, frames, k),
    plainIn = (frame: Drawn) => frame.plain
  // The hard way on purpose: the plain blend sends its tip a quarter of its hand's length under its
  // floor at least, its wrist on its own.
  const sunk = deepestUnder(ragdoll, lay, blend, hand, tip, plainIn)
  assert.ok(
    sunk.by > tip(lay, hand).distanceTo(jointIn(lay, hand)) / 4,
    `the plain blend sent its tip ${mm(sunk.by)} mm under its floor: not the hard way`,
  )
  const onIts = deepestUnder(ragdoll, lay, blend, hand, jointIn, plainIn)
  assert.ok(onIts.by <= TOLERANCE, `the plain blend sent its wrist ${mm(onIts.by)} mm under`)
  const under = deepestUnder(ragdoll, lay, blend, hand, tip, (frame) => frame.targets)
  assert.ok(
    under.by <= TOLERANCE,
    `its right hand's tip went ${mm(under.by)} mm under its floor, ${under.at} frames into its blend`,
  )
  const over = overHigherOf(ragdoll, lay, blend, [hand])
  assert.ok(
    over.by <= TOLERANCE,
    `its right hand's tip stood ${mm(over.by)} mm over the higher of its floor and where the plain blend drew it, ${over.at} frames into its blend`,
  )
})

/** `asset` without its part of `role` on `side` (`withoutPart`), found by what it is: whatever
 *  order the parts stand in. */
const without = (role: string, side: number) => (asset: RagdollAsset) =>
  withoutPart(
    asset,
    asset.parts.findIndex((p) => p.role === role && p.side === side),
  )

/** The humanoid with hands (`withHands`), its left hand, left forearm, left upper arm, head and
 *  spine taken out: its chest, hung from its pelvis, carries its right arm alone — chest, right
 *  upper arm, forearm and hand, one chain of four parts, its shoulder the first joint below its
 *  root: from the right hand up, each part's parent carries it alone, to the chest. */
function armOnChest(asset: RagdollAsset) {
  const taken = [
    without('hand', -1),
    without('lowerArm', -1),
    without('upperArm', -1),
    without('head', 0),
    without('spine', 0),
  ]
  const { parts } = taken.reduce((kept, take) => take(kept), withHands(asset))
  const roles: string[] = []
  for (let k = parts.findIndex((p) => p.role === 'hand' && p.side === 1); k >= 0;) {
    roles.unshift(parts[k].role)
    const up = parts[k].parent
    k = up >= 0 && parts.filter((p) => p.parent === up).length === 1 ? up : -1
  }
  const chain = ['chest', 'upperArm', 'lowerArm', 'hand']
  assert.deepEqual(roles, chain, 'its right arm, a chain of four')
  return { parts }
}

/** `ragdoll`'s chest, with its right arm, swept down about its spine (`sweptDown`): its right
 *  shoulder, 0.18 m out from that spine, half that under its chest's joint as it lies and, the
 *  other way, in its clip; straight down, half that under its floor. */
const chestSwept = (ragdoll: Ragdoll) => sweptDown(ragdoll, ragdoll.part('chest', 0), 'chest')

test('a chain of four — its chest, hung from its pelvis, carrying its right arm and hand alone —, risen from its back, its chest turned about its spine by a clip from its right shoulder as far past straight down to as far from it out at its right: through its blend — that shoulder straight down from its chest’s joint half way — its shoulder never goes under the lower of where it lay and where its clip holds it (no module)', () => {
  const { ragdoll, told, frame, made, lay } = risen(chestSwept, { asset: armOnChest })
  assert.equal(ragdoll.mode, 'animated', `it rose by its clip (${told})`)
  const { blend } = blendOf(made, frame, drawnOf)
  const shoulder = ragdoll.part('upperArm', 1).index
  // The hard way on purpose: the plain blend sends it under by a quarter of its reach at least.
  const reach = jointIn(lay, shoulder).distanceTo(jointIn(lay, ragdoll.part('chest', 0).index))
  const sunk = underLowerOf(ragdoll, lay, blend, jointIn, [shoulder], ({ plain }) => plain)
  assert.ok(sunk.by > reach / 4, `the plain blend sent its shoulder ${mm(sunk.by)} mm under`)
  const { by, at } = underLowerOf(ragdoll, lay, blend, jointIn, [shoulder])
  assert.ok(
    by <= TOLERANCE,
    `its right shoulder went ${mm(by)} mm under the lower of where it lay and where its clip held it, ${at} frames into its blend`,
  )
})

/** `armSwept`, its forearm on `side` torn off (`Lain.torn`) and carried by `by` as it lay: risen
 *  (no module). */
function forearmTorn(side: -1 | 1, by: Vector3) {
  const forearm = (ragdoll: Ragdoll) => ragdoll.part('lowerArm', side)
  const got = risen(
    (ragdoll) => {
      armSwept(ragdoll)
      forearm(ragdoll).position.add(by)
    },
    { torn: (ragdoll) => 1 << forearm(ragdoll).index },
  )
  const { ragdoll, told } = got
  assert.ok(
    ragdoll.mode === 'animated' && forearm(ragdoll).torn,
    `it rose by its clip, its forearm torn off (${told})`,
  )
  return got
}

test('its right forearm torn off and fallen a metre under where it lay, risen from its back, its right upper arm swept down across under its chest: through its blend that upper arm’s far end — its capsule’s tip, where the forearm hung, read from it alone — never goes under the lower of where it lay and where its clip holds it (no module)', () => {
  const { ragdoll, frame, made, lay } = forearmTorn(1, new Vector3(0, -1, 0))
  const upper = ragdoll.part('upperArm', 1).index
  const end: PointOf = (frames, k) => endPoint(ragdoll, frames, k)
  const { blend } = blendOf(made, frame, drawnOf)
  // The hard way on purpose: the plain blend sends that far end under by a quarter of its upper
  // arm's length at least.
  const reach = end(lay, upper).distanceTo(jointIn(lay, upper))
  const sunk = underLowerOf(ragdoll, lay, blend, end, [upper], ({ plain }) => plain)
  assert.ok(
    sunk.by > reach / 4,
    `the plain blend sent its upper arm's far end ${mm(sunk.by)} mm under its floor: not the hard way`,
  )
  const { by, at } = underLowerOf(ragdoll, lay, blend, end, [upper])
  assert.ok(
    by <= TOLERANCE,
    `its right upper arm's far end went ${mm(by)} mm under the lower of where it lay and where its clip held it, ${at} frames into its blend`,
  )
})

/** How far its torn left forearm is thrown aside as it lies, m: its mass, weighed 10 m off, would
 *  carry the body's centre some 20 cm. */
const THROWN = 10

test('its left forearm torn off, risen from its back, its right arm swept down across under its chest: that forearm thrown 10 m aside as it lay, no other part’s target stands elsewhere through its blend, by a bit — a part torn off weighs nothing in the body’s centre the right arm’s swing is pushed away from (no module)', () => {
  const [kept, thrown] = [0, THROWN].map((far) => {
    const { ragdoll, frame, made, lay } = forearmTorn(-1, new Vector3(-far, 0, 0))
    return { ragdoll, lay, blend: blendOf(made, frame, drawnOf).blend }
  })
  const { ragdoll } = kept,
    torn = ragdoll.part('lowerArm', -1).index
  // The hard way on purpose: the plain blend sends its right forearm's end under its floor by a
  // quarter of that arm's length at least, so the rule moved that arm's targets in these runs.
  const [upper, fore] = [ragdoll.part('upperArm', 1).index, ragdoll.part('lowerArm', 1).index]
  const end: PointOf = (frames, k) => endPoint(ragdoll, frames, k)
  const arm = end(kept.lay, fore).distanceTo(jointIn(kept.lay, upper))
  const sunk = underLowerOf(ragdoll, kept.lay, kept.blend, end, [fore], ({ plain }) => plain)
  assert.ok(
    sunk.by > arm / 4,
    `the plain blend sent its right forearm's end ${mm(sunk.by)} mm under its floor: not the hard way`,
  )
  assert.equal(thrown.blend.length, kept.blend.length, 'its blend lasted as many frames')
  const moved = thrown.blend.flatMap(({ targets }, at) =>
    ragdoll.parts.flatMap((part, k) => {
      const o = k * PART_POSE_WORDS,
        was = kept.blend[at].targets
      const same = targets.subarray(o, o + PART_POSE_WORDS).every((v, i) => v === was[o + i])
      return k === torn || same ? [] : [`${nameOf(part)} at frame ${at}`]
    }),
  )
  assert.deepEqual(moved, [], 'thrown aside, its torn forearm moved these targets')
})
