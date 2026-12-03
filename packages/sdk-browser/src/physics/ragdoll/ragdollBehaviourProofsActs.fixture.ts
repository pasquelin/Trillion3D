// The proofs of the acts and the tuning groups the catalogue's first rows of them start
// (`ragdollBehaviourProof.fixture.ts`), run by `ragdollBehaviourActs.test.ts`.
import type { Hook } from './ragdollBehaviourStand.fixture.ts'
import {
  bends,
  closes,
  ends,
  folds,
  is,
  less,
  nearest,
  proof,
  reaches,
  sooner,
  travels,
  UNASKED,
  type Proofs,
} from './ragdollBehaviourProof.fixture.ts'

/** A point of the world to the humanoid's right; its arms circling, and its right arm aimed at its
 *  own chest. */
const ASIDE = { at: { x: 3, y: 1, z: 0 } }
/** `shotFromBehind`'s bullet as a plain hit: the same push on its chest, toward its front, no
 *  reaction of a shot. */
const BARE_SHOT = { role: 'chest', toward: 'front', speed: 0.13 }
const circling: Hook = (ragdoll) => ragdoll.act('circleArms')
const inward: Hook = (ragdoll) => ragdoll.aim(ragdoll.part('chest').position, 1)

export const ACT_PROOFS: Proofs = {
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
  pinned: proof(less(ends('pelvis', 'front')), 1, UNASKED),
  blast: proof(ends('pelvis', 'back'), 0.5),
  // A steady stream toward its back: on its feet it leans into it (law 6, `leanInto`), its centre
  // a/ω² upstream, where the ground's push through its soles bears the stream's — its chest ends
  // toward its front, where the same body left alone stands upright. Its lean taken as the stream
  // comes on, by its ankles and its trunk (`leanGrows`), it takes no step: one carried it back
  // with the stream, its chest behind where it stood, and one that fell forward would pass the
  // measure alone.
  pushStream: proof(ends('chest', 'front'), 0.05, {
    keeps: {
      what: 'at its default speed it keeps its feet: it neither steps nor loses its balance',
      never: ['stumbled', 'lostBalance'],
    },
  }),
  // Floating as one nothing weighs on, it takes the posture of one (`weightless`): its hands afloat
  // before its chest, `weightless.reach` of its arm from its shoulders, its elbows folded some
  // 1.5 rad — where the same body left alone stands, its arms out straight as its animation holds
  // them.
  zeroG: proof(folds('lowerArm'), 0.4),
  // The world's water bears both up off their feet; afloat, it floats as one nothing weighs on, its
  // hands held out from it (`weightless.reach`), where the same body left alone in it loses its
  // balance and its fall's reflexes take it, its hands to its head. Read at their nearest over the
  // showing, not where they end: borne up by nothing, the body left alone never comes to rest in
  // its 3 s — its hand swings back off its head, 0.29 m from it at 2.5 s, 0.51 m half a second on
  // —, and that last frame of a swing moved 47 mm with the penetration slop alone, where up to
  // 2.5 s, its hand at its head, both slops read the same to 0.1 mm.
  buoyancy: proof(less(nearest('hand', 'head')), 0.2),
  // Sinking afloat, its elbows folded so; the same body left alone falls through the water with
  // its fall's reflexes, its arms near straight (`fall.elbowSoft`).
  underwater: proof(folds('lowerArm'), 0.4),
  parry: proof(ends('hand', 'up'), 0.15),
  // Beside the body left alone; where each palm lies on the chest, and its elbow's bend, are proven
  // whole by `ragdollBehaviourActsClutch.test.ts`.
  clutch: proof(closes('hand', 'chest'), 0.3),
  braceForImpact: proof(ends('hand', 'right', -1), 0.1),
  injuredOnGround: proof(closes('hand', 'chest'), 0.2),
  // Its snap folds it about the wound in its back: its chest bends back on its spine, where the
  // same push with no reaction of a shot does not.
  shotFromBehind: proof(bends('chest', 'back'), 0.05, { beside: 'hit', plain: BARE_SHOT }),
  punch: proof(reaches('head', 'left'), 0.03),
  // Shoved down the same stairs, its arms come about its head, where the same body, its guard at no
  // weight, braces its hands for the steps.
  rollDownStairs: proof(nearest('hand', 'head'), 0.1, UNASKED),
  holdBar: proof(is('gripping'), 1),
  aimSettings: proof(closes('hand', 'chest'), 0.1, { shown: { reach: 0.4 }, plain: {} }),
  strike: proof(reaches('hand', 'front'), 0.2),
  shoveOther: proof(reaches('hand', 'front', -1), 0.2),
  recoil: proof(reaches('hand', 'back'), 0.05),
  health: proof(ends('pelvis', 'down'), 0.03, { shown: { health: 0 } }),
  selfAvoidance: proof(closes('hand', 'chest', -1), 0.02, { first: inward }),
  injuredArm: proof(less(travels('hand')), 1, { first: circling }),
  // Its weight leant onto its left leg: two thirds and more of the lean `injured.lean` asks.
  injuredLeg: proof(ends('pelvis', 'left'), 0.035),
  fatigue: proof(ends('pelvis', 'down'), 0.05),
  knockout: proof(sooner, 1, { shown: { seconds: 0 }, plain: { seconds: 3 } }),
  headShot: proof(ends('head', 'down'), 0.5, UNASKED),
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
