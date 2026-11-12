// What a ragdoll is asked to do beyond its reflexes (`Ragdoll.act`, `RAGDOLL_ACTS`) does what its
// row of the catalogue says, measured on the test humanoid: each row shown as its row says
// (`staged`, `ragdoll.show`) beside the same body left alone — or shown with other params —, one
// number a row that the behaviour moves and nothing else does (`PROOFS`). And the page writes an
// act once: held and asked again as it stands, nothing; over by itself, each time it is asked;
// about an object with no body, again as the object moves.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import type { RagdollRole } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  RAGDOLL_BEHAVIOURS,
  type RagdollBehaviourId,
  type RagdollState,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_ACT_FLAG } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { made, personJoints, STEP, withHands } from './ragdollBehaviour.fixture.ts'
import { n } from './ragdollBehaviourBody.fixture.ts'
import { seen, type Hook, type Seen } from './ragdollBehaviourStand.fixture.ts'
import { shove } from './ragdollReflexes.fixture.ts'
import type { RagdollPerformParams } from './ragdollTypes.ts'
import { ofOp, taken } from './ragdollWords.fixture.ts'

/** The humanoid's own ways in the world: its front is -z, its right +x. */
const WAYS = {
  front: [0, 0, -1],
  back: [0, 0, 1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  up: [0, 1, 0],
  down: [0, -1, 0],
} as const
type Way = keyof typeof WAYS
const along = (v: Vector3, way: Way) => v.x * WAYS[way][0] + v.y * WAYS[way][1] + v.z * WAYS[way][2]

/** One number of a showing, greater the more the behaviour shows. */
interface Measure {
  readonly what: string
  readonly of: (seen: Seen) => number
}
/** The rank of the part of `role`, on `side` where the body has two. */
const rank = ({ ragdoll }: Seen, role: RagdollRole, side: number) =>
  ragdoll.parts.findIndex((part) => part.role === role && (part.side === side || !part.side))
const last = (s: Seen) => s.frames[s.frames.length - 1]

/** How far along `way` its part of `role` ends, m. */
const ends = (role: RagdollRole, way: Way, side = 1): Measure => ({
  what: `its ${role} ends ${way}`,
  of: (s) => along(last(s)[rank(s, role, side)], way),
})
/** The farthest along `way` its part of `role` gets, m. */
const reaches = (role: RagdollRole, way: Way, side = 1): Measure => ({
  what: `its ${role} reaches ${way}`,
  of: (s) => maxOf(s.frames.map((f) => along(f[rank(s, role, side)], way))),
})
/** How far its part of `role` travels about its pelvis — its pelvis, in the world —, m. */
const travels = (role: RagdollRole, side = 1): Measure => ({
  what: `its ${role} travels`,
  of(s) {
    const k = rank(s, role, side)
    const about = (f: Vector3[]) => (k ? f[k].clone().sub(f[0]) : f[k])
    return s.frames.reduce(
      (sum, f, at) => sum + (at ? about(f).distanceTo(about(s.frames[at - 1])) : 0),
      0,
    )
  },
})
/** How near — `-1`: how far — its parts of `a` and `b` end, m. */
const closes = (a: RagdollRole, b: RagdollRole, sign = 1): Measure => ({
  what: `its ${a} and its ${b} end ${sign > 0 ? 'nearer' : 'farther'}`,
  of: (s) => -sign * last(s)[rank(s, a, 1)].distanceTo(last(s)[rank(s, b, 1)]),
})
/** Whether it ends in `state`. */
const is = (state: RagdollState): Measure => ({
  what: `it is ${state}`,
  of: (s) => Number(s.ragdoll.is(state)),
})
/** `by` the other way: the less of it, the more the behaviour shows. */
const less = (by: Measure): Measure => ({ what: `${by.what} less`, of: (s) => -by.of(s) })
/** How soon it has fallen, s. */
const sooner: Measure = { what: 'it has fallen sooner', of: (s) => -s.fell * STEP }

/** A row's proof: `by` is `least` greater shown — with the params `shown` — than `plain` (left
 *  alone unless params are given; the row `beside` shown with them, when given), `first` done to
 *  the body before either. */
interface Proof {
  readonly by: Measure
  readonly least: number
  readonly shown?: RagdollPerformParams
  readonly plain?: RagdollPerformParams
  readonly beside?: RagdollBehaviourId
  readonly first?: Hook
}
const proof = (by: Measure, least: number, more: Omit<Proof, 'by' | 'least'> = {}): Proof => ({
  by,
  least,
  ...more,
})
/** A point of the world to the humanoid's right; its arms circling, and its right arm aimed at its
 *  own chest. */
const ASIDE = { at: { x: 3, y: 1, z: 0 } }
const circling: Hook = (ragdoll) => ragdoll.act('circleArms')
const inward: Hook = (ragdoll) => ragdoll.aim(ragdoll.part('chest').position, 1)

const PROOFS: Readonly<Record<string, Proof>> = {
  lean: proof(ends('chest', 'front'), 0.03),
  leanRandom: proof(travels('pelvis'), 0.03),
  leanToPoint: proof(ends('chest', 'right'), 0.03, { shown: ASIDE }),
  leanToObject: proof(ends('chest', 'right'), 0.03),
  hipsLean: proof(ends('pelvis', 'right'), 0.03),
  hipsLeanRandom: proof(travels('pelvis'), 0.03),
  hipsLeanToPoint: proof(ends('pelvis', 'right'), 0.03, { shown: ASIDE }),
  hipsLeanToObject: proof(ends('pelvis', 'right'), 0.02),
  forceLean: proof(ends('chest', 'front'), 0.02),
  forceLeanRandom: proof(travels('pelvis'), 0.03),
  forceLeanToPoint: proof(ends('chest', 'right'), 0.02, { shown: ASIDE }),
  forceLeanToObject: proof(ends('chest', 'right'), 0.02),
  crouch: proof(ends('pelvis', 'down'), 0.15),
  foetal: proof(closes('head', 'calf'), 0.2),
  rollUp: proof(closes('head', 'calf'), 0.3),
  tuck: proof(closes('head', 'calf'), 0.2),
  pedalLegs: proof(travels('calf'), 0.5),
  circleArms: proof(travels('hand'), 2),
  shiver: proof(travels('hand'), 0.1),
  electrocute: proof(travels('hand'), 1),
  onFire: proof(travels('hand'), 1),
  dazed: proof(travels('pelvis'), 0.1),
  flinch: proof(reaches('hand', 'up'), 0.15),
  dodge: proof(reaches('pelvis', 'left'), 0.15),
  force: proof(ends('hand', 'front'), 0.05, { shown: { role: 'hand', toward: 'front' } }),
  yanked: proof(reaches('hand', 'front'), 0.2),
  dragged: proof(travels('pelvis'), 0.5),
  lifted: proof(ends('calf', 'up'), 0.1),
  hangFoot: proof(ends('calf', 'up'), 1),
  hangWrists: proof(ends('calf', 'up'), 0.2),
  bound: proof(closes('hand', 'pelvis'), 0.3),
  pinned: proof(less(ends('pelvis', 'front')), 1, { plain: { weight: 0 } }),
  blast: proof(ends('pelvis', 'back'), 0.5),
  pushStream: proof(ends('chest', 'back'), 0.05),
  zeroG: proof(is('floating'), 1),
  buoyancy: proof(ends('pelvis', 'up'), 0.15),
  underwater: proof(ends('pelvis', 'up'), 0.5),
  parry: proof(ends('hand', 'up'), 0.15),
  clutch: proof(closes('hand', 'chest'), 0.3),
  braceForImpact: proof(ends('hand', 'right', -1), 0.1),
  injuredOnGround: proof(closes('hand', 'chest'), 0.2),
  shotFromBehind: proof(reaches('chest', 'front'), 0.01),
  punch: proof(reaches('head', 'left'), 0.03),
  rollDownStairs: proof(ends('pelvis', 'down'), 0.8),
  holdBar: proof(is('gripping'), 1),
  aimSettings: proof(closes('hand', 'chest'), 0.1, { shown: { reach: 0.4 }, plain: {} }),
  strike: proof(reaches('hand', 'front'), 0.2),
  shoveOther: proof(reaches('hand', 'front', -1), 0.2),
  recoil: proof(reaches('hand', 'back'), 0.05),
  health: proof(ends('pelvis', 'down'), 0.03, { shown: { health: 0 } }),
  selfAvoidance: proof(closes('hand', 'chest', -1), 0.02, { first: inward }),
  injuredArm: proof(less(travels('hand')), 1, { first: circling }),
  injuredLeg: proof(ends('pelvis', 'left'), 0.01),
  fatigue: proof(ends('pelvis', 'down'), 0.05),
  knockout: proof(sooner, 1, { shown: { seconds: 0 }, plain: { seconds: 3 } }),
  headShot: proof(ends('head', 'down'), 0.5),
  shotRelax: proof(sooner, 1, { shown: { seconds: 0.2 }, plain: { seconds: 4 } }),
  friction: proof(travels('pelvis'), 0.1, { shown: { scale: 0 }, plain: { scale: 10 } }),
  landJump: proof(is('standing'), 1, { plain: { land: 0 } }),
  fracture: proof(ends('hand', 'down'), 0.15, { plain: { strength: 0 } }),
  stiffness: proof(reaches('lowerArm', 'front', -1), 0.02, {
    shown: { frequency: 1 },
    plain: { frequency: 12 },
  }),
  partStrength: proof(less(travels('hand')), 1, { first: circling }),
  balanceSettings: proof(reaches('calf', 'up'), 0.05, { shown: { lift: 0.3 }, plain: {} }),
  // Its step tuned high first, the reset's own step beside the high one the tuning's row shows.
  balanceReset: proof(less(reaches('calf', 'up')), 0.05, {
    first: (ragdoll) => (ragdoll.tuning = { step: { lift: 0.3 } }),
    plain: { lift: 0.3 },
    beside: 'balanceSettings',
  }),
}

test('every row an act or a group of the tuning starts has its proof', () => {
  const owed = RAGDOLL_BEHAVIOURS.filter(
    ({ trigger: { kind } }) => kind === 'act' || kind === 'tuning',
  )
  assert.deepEqual(
    owed.map((row) => row.id).filter((id) => !Object.hasOwn(PROOFS, id)),
    [],
  )
})

for (const [id, { by, least, shown = {}, plain = null, beside = id, first }] of Object.entries(
  PROOFS,
))
  test(`${id}: ${by.what}, ${least} more than ${beside !== id ? beside : plain ? 'with other params' : 'left alone'}`, async (t) => {
    const got = by.of(await seen(id, shown, first)) - by.of(await seen(beside, plain, first))
    t.diagnostic(`${id}: ${by.what} ${n(got)}`)
    assert.ok(got >= least, `${by.what}: ${n(got)} more, ${least} asked`)
  })

test('a held act is written once, again when it changes, is let go of or its ragdoll is made again; one over by itself each time it is asked', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world)
  /** The acts the next frame writes: each one's number and whether it is on. */
  const written = () => {
    world.frame(0)
    return ofOp(taken(world.writer), OP.ragdollAct).map(({ words }) => [
      words[2],
      words[3] & RAGDOLL_ACT_FLAG.on,
    ])
  }
  written()
  ragdoll.act('crouch')
  assert.deepEqual(written(), [[3, 1]])
  ragdoll.act('crouch')
  assert.deepEqual(written(), [], 'asked again as it stands')
  assert.ok(ragdoll.acting('crouch'))
  ragdoll.act('crouch', { weight: 0.5 })
  assert.deepEqual(written(), [[3, 1]], 'its weight changed')
  ragdoll.setAsset(ragdoll.asset)
  world.frame()
  assert.deepEqual(written(), [[3, 1]], 'made again')
  ragdoll.act('crouch', null)
  assert.deepEqual(written(), [[3, 0]])
  assert.ok(!ragdoll.acting('crouch'))
  for (let twice = 0; twice < 2; twice++) {
    ragdoll.act('flinch', { toward: { x: 0, y: 0, z: -1 } })
    assert.deepEqual(written(), [[11, 1]], 'a flinch starts each time')
    assert.ok(!ragdoll.acting('flinch'), 'over by itself, it is not held')
  }
})

test('a held act about an object with no body follows it: its point written again when the object has moved, not while it stands', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world)
  const drawn = new Object3D()
  drawn.position.set(0, 1, -2)
  world.scene.add(drawn)
  /** The point of each act the next frame writes. */
  const points = () => {
    world.frame(0)
    return ofOp(taken(world.writer), OP.ragdollAct).map(({ floats }) => [...floats.subarray(6, 9)])
  }
  points()
  ragdoll.act('lean', { object: drawn })
  assert.deepEqual(points(), [[0, 1, -2]])
  assert.deepEqual(points(), [], 'its object stands')
  drawn.position.set(2, 1, 0)
  assert.deepEqual(points(), [[2, 1, 0]], 'its object moved')
  assert.deepEqual(points(), [], 'its object stands again')
})

test('a pull is tied at the wrist of a hand and told while its rope holds: pinned by it and shoved over, its wrist stays', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { asset: (a) => withHands(personJoints(a)) })
  ragdoll.mode = 'active'
  world.run(30)
  // A hand's own place is its bone's: its wrist.
  const hand = ragdoll.part('hand', 1),
    at = hand.position.clone()
  assert.ok(!ragdoll.is('pulled'), 'no rope yet')
  ragdoll.act('lift', { part: hand, at, value: 0 })
  shove(ragdoll, [0, 0, -1], 300)
  let far = 0
  for (let f = 0; f < 180; f++) {
    world.run(1)
    far = Math.max(far, hand.position.distanceTo(at))
  }
  // Thrown at 4 m/s, its rope gives 0.11 m as it takes the body; tied at the hand's middle, the
  // wrist swings 0.26 m off, and sized by the hand's own mass the rope stretches 0.7 m.
  assert.ok(far < 0.15, `its wrist stayed by the point it is pinned at (${n(far)} m off at most)`)
  assert.ok(ragdoll.is('pulled'), 'its rope holds')
  ragdoll.act('lift', null)
  world.run(2)
  assert.ok(!ragdoll.is('pulled'), 'let go, no rope holds it')
})

test('an act refuses what it cannot take, the ragdoll left as it was', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world)
  const refused: (() => void)[] = [
    () => ragdoll.act('fly' as 'lean', {}),
    () => ragdoll.act('lean'),
    () => ragdoll.act('lean', { toward: { x: 0, y: 0, z: 0 } }),
    () => ragdoll.act('lean', { toward: { x: NaN, y: 0, z: 0 } }),
    () => ragdoll.act('crouch', { toward: { x: 1, y: 0, z: 0 } }),
    () => ragdoll.act('crouch', { weight: 2 }),
    () => ragdoll.act('crouch', { value: 1 }),
    () => ragdoll.act('crouch', { twin: true }),
    () => ragdoll.act('curl', { value: 2 }),
    () => ragdoll.act('force', { toward: { x: 1, y: 0, z: 0 }, part: 99 }),
    () => ragdoll.acting('fly' as 'lean'),
  ]
  for (const ask of refused) assert.throws(ask, RangeError, String(ask))
  for (const name of ['lean', 'crouch', 'curl', 'force'] as const) assert.ok(!ragdoll.acting(name))
})
