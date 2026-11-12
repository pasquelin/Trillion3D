/**
 * What fits a ragdoll's behaviours to its body (`Ragdoll.tuning`, `RagdollAsset.tuning`): every
 * length, time, angle and rate its reflexes and commands are run with, each with its default and
 * bounds — its per-character parameters. A length is counted in the body's own measures
 * (`RagdollMeasures`: a child and a giant both step half a leg), so one table fits any body; the
 * page turns each into metres for the body it drives and hands the module the numbers
 * (`ragdollLayout.ts` RAGDOLL_TUNE), which holds the same table scaled for `RAGDOLL_REFERENCE_BODY`
 * until then (`packages/physics-jolt-wasm/src/layout.h`).
 *
 * One table for the runtime, `RAGDOLL_SCHEMA` (`../../llm/ragdollSchema.ts`) and an editor's
 * panel: a behaviour's group is listed by its name, a value by its unit and bounds.
 */

import { clamp } from '../../../../math/src/scalar/reals.ts'
import { GET_UP_WAIT, RAGDOLL_CONTROLS } from './ragdollSpec.ts'

/** What a tuning value is counted in: a plain number; a whole number of things; seconds; hertz;
 *  radians; radians a second; kilograms a cubic metre; megapascals; a length of the body's own —
 *  legs, arms, heights (`RagdollMeasures`) —; or a speed, in its legs a second. */
export type RagdollTuningUnit =
  | 'ratio'
  | 'count'
  | 'seconds'
  | 'hertz'
  | 'kilogramsPerCubicMetre'
  | 'megapascals'
  | 'radians'
  | 'radiansPerSecond'
  | 'legs'
  | 'arms'
  | 'heights'
  | 'legsPerSecond'

/** A tuning value's default, bounds and unit. */
export interface RagdollTuningSpec {
  /** The value a ragdoll runs on when neither its asset nor its page sets one, in `unit`. */
  readonly default: number
  /** The least it may be, in `unit`. */
  readonly minimum: number
  /** The most it may be, in `unit`. */
  readonly maximum: number
  /** What it is counted in: a length of the body's own is scaled to each body. */
  readonly unit: RagdollTuningUnit
}

/**
 * A body's own measures at rest, metres, which its lengths are counted in: `leg` from a hip's joint
 * to the sole, `arm` from a shoulder's joint to the hand's tip, `height` from the sole to the top
 * of the head. A leg with no foot ends at its calf's sole, an arm with no hand at its forearm's
 * tip; a body with no leg or no arm at all is given a person's share of its height for it
 * (`RAGDOLL_PROPORTIONS`).
 */
export interface RagdollMeasures {
  /** From its lowest capsule to the top of its head at rest, metres, along its model's up. */
  readonly height: number
  /** From a hip's joint down the knee's and the ankle's to the sole, metres — to its calf's
   *  sole, with no foot —: the legs' mean. */
  readonly leg: number
  /** From a shoulder's joint down the elbow's and the wrist's to the hand's tip, metres — to its
   *  forearm's tip, with no hand —: the arms' mean. */
  readonly arm: number
}

/** The adult the module's own table is scaled for, a ragdoll no page has tuned yet. */
export const RAGDOLL_REFERENCE_BODY: RagdollMeasures = { height: 1.75, leg: 0.93, arm: 0.77 }
/** A person's leg and arm as shares of the height (Drillis and Contini's segment lengths: thigh
 *  0.245, shank 0.246, ankle 0.039; upper arm 0.186, forearm 0.146, hand 0.108). */
export const RAGDOLL_PROPORTIONS = {
  /** A leg, from the hip's joint to the sole, as a share of the height: the leg a body with no
   *  leg is measured with (`RagdollMeasures.leg`). */
  leg: 0.53,
  /** An arm, from the shoulder's joint to the hand's tip, as a share of the height: the arm a
   *  body with no arm is measured with (`RagdollMeasures.arm`). */
  arm: 0.44,
} as const

const spec =
  (unit: RagdollTuningUnit) =>
  (value: number, minimum: number, maximum: number): RagdollTuningSpec => ({
    default: value,
    minimum,
    maximum,
    unit,
  })
const ratio = spec('ratio'),
  count = spec('count'),
  seconds = spec('seconds'),
  hertz = spec('hertz'),
  density = spec('kilogramsPerCubicMetre'),
  megapascals = spec('megapascals'),
  radians = spec('radians'),
  perSecond = spec('radiansPerSecond'),
  legs = spec('legs'),
  arms = spec('arms'),
  heights = spec('heights'),
  legSpeed = spec('legsPerSecond')

/** Every tuning value by behaviour, then by name: `default, minimum, maximum` in its unit. The
 *  order is the module's (`RAGDOLL_TUNING_NAMES`): a value is added at its group's end, a group at
 *  the table's end. */
export const RAGDOLL_TUNING = {
  /** The body's own answers, whatever the behaviour. */
  body: {
    /** Between what happens to it and its first willed answer — a step to catch its balance, its
     *  arms to its head, a hand to a wound, the head turned —: a person's 0.15 to 0.25 s. */
    reaction: seconds(0.15, 0, 2),
    /** How long an act (`Ragdoll.act`) takes to come on, and to go once let go of: a lean, a
     *  crouch, a curl eased in, never thrown. */
    ease: seconds(0.25, 0.02, 5),
  },
  /** `reflexes.balance`: standing on its feet. */
  balance: {
    /** The fastest its hips bend its trunk to hold its weight over its feet: a person's trunk
     *  swings 2 to 4 rad/s catching itself. */
    hipSpeed: perSecond(3, 0.5, 20),
    /** How far a standing leg reaches its ankle, a share of its length: a ready stance's knee,
     *  bent some 23° at 0.98 — near straight, its knee swings far as its hip moves. */
    legReach: ratio(0.98, 0.9, 0.999),
    /** How far its hips bend its trunk to its side, a share of how far forward: a person's bends
     *  some 0.1 to 0.25 rad sideways. */
    hipSide: ratio(0.4, 0, 1),
    /** How far its hips bend its trunk back, a share of how far forward. */
    hipBack: ratio(0.6, 0, 1),
  },
  /** `reflexes.teeter`: held back at a drop's edge. */
  teeter: {
    /** How far below the feet the ground must be missing for an edge: less is a step down. */
    drop: legs(0.45, 0.1, 10),
    /** How far back from the edge the body leans its weight. */
    lean: legs(0.12, 0, 0.5),
    /** How far past its feet its weight may run before it goes over. */
    reach: legs(0.15, 0, 1),
  },
  /** `reflexes.overWall`: going over a low wall as the balance is lost. */
  overWall: {
    /** How far ahead of the pelvis, along the fall, a wall is met. */
    reach: legs(0.6, 0.1, 2),
    /** The lowest top it goes over, above the feet: lower is stepped on or tripped over. */
    low: legs(0.5, 0.1, 1),
    /** How far the trunk bends over the wall's top. */
    bend: radians(0.9, 0, 1.6),
    /** The fastest it is turned about the wall's top. */
    spin: perSecond(3, 0, 10),
    /** What carries it along the fall, a share of its weight. */
    push: ratio(0.3, 0, 2),
    /** The longest it tries. */
    time: seconds(1.2, 0.1, 5),
  },
  /** `reflexes.windmill`: the arms circling as it falls far or teeters. */
  windmill: {
    /** The arms' rate for each rad/s the body spins. */
    gain: ratio(2, 0, 10),
    /** Their slowest and fastest rates: a person's 1 to 2.2 turns a second. */
    slow: perSecond(6.3, 0, 30),
    fast: perSecond(14, 0, 30),
    /** How far from the shoulder the hands aim to circle: spun fast, the arms fly out to their
     *  length. */
    reach: arms(0.85, 0.2, 1),
    /** How far one arm runs behind the other, and how far each circle leans out from the body's
     *  side. */
    phase: radians(0.5, 0, 3.14),
    spread: radians(0.35, 0, 1.5),
  },
  /** `lookAt`: the head turned to a point. */
  look: {
    /** The furthest the head turns from its animated turn. */
    most: radians(1.2, 0, 3.14),
    /** The fastest it turns: a person's head, 5 to 8 rad/s. */
    speed: perSecond(6, 0.1, 30),
    /** The share of the turn its neck takes, where it has one. */
    neck: ratio(0.4, 0, 1),
    /** How far it raises or bows the head, a share of `most`: a neck's flexion 50° and extension
     *  60° to a rotation of 80° (AAOS). */
    pitch: ratio(0.7, 0, 1.5),
    /** How near straight behind a point keeps the side the head is turned to: a head turned one
     *  way does not swing round the other as the point crosses behind it. */
    behind: radians(0.35, 0, 1.5),
  },
  /** `aim`: an arm pointed at a point, with what it holds. */
  aim: {
    /** How far out the hand is held: near straight, its elbow bent some 20°, so its hand comes
     *  to the line of sight with the wrist within a wrist's range. */
    reach: arms(0.98, 0.2, 1),
    /** The fastest the arm sweeps to its aim — and to what it reaches for (`grab`). */
    speed: perSecond(5, 0.1, 30),
    /** How far out the hand is held when the other hand supports what it aims with. */
    shouldered: arms(0.55, 0.2, 1),
    /** How long the arm takes to come up to its sweep's speed, and to slow from it: a person's
     *  pointing or reaching arm speeds up and slows down (Flash and Hogan's bell-shaped reach). */
    rise: seconds(0.35, 0.02, 2),
  },
  /** `grab`: a hand reaching for a point and gripping it. */
  grab: {
    /** How far a hand reaches. */
    reach: arms(1, 0.2, 1.5),
    /** How near its tip must come to grip. */
    near: arms(0.08, 0.01, 0.5),
    /** How far apart two hands take one point, each half of it to its side. */
    apart: arms(0.12, 0, 1),
    /** The gripping arms' muscle at full `pull`, a multiple of the page's: what lifts the body. */
    hang: ratio(8, 0, 40),
  },
  /** `shot`: a bullet's reactions. */
  shot: {
    /** How far the struck joint jerks at full `snap`, at the twitch's peak: a flinch, some ten
     *  degrees; each joint up to the pelvis jerks less, the other way. */
    snapAngle: radians(0.2, 0, 0.8),
    /** When the twitch peaks after the bullet; it has died away by some five times that. */
    snapTime: seconds(0.05, 0.02, 0.5),
    /** The share of the bullet's turning about the body's axis — its parts' masses about it and
     *  their own inertia — given to the whole body through a foot on the ground: half of it at
     *  full `spin`. */
    spinGain: ratio(1, 0, 4),
    /** The fastest it is turned so, and the time the turn is given over. */
    spinMost: perSecond(4, 0, 20),
    spinTime: seconds(0.15, 0.02, 2),
    /** How far the trunk doubles over a hit in the belly, and for how long. */
    gutsBend: radians(0.8, 0, 1.6),
    gutsTime: seconds(1.2, 0.1, 10),
    /** How long it still stands before it drops to its knees; sooner if its balance is lost. */
    kneesAfter: seconds(0.5, 0, 5),
    /** How long its knees take to fold, and how long it stays on them at full `knees`. */
    kneelFold: seconds(0.45, 0.1, 5),
    kneelTime: seconds(1.5, 0, 20),
    /** On its knees, how far its thighs lean back from upright — 0 kneels tall, more sits back
     *  toward its heels —, and how far its trunk stoops forward. */
    kneelSit: radians(0.3, 0, 1.2),
    kneelStoop: radians(0.12, 0, 0.6),
    /** How long the shot's arms react — a hand on the wound, both out, circling —, from the
     *  body's reaction on: in over a fifth of a second, out over its last three tenths. */
    holdWound: seconds(3, 0, 60),
    /** How long the head stays on the wound before it turns to where the bullet came from. */
    lookWound: seconds(0.7, 0, 10),
    /** Standing, its spin given, the fastest its stance turns back to the animation's heading: a
     *  person turning on the spot. Never none: a stance left turned would hold the shot on. */
    turnBack: perSecond(1.5, 0.1, 20),
  },
  /** `reflexes.getUp`: up again after a fall of its own. */
  getUp: {
    /** How long it lies at rest before it rises, by `1 - getUp` of it: none at a `getUp` of 1. */
    wait: seconds(GET_UP_WAIT, 0, 60),
    /** How long its drawn pose blends into the animation it rises by (`recover`'s). */
    blend: seconds(RAGDOLL_CONTROLS.recover.default, 0, 5),
  },
  /** `reflexes.writhe`: lying after its fall. */
  writhe: {
    /** How long its weak motion lasts at a `writhe` of 1, fading to none, before it relaxes:
     *  `writhe` of it at less. */
    time: seconds(3, 0, 30),
    /** How far each joint swings about the pose it lies in as the writhe begins. */
    angle: radians(0.35, 0, 1),
    /** How long the slowest joint's swing takes; each other joint swings at its own rate, up to
     *  twice as fast. */
    period: seconds(2.5, 0.2, 20),
    /** Its muscle at a `writhe` of 1, a share of the page's, fading with the motion. */
    tone: ratio(0.5, 0, 1),
  },
  /** `reflexes.stagger`: giving where a hit strikes it. */
  stagger: {
    /** How long the part struck takes to gather itself, its give fading to none. */
    time: seconds(0.4, 0.05, 5),
    /** The speed a blow would give the part struck — its impulse over its mass — at which it and
     *  those hanging from it give fully: 2 m/s on `RAGDOLL_REFERENCE_BODY`. */
    speed: legSpeed(2 / RAGDOLL_REFERENCE_BODY.leg, 0.1, 20),
    /** The share of `speed` a moving body's blow must give the part it strikes, and those
     *  hanging from it, to be a hit: below it, a touch — a foot set on a crate, a hand brushing a
     *  passing body. */
    struck: ratio(0.25, 0, 1),
  },
  /** A fall, whichever reflexes answer it: when it has landed. */
  fall: {
    /** Off its feet — across a wall, a rail, a car's bonnet —, how slowly its centre of mass must
     *  move, gathering no speed, for a quarter second for its fall to have landed however high it
     *  lies: 0.05 m/s on `RAGDOLL_REFERENCE_BODY`. */
    landStill: legSpeed(
      0.05 / RAGDOLL_REFERENCE_BODY.leg,
      0.01 / RAGDOLL_REFERENCE_BODY.leg,
      0.5 / RAGDOLL_REFERENCE_BODY.leg,
    ),
    /** The highest drop it lands on its feet: off the ground, its balance is lost once no foot
     *  has been down for longer than a fall from that height lasts — a step down, a kerb, a low
     *  wall jumped off are landed, its legs giving; thrown up faster than such a fall lands, it
     *  is lost as soon as a hop is past, as with 0. */
    land: legs(0.5, 0, 3),
  },
  /** Its muscles' own spring, whatever drives them. */
  muscle: {
    /** The rate of a muscle of strength 1, Hz, a weaker one's that share of it: 4 follows a pose
     *  loosely and gives under a hit; 10 is stiff, a body that barely gives. */
    frequency: hertz(4, 0.5, 30),
    /** Its damping, a share of the critical: 1 comes to its pose without swinging past it; less
     *  swings on, more creeps there. */
    damping: ratio(1, 0, 4),
  },
  /** `reflexes.balance`: the step that catches it. */
  step: {
    /** The longest step from the hip at a `balance` of 1, in the leg's lengths. */
    reach: ratio(0.8, 0.2, 1.2),
    /** How long a step takes, in the times its pendulum falls by (√(h / g), h its centre's
     *  height: 0.3 s for an adult), held between `shortest` and `longest`. */
    time: ratio(0.9, 0.3, 3),
    shortest: seconds(0.2, 0.05, 1),
    longest: seconds(0.45, 0.1, 2),
    /** How high the foot is lifted through a step, in the leg's lengths. */
    lift: ratio(0.08, 0, 0.5),
    /** The steps it takes in a row before its balance gives up: 0 never steps. */
    most: count(4, 0, 20),
  },
  /** `act('lean' | 'hipsLean' | 'forceLean')`: leaning its weight where it stands. */
  lean: {
    /** How far its weight goes the way it leans at a weight of 1 — never past what its feet
     *  hold. */
    reach: legs(0.12, 0, 0.5),
    /** How far its trunk bends that way — by the hips, the other way: the hips go, the trunk
     *  stays over the feet. */
    bend: radians(0.25, 0, 1),
    /** What pushes its trunk along a forced lean, a share of its weight: past what its ankles
     *  and hips hold, it steps that way. */
    force: ratio(0.06, 0, 1),
    /** How long a lean of its own way keeps one before it takes another. */
    period: seconds(1.5, 0.2, 20),
    /** How far its weight leans into what pushes it steadily (`act('force')`, `act('stream')`), at
     *  most: past it the push carries it, and it steps. */
    into: legs(0.3, 0, 0.6),
  },
  /** `act('crouch')`: down on its bent legs. */
  crouch: {
    /** How far its pelvis comes down at a weight of 1. */
    depth: legs(0.3, 0, 0.6),
    /** How far its trunk folds forward over its knees. */
    fold: radians(0.35, 0, 1.2),
  },
  /** `act('curl')`: curled up, off its feet. */
  curl: {
    /** How far its spine and its neck bend forward, its hips and its knees fold, at a weight of
     *  1: a person hugging their knees. */
    spine: radians(0.9, 0, 1.6),
    neck: radians(0.5, 0, 1),
    hips: radians(1.9, 0, 2.4),
    knees: radians(2.2, 0, 2.6),
    /** Its muscle while curled, a multiple of the page's. */
    tone: ratio(1.5, 0, 4),
  },
  /** `act('pedal')`: its legs cycling, off the ground. */
  pedal: {
    /** How fast a leg goes round, and how far its hip and its knee swing through a turn. */
    rate: perSecond(8, 0.5, 30),
    hip: radians(0.9, 0, 1.6),
    knee: radians(1.3, 0, 2.2),
    /** The legs' muscle while they pedal, a multiple of the page's. */
    tone: ratio(1.5, 0, 4),
  },
  /** `act('circleArms')`: its arms circling as asked, whatever its body does. */
  circle: {
    /** How fast they circle, how far from the shoulder the hands go, how far each circle leans
     *  out from the body's side, and how far one arm runs behind the other. */
    rate: perSecond(9, 0.5, 30),
    reach: arms(0.85, 0.2, 1),
    spread: radians(0.35, 0, 1.5),
    phase: radians(3.14, 0, 3.14),
  },
  /** `act('shiver')`: trembling, cold or afraid. */
  shiver: {
    /** How far each joint trembles, how fast, and its muscle then, a multiple of the page's. */
    angle: radians(0.08, 0, 0.3),
    rate: perSecond(60, 10, 200),
    tone: ratio(3, 0, 4),
  },
  /** `act('spasm')`: every muscle seized at once, a current through it. */
  spasm: {
    /** How far each joint jerks, how fast, its muscle then — a multiple of the page's —, and how
     *  far its back arches. */
    angle: radians(0.35, 0, 1.2),
    rate: perSecond(90, 10, 300),
    tone: ratio(3, 0, 4),
    arch: radians(0.3, 0, 1),
  },
  /** `act('flail')`: beating at its own body, staggering about, rolling once down. */
  flail: {
    /** How long a hand takes from one place on its body to the next, the arms' muscle then — a
     *  multiple of the page's —, what drives it about on its feet, a share of its weight, and how
     *  fast it rolls once it lies. */
    beat: seconds(0.22, 0.05, 2),
    tone: ratio(2.5, 0, 4),
    run: ratio(0.1, 0, 1),
    roll: perSecond(4, 0, 15),
  },
  /** `act('sway')`: dazed, swaying on its feet. */
  sway: {
    /** How far its weight wanders, how long one sway takes, how far its head hangs, the share of
     *  their muscle its arms and neck lose, and how many times slower it reacts. */
    reach: legs(0.07, 0, 0.3),
    period: seconds(2.6, 0.5, 20),
    droop: radians(0.45, 0, 1),
    slack: ratio(0.6, 0, 1),
    slow: ratio(2, 1, 10),
  },
  /** `act('flinch')`: recoiling from what comes at it. */
  flinch: {
    /** How long it lasts, how far its trunk bends away, and how far it ducks. */
    time: seconds(0.7, 0.1, 5),
    bend: radians(0.3, 0, 1),
    duck: legs(0.08, 0, 0.4),
  },
  /** `act('dodge')`: out of the way of what comes at it. */
  dodge: {
    /** How long it lasts, the speed its legs throw it aside at, over how long, how far its trunk
     *  bends away, and how far it ducks. */
    time: seconds(0.7, 0.1, 3),
    speed: legSpeed(1.1, 0, 5),
    push: seconds(0.18, 0.02, 1),
    bend: radians(0.45, 0, 1.2),
    duck: legs(0.15, 0, 0.5),
  },
  /** `act('yank' | 'drag' | 'lift')`: a part pulled by what holds it. */
  pull: {
    /** The most it is pulled by, a share of the body's weight, and how long a yank lasts. */
    force: ratio(1.6, 0, 10),
    time: seconds(0.25, 0.02, 2),
    /** How much the pulled limb gives, from 0 to 1: its muscles let it be drawn out. */
    give: ratio(0.7, 0, 1),
    /** How high a lift given neither a point nor a way raises its part. */
    lift: heights(0.25, 0, 5),
  },
  /** `act('blast')`: thrown by an explosion. */
  blast: {
    /** How far from it the push is down to a half, the share of the push that goes up, and how
     *  long the body stays stunned, its muscles gone. */
    reach: heights(2, 0.1, 50),
    lift: ratio(0.35, 0, 1),
    stun: seconds(1.2, 0, 20),
  },
  /** `act('stream')`: a wind, a jet of water. */
  stream: {
    /** What it weighs, kg/m³: 1.2 the air, 1000 water — each part is pushed as its side's area
     *  and the square of the stream's speed past it. */
    density: density(1.2, 0, 2000),
  },
  /** `act('weightless')`: floating, nothing weighing. */
  weightless: {
    /** Its muscle while it floats, a share of the page's, and how far its shoulders and its
     *  knees come up as nothing weighs on them: the posture a body takes in orbit. */
    tone: ratio(0.35, 0, 1),
    arms: radians(0.6, 0, 1.5),
    knees: radians(0.5, 0, 1.5),
  },
  /** `act('recoil')`: what it fires kicks back. */
  recoil: {
    /** How much the firing arm gives to the kick, from 0 to 1, the share of the kick that climbs,
     *  and how long the arm takes to come back. */
    give: ratio(0.6, 0, 1),
    climb: ratio(0.3, 0, 2),
    time: seconds(0.3, 0.05, 2),
  },
  /** `act('health')`: how much life is left in it. */
  health: {
    /** With none left: the share of its muscle it keeps, how many times slower it reacts, and
     *  how far it sags on its legs. */
    floor: ratio(0.35, 0, 1),
    slow: ratio(3, 1, 10),
    sag: legs(0.1, 0, 0.4),
  },
  /** `act('avoid')`: its hands kept out of its own body. */
  avoid: {
    /** How far from its trunk and its head a reaching hand is kept. */
    margin: arms(0.08, 0, 0.5),
  },
  /** `act('injuredArm' | 'injuredLeg')`: a limb it spares. */
  injured: {
    /** The share of its muscle the limb loses at a weight of 1, and how far the body leans its
     *  weight off an injured leg. */
    weak: ratio(0.85, 0, 1),
    lean: legs(0.06, 0, 0.3),
  },
  /** `act('fatigue')`: tiring. */
  fatigue: {
    /** Worn out: the share of its muscle it has lost, how far it sags on its legs, and how far
     *  its trunk stoops. */
    weak: ratio(0.6, 0, 1),
    sag: legs(0.12, 0, 0.4),
    stoop: radians(0.3, 0, 1),
  },
  /** `act('afloat')`: in water. Afloat, its limbs take the weightless body's posture
   *  (`weightless`). */
  water: {
    /** What slows it, kg/m³: 1000 water, some 1700 mud — each part under the surface is slowed
     *  as its side's area and the square of its speed through it. */
    density: density(1000, 0, 20000),
  },
  /** `act('strike')`: a hand thrown at a point. */
  strike: {
    /** How long the blow lasts, out and back: a jab's 0.3 to 0.5 s. */
    time: seconds(0.4, 0.1, 3),
    /** The striking arm's muscle, a multiple of the page's: what throws the hand. */
    tone: ratio(6, 0, 40),
    /** How far its weight goes behind the blow. */
    lean: legs(0.06, 0, 0.5),
  },
  /** Its joints breaking: none does until `strength` is set. */
  fracture: {
    /** The bending its joints stand, as the stress in a round beam as thick as the thinner of the
     *  two parts a joint joins (radius `r`): a joint whose limits hold more than
     *  `strength · π r³ / 4` over `time` breaks — at 2, an adult's elbow near 100 N·m, its knee
     *  near 200, its hip near 800. 0: none breaks, and what was broken is whole again. */
    strength: megapascals(0, 0, 1000),
    /** How far past each of its limits a broken joint turns. */
    give: radians(1, 0, Math.PI),
    /** How long a joint takes a blow over: what its limits hold is evened over it, a hard stop's
     *  one step read as the flesh's twentieth of a second, whatever the step. */
    time: seconds(0.05, 0, 1),
  },
} as const satisfies Record<string, Record<string, RagdollTuningSpec>>

/** A behaviour that holds tuning values (`RAGDOLL_TUNING`). */
export type RagdollTuningGroup = keyof typeof RAGDOLL_TUNING
/** A ragdoll's tuning: each value of `RAGDOLL_TUNING`, in its unit. */
export type RagdollTuningValues = {
  // Over the table's own keys, never a list of its names: each group keeps its comment there.
  -readonly [G in keyof typeof RAGDOLL_TUNING]: { [N in keyof (typeof RAGDOLL_TUNING)[G]]: number }
}
/** Some of a ragdoll's tuning: what an asset or a page sets, the rest left as it is. */
export type RagdollTuningPatch = {
  readonly [G in keyof typeof RAGDOLL_TUNING]?: {
    readonly [N in keyof (typeof RAGDOLL_TUNING)[G]]?: number
  }
}

const GROUPS = RAGDOLL_TUNING as Record<string, Record<string, RagdollTuningSpec>>
/** Every value's group, name and unit, in the order the module holds them: read once. */
const VALUES = Object.entries(GROUPS).flatMap(([group, values]) =>
  Object.entries(values).map(([name, { unit }]) => ({ group, name, unit })),
)
/** Every value's `group.name`, in the order the module holds them. */
export const RAGDOLL_TUNING_NAMES: readonly string[] = VALUES.map(
  ({ group, name }) => `${group}.${name}`,
)
/** How many values a tuning holds: the floats of RAGDOLL_TUNE. */
export const RAGDOLL_TUNING_COUNT = RAGDOLL_TUNING_NAMES.length

/**
 * The spec of a tuning value: its default, bounds and unit.
 * @param name - The value's `group.name`, one of `RAGDOLL_TUNING_NAMES`.
 * @returns Its entry of `RAGDOLL_TUNING`.
 */
export function tuningSpec(name: string): RagdollTuningSpec {
  const dot = name.indexOf('.')
  return GROUPS[name.slice(0, dot)]![name.slice(dot + 1)]!
}

/**
 * A ragdoll's tuning at its defaults.
 * @returns Every value of `RAGDOLL_TUNING` at its default, a new object the caller may change.
 */
export function defaultTuning(): RagdollTuningValues {
  const tuning: Record<string, Record<string, number>> = {}
  for (const [group, values] of Object.entries(GROUPS)) {
    const made: Record<string, number> = (tuning[group] = {})
    for (const [name, value] of Object.entries(values)) made[name] = value.default
  }
  return tuning as RagdollTuningValues
}

/** A value a tuning patch names, as `RAGDOLL_TUNING` reads it: its group, its name, the value given
 *  and its spec — `null` for a name the group lacks —; a group the table lacks, or whose values
 *  are no object, is one entry of `name` and `spec` `null`. */
export interface RagdollTuningEntry {
  readonly group: string
  readonly name: string | null
  readonly value: unknown
  readonly spec: RagdollTuningSpec | null
}

/**
 * Each value `patch` names, against the table: a group or a name of the table's own, never one
 * every object inherits (`constructor`) — what `patchTuning` sets and `checkRagdollTuning` checks.
 * @param patch - Values by behaviour then by name, as a page or a file gives them.
 * @returns Each value given; a group none of the table's, or not values by name, once.
 */
export function* tuningEntries(patch: object): Generator<RagdollTuningEntry> {
  for (const [group, values] of Object.entries(patch as Record<string, unknown>)) {
    const specs = Object.hasOwn(GROUPS, group) ? GROUPS[group] : null
    if (!specs || !values || typeof values !== 'object') {
      yield { group, name: null, value: values, spec: null }
      continue
    }
    for (const [name, value] of Object.entries(values))
      yield { group, name, value, spec: Object.hasOwn(specs, name) ? specs[name] : null }
  }
}

/**
 * Sets in `tuning` each value `patch` names, held within its bounds; a value that is no finite
 * number, a group or a name the table lacks, is left out (`checkRagdollTuning` names them).
 * @param tuning - The values to change, every one of `RAGDOLL_TUNING` (`defaultTuning`).
 * @param patch - The values to set, by behaviour then by name.
 * @returns Whether any value changed.
 */
export function patchTuning(tuning: RagdollTuningValues, patch: RagdollTuningPatch) {
  const into = tuning as Record<string, Record<string, number>>
  let changed = false
  for (const { group, name, value, spec } of tuningEntries(patch)) {
    if (!spec || typeof value !== 'number' || !Number.isFinite(value)) continue
    const held = clamp(value, spec.minimum, spec.maximum)
    if (into[group]![name!] === held) continue
    into[group]![name!] = held
    changed = true
  }
  return changed
}

/**
 * What one unit of a tuning value is for a body: metres for a length of its own, metres a second
 * for a speed in its legs a second, 1 for the others.
 * @param unit - The value's unit.
 * @param measures - The body's measures, metres (`Ragdoll.measures`).
 * @returns The factor that turns the value into the module's.
 */
export function tuningScale(unit: RagdollTuningUnit, measures: RagdollMeasures) {
  if (unit === 'legs' || unit === 'legsPerSecond') return measures.leg
  if (unit === 'arms') return measures.arm
  return unit === 'heights' ? measures.height : 1
}

/**
 * A tuning as the module reads it (`ragdollLayout.ts` RAGDOLL_TUNE): each length in metres for a
 * body, in `RAGDOLL_TUNING_NAMES`' order.
 * @param tuning - Every value, in its unit.
 * @param measures - The body's measures, metres (`Ragdoll.measures`).
 * @param into - Where the floats are written: `RAGDOLL_TUNING_COUNT` of them, a new array by
 *  default.
 * @returns `into`.
 */
export function scaledTuning(
  tuning: RagdollTuningValues,
  measures: RagdollMeasures,
  into: Float32Array = new Float32Array(RAGDOLL_TUNING_COUNT),
) {
  const held = tuning as Record<string, Record<string, number>>
  for (let at = 0; at < VALUES.length; at++) {
    const { group, name, unit } = VALUES[at]
    into[at] = held[group]![name]! * tuningScale(unit, measures)
  }
  return into
}
