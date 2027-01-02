/**
 * What fits a ragdoll's behaviours to its body (`Ragdoll.tuning`, `RagdollAsset.tuning`): every
 * length, time, angle and rate its reflexes and commands are run with, each with its default and
 * bounds — its per-character parameters. A length is counted in the body's own measures
 * (`RagdollMeasures`: a child and a giant both step half a leg), so one table fits any body; the
 * page turns each into metres for the body it drives and hands the module the numbers
 * (`ragdollLayout.ts` RAGDOLL_TUNE), which holds the same table scaled for `RAGDOLL_REFERENCE_BODY`
 * until then (`packages/physics-jolt-wasm/drivers/jolt/world/layout.h`).
 *
 * One table for the runtime, `RAGDOLL_SCHEMA` (`../../llm/ragdollSchema.ts`) and an editor's
 * panel: a behaviour's group is listed by its name, a value by its unit and bounds.
 */

import { HALF_PI, TAU } from '../../../../math/src/constants.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { RAGDOLL_CONTROLS } from './ragdollSpec.ts'

/** What a tuning value is counted in: a plain number; a whole number of things; seconds; hertz;
 *  radians; radians a second; radians a second each second; kilograms a cubic metre; megapascals;
 *  a length of the body's own — legs, arms, heights (`RagdollMeasures`) —; or a speed, in its legs
 *  a second. */
export type RagdollTuningUnit =
  | 'ratio'
  | 'count'
  | 'seconds'
  | 'hertz'
  | 'kilogramsPerCubicMetre'
  | 'megapascals'
  | 'radians'
  | 'radiansPerSecond'
  | 'radiansPerSecondSquared'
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

/** A body's measures at rest (`RagdollMeasures`, `Ragdoll.measures`) and where its soles stand from
 *  its root part, metres: what a page stages a scene by about the body — a step's edge before its
 *  toes, a floor under its soles. */
export interface RagdollBodyMeasures extends RagdollMeasures {
  /** How high its root part's origin stands over its lowest point at rest, along its model's up:
   *  its soles that far under its root part while it stands as at rest. */
  readonly stand: number
  /** How far ahead of its root part's origin the front of its soles reaches at rest — its feet's,
   *  its calves' with no foot —, along its front (its up across the line from its left hip to its
   *  right one); 0 for a body with neither. */
  readonly toe: number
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

/** The maker of a value's spec in `unit`: its default, its least and its most — the tuning's, and
 *  a staging's (`RAGDOLL_STAGING`). */
export const spec =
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
  perSecondSquared = spec('radiansPerSecondSquared'),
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
    /** The most of an act that ends by itself — a flinch, a dodge, a yank — its coming on and its
     *  going each take, a share of its whole time: it comes and goes within it. */
    easeShare: ratio(0.25, 0.05, 0.5),
    /** How far its model may be carried by one pose before its bodies are put on the animation at
     *  once, never pulled there by their muscles: farther, the page moved it — a teleport —; a
     *  metre for `RAGDOLL_REFERENCE_BODY`. A limp body keeps where it lies. */
    teleport: legs(1 / RAGDOLL_REFERENCE_BODY.leg, 0.1, 100),
    /** How far over what it stands, kneels or leans on a part still touches it — a sole the ground,
     *  a knee the floor, its chest a wall —: 0.03 m on `RAGDOLL_REFERENCE_BODY`. */
    touchGap: legs(0.03 / RAGDOLL_REFERENCE_BODY.leg, 0.001, 0.2),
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
    /** How far its hips bend its trunk once it has taken all the momentum it can. */
    hipBend: radians(0.5, 0.05, 1.5),
    /** How fast its trunk straightens once its capture point is back within its feet, giving that
     *  momentum back, a share of the speed it bent at. */
    straighten: ratio(0.5, 0.05, 2),
    /** How far past its feet its weight may be asked to stand, a share of its soles' rounding:
     *  leant further, it would never stand steady. */
    leanWithin: ratio(0.5, 0, 1),
    /** With no sole down, the least time before its balance is lost — a hop's, a sole or two
     *  lifted —, however short the drop it would land (`fall.land`). */
    aloft: seconds(0.15, 0, 1),
    /** Off the ground longer than this, its feet are let go of to hang under it — a hop, not a sole
     *  lifted a step or two —, and how long a leg let go of takes to come to hang there. */
    letGo: seconds(0.05, 0, 0.5),
    hang: seconds(0.1, 0.01, 1),
    /** How far its pelvis drops under its stance, a share of its legs, before its balance is
     *  lost: its knees give way. */
    dropLost: ratio(0.35, 0.05, 1),
    /** Standing steady: slower than `steadySpeed` over the floor it stands on — 0.15 m/s on
     *  `RAGDOLL_REFERENCE_BODY` — for `steadyTime`, its stagger is over. */
    steadySpeed: legSpeed(0.15 / RAGDOLL_REFERENCE_BODY.leg, 0, 1 / RAGDOLL_REFERENCE_BODY.leg),
    steadyTime: seconds(0.5, 0.05, 5),
    /** How upright its trunk stands, the cosine of its tilt from where it is asked to stand: under
     *  it — 0.5, 60° — its balance is lost; within it a trained landing takes the ground on its feet,
     *  comes up out of a roll, and a body carried is set down on its feet. */
    upright: ratio(0.5, -0.5, 0.99),
    /** How far a planted sole rises over where it was planted, none touching the ground, before its
     *  feet are let go of as a hop's: 0.06 m on `RAGDOLL_REFERENCE_BODY`. */
    liftOff: legs(0.06 / RAGDOLL_REFERENCE_BODY.leg, 0, 0.5),
  },
  /** `reflexes.teeter`: held back at a drop's edge. */
  teeter: {
    /** How far below the feet the ground must be missing for an edge: less is a step down. */
    drop: legs(0.45, 0.1, 10),
    /** How far back from the edge the body leans its weight. */
    lean: legs(0.12, 0, 0.5),
    /** How far past its feet its weight may run before it goes over. */
    reach: legs(0.15, 0, 1),
    /** How long its weight stands back from the edge before its teeter is over. */
    back: seconds(0.3, 0, 3),
    /** How long its arms take to come to their circling at an edge, and to leave it. */
    circle: seconds(0.2, 0.02, 2),
    /** Finding the edge's line: how far aside a second line runs, a share of its leg — else how far
     *  behind the step its line is turned about, turned `turn` either way —; and the shortest step
     *  still worth taking toward an edge, a share of its leg. */
    aside: ratio(0.15, 0.02, 1),
    turn: radians(0.6, 0.1, 1.5),
    least: ratio(0.1, 0, 1),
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
    /** How near level a face's normal stands to be a wall's: the sine of its angle from level,
     *  0.5 within 30°. */
    level: ratio(0.5, 0, 1),
    /** How fast across up the body must go toward a wall to go over it: 0.3 m/s on
     *  `RAGDOLL_REFERENCE_BODY`. */
    speed: legSpeed(0.3 / RAGDOLL_REFERENCE_BODY.leg, 0, 3 / RAGDOLL_REFERENCE_BODY.leg),
    /** How far behind the face its top is looked for, a share of `reach`. */
    behind: ratio(0.15, 0.01, 1),
    /** How far its knees tuck going over; its trunk's and legs' muscle then, a multiple of the
     *  page's; and how long its turn about the top takes to come. */
    tuck: radians(1, 0, 2),
    tone: ratio(1.5, 0, 10),
    rise: seconds(0.25, 0.01, 2),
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
    /** Falling with time, how fast its trunk is asked to turn toward upright for each radian it
     *  tilts, rad/s: its arms circle, and its legs pedal, the other way, its total turning its own
     *  — a person or a cat righting itself in the air, some 4. 0, the default: they take its spin
     *  alone. */
    right: ratio(0, 0, 20),
    /** How fast its legs pedal as its arms circle in the air, a share of their rate: about its
     *  hips, as `act('pedal')` pedals them, the turn across its hips' axis alone — a person's some
     *  0.5. 0, the default: they hang as the fall leaves them. */
    legs: ratio(0, 0, 2),
    /** How far its hips and its knees fold in the air while it tilts a quarter turn or more from
     *  upright, less the nearer it comes: tucked, the rest of it turns the faster for its arms'
     *  circling — straight again to land; a person's some 0.6. 0, the default: none. */
    tuck: radians(0, 0, 1.6),
    /** The turn to come upright lying off the plane its arms circle in — let go on its side —, it
     *  first twists about its length as a falling cat does, its whole turning its own: its upper
     *  body turned this far against its hips through its spine, its hands in at its chest, then
     *  back, its arms out — a person's trunk turns 30 to 45° each way, some 0.7. 0, the default: it
     *  never twists. */
    trunkTwist: radians(0, 0, 1.2),
    /** How long each half of a twist takes: out, then back. */
    twistTime: seconds(0.25, 0.1, 1),
    /** How far its legs part at the hips as its upper body twists out, together as it turns
     *  back: their weight held wide turns the hips the less. */
    apart: radians(0.5, 0, 1),
    /** Whether its circle's axis follows the way it turns: 1, the axis it turns about across its
     *  trunk in a fall — or tips over at an edge —, kept while it turns slower than `still`; 0, the
     *  default, its shoulders' axis, read anew at each step. */
    follow: count(0, 0, 1),
    /** A fall leaves its arms time to circle when no impact comes within this many topples — a
     *  standing body's fall onto its chest, √(2h / g), h the chest's height —: a topple braces. */
    topple: ratio(1.15, 0, 5),
    /** Below this turning across its trunk, its arms keep the way — and, following it, the axis —
     *  they turned. */
    still: perSecond(0.2, 0, 5),
    /** The fastest the circling's rate changes, rad/s each second: arms at rest come to a turn a
     *  second in a sixth of a second, and go through rest as long to turn the other way. What the
     *  arms take coming up to speed is a balance's lever too. */
    accel: perSecondSquared(40, 1, 200),
    /** The second arm runs its whole `phase` behind the first once the circle runs at the rate its
     *  spin sets — at this one at least —, less before: level with the first at rest. */
    lagRate: perSecond(1, 0.1, 10),
    /** The circling shoulders' and elbows' muscle at windmill 1, multiples of the page's. */
    arm: ratio(2, 0, 10),
    elbow: ratio(1.5, 0, 10),
    /** How far the turn that brings a body in the air upright may lie about its trunk from its
     *  hips' axis for it to need no twist: its tangent, 0.364 at 20°. */
    within: ratio(0.364, 0, 5),
    /** The tilt from what its trunk is turned toward past which it is tucked wholly (`tuck`). */
    tuckTilt: radians(HALF_PI, 0.1, 3.14),
    /** How far a circling elbow points back from its hand's way round, a share of how far it points
     *  out to its side: bent as a circling arm is. */
    bend: ratio(0.3, 0, 1),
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
    /** The aiming shoulder's muscle, a multiple of the page's — a reaching one's too (`grab`). */
    arm: ratio(2.5, 0, 40),
    /** The aiming elbow's muscle, a multiple of the page's — a reaching one's too (`grab`). */
    elbow: ratio(2, 0, 40),
    /** The aiming wrist's muscle, a multiple of the page's: what turns what it holds onto the point. */
    wrist: ratio(2.5, 0, 40),
    /** The shoulder's muscle of the hand on a weapon's support, a multiple of the page's. */
    supportArm: ratio(2, 0, 40),
    /** The elbow's muscle of the hand on a weapon's support, a multiple of the page's. */
    supportElbow: ratio(1.5, 0, 40),
    /** How far round a shoulder points its arm from its own way out — ahead, turned halfway to its
     *  side —: across the chest past the front, straight up and down, out past its side to some
     *  thirty degrees behind it, a shoulder's own range, never round behind the back. */
    cone: radians(1.45, 0.3, 3.14),
    /** The least a hand is held out for a point near it, a share of its arm's length from the
     *  shoulder to the wrist. */
    nearest: ratio(0.3, 0.05, 1),
    /** How far off its shoulder-to-wrist line an animated elbow stands, a share of its upper arm,
     *  for its aim to bend it that way: nearer, the animation holds the arm straight, and the elbow
     *  bends the way its joint bends it. */
    elbowBent: ratio(0.05, 0, 0.5),
    /** Every arm a reflex or an act poses: bent less than `hingeFrom` from straight, it bends as its
     *  turns are given; past it, its upper arm rolls so its elbow bends about its hinge, wholly from
     *  `hingeFull` — never as soon: their bounds keep the one under the other. */
    hingeFrom: radians(0.5, 0, 0.9),
    hingeFull: radians(1, 1, 3),
    /** The farthest every arm a reflex or an act poses reaches its wrist from its shoulder, a share
     *  of its arm's length from the shoulder to the wrist — a hand brought before it, a guard, a
     *  brace —: short of straight, its elbow keeps the side it bends to. */
    farthest: ratio(0.95, 0.5, 1),
    /** The farthest an arm reaching as far as it can goes — an aim's, a grip's pull, a hand on what
     *  it holds, pressing or swimming —, a share of its arm's length from the shoulder to the
     *  wrist: near straight. */
    straight: ratio(0.98, 0.5, 1),
  },
  /** `grab`: a hand reaching for a point and gripping it. */
  grab: {
    /** How far a hand reaches. */
    reach: arms(1, 0.2, 1.5),
    /** How near its tip must come to grip. */
    near: arms(0.08, 0.01, 0.5),
    /** How far apart two hands take one point, each half of it to its side. */
    apart: arms(0.12, 0, 1),
    /** The gripping arms' muscle at full `pull`, a multiple of the page's: what lifts the body —
     *  each joint that many times what holds its own limb out. On a 70 kg body with a person's
     *  arms, 8 gives its elbows what lifts 0.9 of its weight, its shoulders 2.9: a pull-up stops
     *  short at the elbows; a person who does a few pull-ups some 12. */
    hang: ratio(8, 0, 40),
    /** How far off a surface a reaching hand holds its end while its arm sweeps there, in its end's
     *  widths: it comes onto what it grabs from off it, never knocking it away. */
    hover: ratio(1, 0, 5),
    /** How fast it lets its end down onto the surface, a multiple of the speed its sweep closes at:
     *  slowing onto it as a person lays a hand on a thing. */
    letDown: ratio(2, 0.1, 20),
    /** The least a standing body takes to let its end down that far: what its swing carried its arm
     *  past its place is spent by then. */
    landTime: seconds(0.25, 0.02, 2),
    /** How much of the way from its shoulder to its grip a full `pull` draws the shoulder. */
    pullShare: ratio(0.8, 0, 1),
    /** How far out to its side a reaching or gripping arm's elbow points, a share of down — an act's
     *  arm holding or driving what it holds, and the hand on a weapon's support, too. */
    elbowOut: ratio(0.5, 0, 2),
    /** How far apart a grip's two ends may part — moved apart while it waited paused or asleep, or
     *  one put elsewhere at once —, in `near`s, before it opens and its hand reaches again rather
     *  than the joint yanking them together. */
    parted: ratio(2, 1, 10),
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
    /** How far each joint up from the struck one twitches, a share of the one below's, the other
     *  way; and how much more than the page's its joints' muscle is at the twitch's peak. */
    snapFade: ratio(0.6, 0, 1),
    snapTone: ratio(2, 0, 10),
    /** The share of the bullet's turning the ground lends a standing body through a foot on it
     *  (`spinGain` scales it on); off its feet, none. */
    spinFooted: ratio(0.5, 0, 1),
    /** Doubling over: how long it takes to come, the share of `gutsTime` it fades over at its end,
     *  and how far its pelvis sinks at full `guts`, a share of its thigh and shin. */
    gutsOnset: seconds(0.15, 0.01, 2),
    gutsFade: ratio(0.3, 0.01, 1),
    gutsSink: ratio(0.08, 0, 0.5),
    /** How nearly from in front a belly shot comes to double it over: the cosine between the way
     *  back to the shooter and the body's front. */
    frontShot: ratio(0.3, -1, 1),
    /** The arms' reaction: how long it takes to come and to go, and how long before a fall's
     *  impact it yields to the brace. */
    armsIn: seconds(0.2, 0.01, 2),
    armsOut: seconds(0.3, 0.01, 2),
    armsYield: seconds(0.3, 0.01, 2),
    /** The arm's muscle with its hand on the wound, as a multiple of the page's times the world's
     *  step: 4 at a 60 Hz step — from there on a joint's spring is as stiff as the step resolves —,
     *  what holds the arm there by itself where no hold carries its weight, falling or on its knees. */
    woundTone: seconds(4 / 60, 0, 1),
    /** How far behind the trunk's middle a wound is on its back, out of a hand's reach from the
     *  front, a share of the trunk's radius. */
    backDepth: ratio(0.5, 0, 2),
    /** The arms held out for the fall: their shoulders' and elbows' muscle, multiples of the page's;
     *  and the speed across up under which the body is not yet on its way down and they go out the
     *  way the bullet pushes it: 0.3 m/s on `RAGDOLL_REFERENCE_BODY`. */
    outArm: ratio(2.5, 0, 10),
    outElbow: ratio(1, 0, 10),
    outSpeed: legSpeed(0.3 / RAGDOLL_REFERENCE_BODY.leg, 0, 2 / RAGDOLL_REFERENCE_BODY.leg),
    /** Kneeling: its legs' and trunk's muscle as a multiple of the page's times the world's step
     *  (`woundTone`'s: 4 at a 60 Hz step); how far ahead of upright its thighs swing as its knees go
     *  forward; how far it has sagged forward as its time on its knees ends, at least; the share of
     *  a gut shot's fold its trunk's line turns by. */
    kneelTone: seconds(4 / 60, 0, 1),
    kneelAhead: radians(0.35, 0, 1.2),
    kneelSag: radians(0.15, 0, 1),
    foldSeen: ratio(0.5, 0, 1),
    /** The ground's push that brings its hips over its knees: a spring's rate, and the most it gives,
     *  a share of its weight — what feet push with before they slip. */
    kneelPushHz: hertz(1.5, 0.1, 10),
    kneelPush: ratio(0.4, 0, 2),
    /** On its knees, the tilt past which its trunk falls on — the cosine of it from upright, 0.5 at
     *  60° —; the speed along up under which its pelvis has landed: 0.5 m/s on
     *  `RAGDOLL_REFERENCE_BODY`; and how long past its fold it is given to land, and past its time
     *  there to tip over. */
    kneelTilt: ratio(0.5, -1, 1),
    kneelLanded: legSpeed(0.5 / RAGDOLL_REFERENCE_BODY.leg, 0, 3 / RAGDOLL_REFERENCE_BODY.leg),
    kneelLate: seconds(0.8, 0, 5),
    /** How near the ground its knees come to have landed on them, in its shin's radii. */
    kneelKnee: ratio(2.5, 0.5, 10),
  },
  /** `reflexes.getUp`: up again after a fall of its own. */
  getUp: {
    /** How long it lies at rest before it rises, by `1 - getUp` of it: none at a `getUp` of 1;
     *  once a rise by its own muscles lay back, the whole of it, `retry` times longer for each more
     *  in a row. */
    wait: seconds(2, 0, 60),
    /** How long its drawn pose blends into the animation it rises by (`recover`'s). */
    blend: seconds(RAGDOLL_CONTROLS.recover.default, 0, 5),
    /** How many times longer it waits again for each more rise by its own muscles lain back in a
     *  row: a body too weak to rise tries less and less often; 1 tries at its plain wait. */
    retry: ratio(2, 1, 8),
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
    /** Its relaxed muscle once the writhe has faded, a share of the page's. */
    relax: ratio(0.05, 0, 1),
    /** How much faster each of four joints in a row swings than the one before, a share of the
     *  slowest's rate, and how far its swing's phase runs on from the one before: the motion never
     *  repeats in step. */
    spread: ratio(0.37, 0, 2),
    phase: radians(1.7, 0, 6.28),
    /** At rest once every part moves slower than `restSpeed` — 0.08 m/s on
     *  `RAGDOLL_REFERENCE_BODY` — and `restSpin` for `restTime`; moved again `stir` times faster, or
     *  for as long, it lies anew: a contact's jitter leaves it at rest. */
    restSpeed: legSpeed(
      0.08 / RAGDOLL_REFERENCE_BODY.leg,
      0.01 / RAGDOLL_REFERENCE_BODY.leg,
      1 / RAGDOLL_REFERENCE_BODY.leg,
    ),
    restSpin: perSecond(0.8, 0.05, 10),
    restTime: seconds(0.5, 0.05, 5),
    stir: ratio(3, 1, 20),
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
    /** The share of its muscle a full yield takes from the part struck and those hanging from it —
     *  their hold all of it —, fading over `time`. */
    muscle: ratio(0.8, 0, 1),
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
     *  is lost as soon as a hop is past, as with 0 — an asked hop's flight (`act('hop')`) it
     *  waits out however high. Falling, what bears it — its legs, its hands down — brakes it as
     *  hard as it reacts once it comes onto them as fast as such a drop lands: it comes down no
     *  faster than a landing its legs take. */
    land: legs(0.5, 0, 3),
    /** How strongly it reacts as it falls, all its fall's reflexes at once: its arms bracing, its
     *  head guarded, its arms circling and its legs pedalling in the air, its writhing once down,
     *  each by its own strength (`Ragdoll.reflexes`) times this, and the muscle it falls with — 0
     *  a dead fall, its muscles slack; 1 each reflex as strong as its own. */
    reactions: ratio(1, 0, 1),
    /** A falling body's muscle at full `reactions`, a share of the page's: its shape kept loosely,
     *  its knees giving; and the share of its weight its legs and its hands down carry as it comes
     *  onto them slowly, more the faster it comes (`land`). */
    tone: ratio(0.35, 0, 2),
    /** The bracing arms at brace 1: its shoulders' and elbows' muscle, multiples of the page's;
     *  its elbows' once the impact comes — its shoulders' too once a hand is down —; and how long
     *  before the impact its elbows give. */
    braceArm: ratio(2.5, 0, 10),
    braceElbow: ratio(1, 0, 10),
    elbowSoft: ratio(0.3, 0, 2),
    braceSoon: seconds(0.1, 0, 1),
    /** Its head is guarded when, off its feet — on them it topples about its soles, its head coming
     *  down with its chest —, its own impact comes within `protectTime`, no later than its chest's
     *  by `headFirst`; its chin drops `chin`; its hands stand `guardAhead` past its head toward what
     *  comes, and `guardSide` of that beside it — 0.12 m on `RAGDOLL_REFERENCE_BODY`. */
    protectTime: seconds(0.8, 0, 3),
    headFirst: seconds(0.03, 0, 0.5),
    chin: radians(0.6, 0, 1.2),
    guardAhead: legs(0.12 / RAGDOLL_REFERENCE_BODY.leg, 0, 0.5),
    guardSide: ratio(0.5, 0, 2),
    /** How near the ground a hand or a leg's end comes to touch it — 0.03 m on
     *  `RAGDOLL_REFERENCE_BODY` —; and how long with no hand down it tumbles on, its brace lost, to
     *  brace anew. */
    touch: legs(0.03 / RAGDOLL_REFERENCE_BODY.leg, 0, 0.2),
    braceLost: seconds(0.3, 0, 3),
    /** How long a standing body's guard takes to come up, and to go down. */
    guardRise: seconds(0.15, 0.01, 2),
    /** Landed once fallen or `longest` into its fall: slower than `landSpeed` — 0.5 m/s on
     *  `RAGDOLL_REFERENCE_BODY` — for `landTime`. */
    landSpeed: legSpeed(
      0.5 / RAGDOLL_REFERENCE_BODY.leg,
      0.05 / RAGDOLL_REFERENCE_BODY.leg,
      3 / RAGDOLL_REFERENCE_BODY.leg,
    ),
    landTime: seconds(0.25, 0.02, 3),
    longest: seconds(3, 0.5, 30),
    /** Its root dropped this far under where its model holds it, a share of its standing height,
     *  it has fallen — on its own feet, on its knees, riding a bed, not —; back within `risen` of
     *  it, it has not. */
    fallen: ratio(0.5, 0.05, 1),
    risen: ratio(0.25, 0, 1),
    /** How long its arms guard its head after a hit on it, from a reaction after the hit. */
    headGuard: seconds(0.8, 0.05, 10),
  },
  /** Its muscles' own spring, whatever drives them. */
  muscle: {
    /** The rate of a muscle of strength 1, Hz, a weaker one's that share of it: 4 follows a pose
     *  loosely and gives under a hit; 10 is stiff, a body that barely gives. */
    frequency: hertz(4, 0.5, 30),
    /** Its damping, a share of the critical: 1 comes to its pose without swinging past it; less
     *  swings on, more creeps there. */
    damping: ratio(1, 0, 4),
    /** The rate a hold of 1 springs a part back toward its target at, critically damped, its
     *  weight carried: at 3 a held part does not sag, and a hit of 5 m/s moves it some 10 cm. */
    hold: hertz(3, 0.1, 30),
    /** The torque a muscle of strength 1 gives at most, in multiples of what its limb's weight makes
     *  about its joint held out straight: at 3 it holds its limb out against three times its
     *  weight. */
    loads: ratio(3, 0.5, 20),
    /** The friction a joint with no motor turns against, a share of that same load: a plain
     *  ragdoll's limbs come to rest rather than swinging on. */
    friction: ratio(0.02, 0, 1),
    /** How many times each step the solver works its joints' and its parts' contacts' speeds — 0
     *  the world's own, 10 —: more holds a light part on a heavy one together under a hard blow
     *  or a hang, and costs each step. */
    velocitySteps: count(20, 0, 64),
    /** How many times each step the solver puts its joints' and contacts' places right — 0 the
     *  world's own, 2 —: what keeps a part on its joint under a load its own mass is small for. */
    positionSteps: count(4, 0, 64),
    /** The error at which a muscle that bears a load — a limb pressing on the ground, an arm
     *  holding what it carries — gives its whole torque: a tensed muscle stiffens with the torque
     *  it holds, some 3 to 5 N·m a radian for each N·m, whatever its limb weighs. A limb that bears
     *  nothing keeps its rate (`frequency`), as soft as its muscle. */
    give: radians(0.25, 0.02, 2),
  },
  /** `reflexes.balance`: the step that catches it, and the one that closes its stance after. */
  step: {
    /** The longest step from the hip at a `balance` of 1, in the leg's lengths — never farther
     *  than its leg stands on, its pelvis let down less than `balance.dropLost`. With how far the
     *  leg it leaves stands from its hip, the stride past that foot by which it reads what any
     *  steps could ever catch. */
    reach: ratio(0.8, 0.2, 1.2),
    /** How long a step takes, in the times its pendulum falls by (√(h / g), h its centre's
     *  height: 0.3 s for an adult), held between `shortest` and `longest` — and no longer than the
     *  leg it leaves the body on bears it: shoved harder, it steps quicker, down before its centre
     *  takes that leg's hip past where it stands on its ankle, its pelvis let down
     *  `balance.dropLost`. */
    time: ratio(0.9, 0.3, 3),
    shortest: seconds(0.2, 0.05, 1),
    longest: seconds(0.45, 0.1, 2),
    /** How high the foot is lifted through a step, in the leg's lengths. */
    lift: ratio(0.08, 0, 0.5),
    /** The steps in a row that do not gain on its capture point — none finding it less far past
     *  its soles than a step before it in the stumble had — before its balance gives up: a
     *  stumble whose steps gain goes on however many it takes; 0 never steps. */
    most: count(4, 0, 20),
    /** How far past what its trunk's and arms' momentum bring back its capture point goes before
     *  it steps: 0.01 m on `RAGDOLL_REFERENCE_BODY`. */
    slack: legs(0.01 / RAGDOLL_REFERENCE_BODY.leg, 0, 0.1),
    /** The swinging leg's hold, a multiple of the page's: it carries its foot through the step — a
     *  muscle's, which moves the body's centre none. */
    hold: ratio(2, 0, 10),
    /** The share of a step its target follows the capture point for; the share of its time over
     *  which its foot climbs to a higher landing, and of its way over which it comes down to a lower
     *  one. */
    retarget: ratio(0.6, 0, 1),
    climb: ratio(0.4, 0.05, 0.5),
    /** Which leg steps: the one on its capture point's side once that point stands past `aside` of
     *  its stance's width from its middle; else the farther one — the two within `even` of that
     *  width as far, the one that did not step last. */
    aside: ratio(0.25, 0, 2),
    even: ratio(0.1, 0, 1),
    /** How far along its sole, from its ankle to its far end, what a step up comes down on must
     *  stand under it as high: 0, the default, none — its foot comes down on whatever its ankle's
     *  ground is, a lip or a bar as well; 1 its toes too: over a lip narrower than its sole the step
     *  goes on level, to be stopped by it. */
    onto: ratio(0, 0, 1),
    /** How near in height two grounds are one level: a sole's far end on its ankle's ground, a rise
     *  under it a step up: 0.01 m on `RAGDOLL_REFERENCE_BODY`. */
    sameLevel: legs(0.01 / RAGDOLL_REFERENCE_BODY.leg, 0, 0.1),
    /** How wide about a sole's end the ground under it is proved at least — the half side of the
     *  square its casts stand at —; half of it, how far that end moves, across up or along it,
     *  still on what was proved. An end moving on farther than that in the four world steps a proof
     *  casts is proved over as many spans as its way over them asks, as far as its sole's cast
     *  reaches; past that, looked for by one cast a step: 0.01 m on `RAGDOLL_REFERENCE_BODY`. */
    groundSpan: legs(0.01 / RAGDOLL_REFERENCE_BODY.leg, 0.001, 0.1),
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
    /** How far before its chest's surface its hands are held, curled: 4 cm on
     *  `RAGDOLL_REFERENCE_BODY`. */
    off: legs(0.04 / RAGDOLL_REFERENCE_BODY.leg, 0, 0.2),
    /** How far to its own side of the chest's middle each hand held before the chest is —
     *  curled, or carried —, in the chest's radii. */
    apart: ratio(0.5, 0, 2),
  },
  /** `act('pedal')`: its legs cycling, off the ground. */
  pedal: {
    /** How fast a leg goes round, and how far its hip and its knee swing through a turn. */
    rate: perSecond(8, 0.5, 30),
    hip: radians(0.9, 0, 1.6),
    knee: radians(1.3, 0, 2.2),
    /** The legs' muscle while they pedal, a multiple of the page's. */
    tone: ratio(1.5, 0, 4),
    /** How far round its turn a knee folds most after its hip comes up: a sixth of a turn. */
    lead: radians(TAU / 6, 0, Math.PI),
  },
  /** `act('circleArms')`: its arms circling as asked, whatever its body does. */
  circle: {
    /** How fast they circle, how far from the shoulder the hands go, how far each circle leans
     *  out from the body's side, and how far one arm runs behind the other. */
    rate: perSecond(9, 0.5, 30),
    reach: arms(0.85, 0.2, 1),
    spread: radians(0.35, 0, 1.5),
    phase: radians(3.14, 0, 3.14),
    /** The circling shoulders' and elbows' muscle, multiples of the page's: what swings the arm
     *  round — a windmill's. */
    arm: ratio(2, 0, 4),
    elbow: ratio(1.5, 0, 4),
  },
  /** `act('shiver')`: trembling, cold or afraid. */
  shiver: {
    /** How far each joint trembles, how fast, and its muscle then, a multiple of the page's. */
    angle: radians(0.08, 0, 0.3),
    rate: perSecond(60, 10, 200),
    tone: ratio(3, 0, 4),
    /** How much faster than the first each joint trembles, a share of its rate for each of its
     *  rank's steps (its rank mod 3), and how far behind the one before its tremble runs: no two
     *  joints together. */
    spread: ratio(0.23, 0, 1),
    phase: radians(1.7, 0, TAU),
  },
  /** `act('spasm')`: every muscle seized at once, a current through it. */
  spasm: {
    /** How far each joint jerks, how fast, its muscle then — a multiple of the page's —, and how
     *  far its back arches. */
    angle: radians(0.35, 0, 1.2),
    rate: perSecond(90, 10, 300),
    tone: ratio(3, 0, 4),
    arch: radians(0.3, 0, 1),
    /** How much faster than the first each joint jerks, a share of its rate for each of its rank's
     *  steps (its rank mod 4), and how far behind the one before its jerk runs. */
    spread: ratio(0.31, 0, 1),
    phase: radians(2.3, 0, TAU),
  },
  /** `act('flail')`: beating at its own body, staggering about, rocking once down. */
  flail: {
    /** How long a hand takes from one place on its body to the next, the arms' muscle then — a
     *  multiple of the page's —, what its legs drive it about by on its feet, a share of its
     *  weight, and how far its trunk rocks about its length each way, a beat each way, once it
     *  lies: its muscles against the ground roll it. */
    beat: seconds(0.22, 0.05, 2),
    tone: ratio(2.5, 0, 4),
    run: ratio(0.1, 0, 1),
    roll: radians(0.6, 0, 1.2),
    /** How far before a part's surface a beating hand lands: 4 cm on `RAGDOLL_REFERENCE_BODY`. */
    off: legs(0.04 / RAGDOLL_REFERENCE_BODY.leg, 0, 0.2),
    /** How far behind the one hand the other beats, a share of a beat. */
    apart: ratio(0.5, 0, 1),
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
    /** How fast its weight wanders across its front, a share of the rate it wanders along it, and
     *  how far ahead that wander starts. */
    across: ratio(0.62, 0.1, 3),
    phase: radians(1.3, 0, TAU),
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
    /** How fast its rope rings as the whole body hangs on it, critically damped: soft enough to
     *  be solved with the body's joints, a hanging body sagging some 7 mm on it at 6. */
    hertz: hertz(6, 1, 60),
    /** The share of its most pull (`force`) under it over which its reel slows to a stop. */
    ease: ratio(0.25, 0.01, 1),
  },
  /** `act('blast')`: thrown by an explosion. */
  blast: {
    /** How far from it the push is down to a half, the share of the push that goes up, and how
     *  long the body stays stunned, its muscles gone. */
    reach: heights(2, 0.1, 50),
    lift: ratio(0.35, 0, 1),
    stun: seconds(1.2, 0, 20),
    /** The share of its muscle the blast takes at once, coming back over `stun`. */
    weak: ratio(0.8, 0, 1),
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
    /** The share of its weight taken off it — weightless, or borne by the water it is in — from
     *  which it floats: no balance, no landing. */
    floats: ratio(0.5, 0.05, 1),
    /** How far from its shoulder a floating hand is held, a share of its arm; how far its hips
     *  fold, a share of its knees'; how far out to its side each hand floats, and how far back
     *  its elbow points, shares of a length 1 along its right and its front. */
    reach: ratio(0.7, 0.2, 1),
    hips: ratio(0.5, 0, 1),
    apart: ratio(0.2, 0, 1),
    elbows: ratio(0.3, 0, 1),
  },
  /** `act('recoil')`: what it fires kicks back. */
  recoil: {
    /** How much the firing arm gives to the kick, from 0 to 1, the share of the kick that climbs,
     *  and how long the arm takes to come back. */
    give: ratio(0.6, 0, 1),
    climb: ratio(0.3, 0, 2),
    time: seconds(0.3, 0.05, 2),
    /** The farthest the kick draws an aiming wrist back, a share of its arm. */
    far: ratio(0.4, 0, 1),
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
    /** The share of a limb's strength past whose loss it is spared: no reflex nor act poses it —
     *  it drags. */
    spared: ratio(0.5, 0, 1),
  },
  /** `act('fatigue')`: tiring. */
  fatigue: {
    /** Worn out: the share of its muscle it has lost, how far it sags on its legs, and how far
     *  its trunk stoops. */
    weak: ratio(0.6, 0, 1),
    sag: legs(0.12, 0, 0.4),
    stoop: radians(0.3, 0, 1),
  },
  /** `act('afloat')`: how a body behaves in the world's water (`world.physics.water`) — which alone
   *  bears it up, slows it and, mud (its `yield` and `suction`), holds it. Afloat, its limbs take the
   *  weightless body's posture (`weightless`). As made, its feet step through it as on dry ground. */
  water: {
    /** The most a leg pulls its sole out of it with, a share of its weight as its strength leaves
     *  it: past what the medium holds its leg by, that leg stays — it steps no more with it. */
    pull: ratio(0.5, 0, 2),
    /** How far over its surface a body standing in it lifts each foot as it steps — wading, its
     *  steps as much longer as its foot's way is, its arms out as when wary of its footing
     *  (`slip.arms`): 0, the default, steps through it as on dry ground. */
    wade: legs(0, 0, 0.5),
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
     *  two bones a joint joins (radius `r`: its part's capsule's, narrowed by `density`): a joint
     *  whose limits hold more than `strength · π r³ / 4` over `time` breaks — at 2, an adult's
     *  elbow near 100 N·m, its knee near 200, its hip near 800. A material's strength: the same on
     *  a thin body and a thick one. 0: none breaks, and what was broken is whole again. */
    strength: megapascals(0, 0, 1000),
    /** How far past each of its limits a broken joint turns. */
    give: radians(1, 0, Math.PI),
    /** How long a joint takes a blow over: what its limits hold is evened over it, a hard stop's
     *  one step read as the flesh's twentieth of a second, whatever the step. */
    time: seconds(0.05, 0, 1),
    /** A person's mean density, kg/m³ — some 1000 —: a part whose capsule holds its mass more
     *  thinly — drawn round a fat or muscular build, clothes, armour — has its bone's radius
     *  narrowed by the square root of the ratio, as thick as that mass would be at this density; a
     *  denser part keeps its capsule's. 0: none is narrowed, every bone its capsule's. */
    density: density(0, 0, 3000),
  },
  /** A part's own pose (`RagdollPartControl.pose`): a turn the page asks of its joint. */
  pose: {
    /** The fastest a joint turns to the pose asked of it, and back once it is let go of: a
     *  person's deliberate limb moves at 2 to 5 rad/s. */
    speed: perSecond(3, 0.1, 30),
  },
  /** `act('oneLeg')`, and a hop on one leg or a step onto a beam: the leg held up. */
  oneLeg: {
    /** How far the leg held up has its thigh raised forward, and its knee folded back: its foot
     *  a quarter of a leg up behind it at the defaults, a person's stance on one foot. */
    hip: radians(0.35, 0, 1.6),
    knee: radians(1.4, 0, 2.4),
    /** How far its arms spread from its sides, up from hanging, as it balances on one foot. */
    arms: radians(0.9, 0, 1.6),
    /** How far out of the support of the sole it stands on its capture point may stand for the
     *  other foot to leave the ground, a share of that support's rounding: its weight is over it. */
    within: ratio(0.5, 0, 2),
  },
  /** `act('hop')`: small hops. */
  hop: {
    /** How high it hops: its legs straighten against the ground at a constant push that takes it
     *  off at √(2·g·height), no faster than their strongest push gives over its crouch
     *  (`roll.brake`, as its strength leaves it: a weaker body hops lower) and no higher than a
     *  drop its legs take (`fall.land`); its flight its balance waits out. A person's small hop
     *  clears 5 to 10 cm. */
    height: legs(0.08, 0, 0.5),
    /** How far along its way a hop carries it in the air. */
    reach: legs(0.15, 0, 1.5),
    /** How long it takes to crouch before it pushes off, and how far it crouches: its push then
     *  lasts 2·depth / its takeoff speed, some 0.15 s for an adult. */
    crouch: seconds(0.2, 0.05, 1),
    depth: legs(0.1, 0, 0.4),
    /** How far its feet are drawn up toward its hips at the top of its flight, its knees
     *  folding, and let down again to land — its knees then giving as a landing on its feet's
     *  do (`roll.brake`, `roll.rise`). */
    tuck: legs(0.12, 0, 0.5),
  },
  /** `act('staggerWalk')`: the gait it walks with, no clip — a drunk's at the defaults; a worn-out
   *  body's another set of these numbers, its stoop its fatigue's (`exhaustedWalk`). A leg weaker
   *  than the other — spared,
   *  `act('injuredLeg')` — it limps on, its stance on it short (`limpWalk`). */
  gait: {
    /** How far ahead of its centre of mass its weight is led along its way: its pace — some
     *  half the lead times its pendulum's rate, √(g / h), in metres a second. */
    lead: legs(0.5, 0, 1.5),
    /** How long its steps take, a multiple of `step.time`'s: its cadence. */
    swing: ratio(1.3, 0.5, 3),
    /** How high its feet are lifted, a multiple of `step.lift`'s: under 1, they drag. */
    lift: ratio(0.8, 0, 2),
    /** How far from its middle its feet land, a multiple of where its animation holds them: over
     *  1, a wide base. */
    base: ratio(1.6, 0, 3),
    /** How far its weight sways across its way, as a way of its own wanders (`sway.period`). */
    sway: legs(0.15, 0, 0.5),
    /** How much each step's lead and time vary at random, a share of them. */
    irregular: ratio(0.4, 0, 1),
    /** How many times slower it answers: late corrections. */
    slow: ratio(2, 1, 10),
    /** How far its trunk is bowed forward. */
    bow: radians(0.1, 0, 1),
    /** How much shorter a limp leaves the other leg's step, a share of what the weaker leg lacks
     *  of the other's strength. */
    limp: ratio(0.5, 0, 1),
  },
  /** `act('beam')`: on a narrow beam. */
  beam: {
    /** How far its arms spread from its sides, up from hanging: a person on a beam holds them
     *  out near level. */
    arms: radians(1.4, 0, 1.6),
  },
  /** `reflexes.balance` on ground its soles slip on: a planted sole holds what its contact's
   *  friction holds — the mean of its own and the ground's —, no more; past it, it slides, and the
   *  body grows wary of its footing, calm again over `calm`. */
  slip: {
    /** How far it lowers its stance, its knees bent, once wary of its footing. */
    crouch: legs(0.06, 0, 0.3),
    /** How far its arms spread from its sides, up from hanging, while wary: a person on ice holds
     *  them out some 45°. */
    arms: radians(0.8, 0, 1.6),
    /** How long its steps take while wary, a multiple of `step.time`'s: quick steps — each landed
     *  no farther from its centre of mass than its grip lets a leg lean. */
    quick: ratio(0.7, 0.3, 1),
    /** How high its feet are lifted while wary, a multiple of `step.lift`'s: under 1, a shuffle. */
    lift: ratio(0.5, 0, 1),
    /** How long it stays wary once its feet hold again. */
    calm: seconds(2, 0.1, 20),
    /** How much of a blow low on a leg it stands on — its shin, its foot — its planted sole takes
     *  along its ground: 0 none, its leg takes it all; 1 all of it, the sole thrown off its plant past
     *  what its friction holds, as a kick sweeps a leg. */
    sweep: ratio(0, 0, 1),
    /** How much of its balance's push off the ground it feels against its planted soles' grip,
     *  beside its weight, felt whole: a sole slips where its weight with that share of the push
     *  and its weight with the whole of it both lean past its grip. 0, the default, none — no push
     *  slips a sole its weight alone does not, and on ground leaning past their grip none slips
     *  while the push down that slope — leaning into a pull up it — brings the whole within their
     *  grip; 1 all of it, no more than the friction the world meets them with. Past it they slide,
     *  as a swept sole does (`sweep`), and it grows wary. An act's push off the ground (a dodge, a
     *  run) is held to their grip whatever this is. */
    felt: ratio(0, 0, 1),
    /** How far a planted foot lies on a slope under it, turned from up onto the ground's normal
     *  within its ankle's limits: 0, the default, none — it keeps the turn it was planted at, on
     *  its heel or its toes; 1 laid on it. */
    slope: ratio(0, 0, 1),
  },
  /** `reflexes.balance` with a step caught by what it did not look for: a swinging foot held back
   *  by what stands in its way. */
  trip: {
    /** How far behind where its step aims it a swinging foot is held, against what stands in its
     *  way, before it is caught. */
    lag: legs(0.1, 0.02, 0.5),
    /** How long the caught foot takes to come down where it was stopped: a person lowers it in
     *  some 0.1 s. */
    lower: seconds(0.1, 0.03, 0.5),
    /** How long the step that answers it takes, a multiple of its own: a quick recovery step. */
    quick: ratio(0.75, 0.3, 1),
    /** How high that step lifts its foot, a multiple of `step.lift`'s, risen early as over a kerb:
     *  what it clears of what caught the other. */
    lift: ratio(1.8, 1, 4),
    /** How much of how far its swinging foot lags behind its step it feels: 0, the default, none —
     *  what stands in its way stops its foot unfelt, its step going on as it can; 1 all of it: held
     *  back past `lag`, it is caught. */
    felt: ratio(0, 0, 1),
  },
  /** `act('dangle')`: hanging by its hands, stilling its swing. */
  dangle: {
    /** Its trunk's and its legs' muscle while it hangs, a multiple of the page's: 0 hangs limp, 1
     *  a person's, 2 tense. */
    tone: ratio(1, 0, 4),
    /** How far its hips fold and its knees bend as it draws its legs up while it swings down: let
     *  down again as it swings up, a pendulum lengthened at its bottom and shortened at its ends
     *  gives up its swing — the opposite of pumping a swing. A person's hanging knee raise: some
     *  80° at the hips, 85° at the knees; the higher, the more each swing gives up. */
    hips: radians(1.4, 0, 2),
    knees: radians(1.5, 0, 2.4),
    /** The swing, from hanging still, past which it works against it wholly — less against a
     *  smaller one, which it lets be: a body at rest hanging straight. A few degrees. */
    swing: radians(0.05, 0.02, 1.5),
    /** How sharply its legs switch between drawn up and let down, the share of its swing's top
     *  speed its centre's speed along what it feels as down is read against: they come up through
     *  the ends of its swing and down through its bottom each over about this share of a half
     *  swing. */
    sharp: ratio(0.25, 0.05, 1),
  },
  /** `act('mantle')`: up over a ledge from hanging by its hands. */
  mantle: {
    /** How long its pull up to its hands takes to come on (its arms' strength: `grab.hang`), and
     *  its press over them after: a pull-up's 1 to 2 s. */
    pull: seconds(1.2, 0.3, 5),
    press: seconds(0.8, 0.2, 5),
    /** How far its trunk leans over the ledge as it presses. */
    lean: radians(0.6, 0, 1.4),
    /** How far in from the edge it sets its knee and its foot on the top. */
    reach: legs(0.25, 0.05, 1),
    /** How long it strains, its body come no further up, before it gives up and hangs. */
    give: seconds(1.5, 0.2, 20),
    /** How far under its hands its shoulders stand once its chest is up to them, a share of its
     *  arm: from there it presses over them. */
    under: ratio(0.3, 0, 1),
    /** How far out to its side a pressing arm's elbow points, a share of a length 1 along its
     *  right, back from the ledge. */
    elbow: ratio(0.3, 0, 1),
    /** How much higher its body — its shoulders, a stepping sole — must come within `give` for it
     *  to strain on, a share of its leg. */
    rises: ratio(0.0125, 0.001, 0.2),
    /** How far from its grips' height a ledge's top it pulls up onto may stand, a share of its
     *  leg: past it, there is no top there — a bar. */
    top: ratio(0.3, 0.05, 1),
  },
  /** Every grip of its hands (`grab`, and the acts that grip): as made, a hand holds whatever it
   *  grips and never tires; a person's hand holds a little past its weight (`load`) and tires
   *  under what it bears (`tire`), resting as it bears less. */
  grip: {
    /** How much of a fresh hand's hold a pull of its body's weight under standard gravity takes:
     *  past its whole hold, the hand opens. 0 holds whatever it grips, by load never opening nor
     *  tiring; a person's some 0.9: a hand holds a little past its weight. A grab's own `strength`,
     *  when set, holds no more. */
    load: ratio(0, 0, 10),
    /** How fast a hand tires: the share of its endurance it loses a second bearing its whole
     *  hold, (f − light) / (1 − light) of that bearing a share f of it, which then gives after
     *  (1 − f)·(1 − light) / (tire·(f − light)) s. 0 never tires; a person's some 0.03 (with a
     *  person's `load`): half its hold kept some 40 s, its weight by both hands most of a minute,
     *  by one a few seconds. */
    tire: hertz(0, 0, 1),
    /** The share of its strength under which a hold never tires, and rests: some 15 %. */
    light: ratio(0.15, 0, 0.45),
    /** How long a spent grip takes to be fresh again, bearing nothing. */
    rest: seconds(60, 1, 600),
  },
  /** `act('ladder')`: climbing a ladder. */
  ladder: {
    /** How long after a limb's move the next one begins, at a speed of 1: a person's 0.4 to
     *  0.8 s, some 0.3 m/s up. */
    pace: seconds(0.5, 0.15, 5),
    /** How high over its shoulders its hands take their first rung. */
    reach: arms(0.6, 0, 1),
    /** How far apart its hands hold a rung, and its feet stand on one. */
    apart: arms(0.5, 0, 1.5),
    stance: legs(0.25, 0, 1),
    /** How high over its feet its hips are held, a share of its leg: near straight on the rung it
     *  stands on. */
    stand: ratio(0.92, 0.5, 1),
    /** How far behind the rungs its hips are held: its trunk close to the ladder. */
    close: legs(0.3, 0.05, 1),
    /** How high over its rung a foot comes before it is set down, and how far behind the rungs,
     *  past its sole's reach toward them, it goes on its way: clear of the one it passes. */
    lift: legs(0.08, 0, 0.5),
    /** How much of its weight one leg lifts on a rung, its hip and knee no stronger than that on
     *  its thigh's and its shin's lengths; the leg on its way to its rung is held as strongly. */
    strength: ratio(0.8, 0, 4),
    /** Where a foot stands on its rung, back from it, a share of its sole's reach from its ankle:
     *  the ball of its foot. */
    ball: ratio(0.5, 0, 1),
    /** The share of a foot's move's time that goes by before it is set down onto its rung, once
     *  over it. */
    over: ratio(0.7, 0.1, 0.9),
    /** How long a limb has to find its hold — its hands their first rung — before its rung is
     *  struck from the ladder, missing or broken, or it gives up taking to it: so many moves'
     *  time (`pace`), and so many of its reaction times more. */
    paces: ratio(3, 1, 10),
    reactions: ratio(6, 0, 20),
  },
  /** A fall from a height taken as a trained person takes it: its feet first, its legs giving,
   *  rolled out of past what they take, the ground met with its arms and legs past what a roll
   *  takes. */
  roll: {
    /** How far it has learnt to land: 0 lands as any body does — braced, collapsing past
     *  `fall.land` —, 1 a trained person's landing; its legs' depth (`absorb`) and the speed it
     *  comes up from (`up`) are this share of a trained person's. */
    skill: ratio(0, 0, 1),
    /** How far its hips come down at most as its legs take a landing on its feet: a deep squat's
     *  0.4 to 0.5 of a leg. */
    absorb: legs(0.45, 0.1, 0.8),
    /** The strongest its two legs push together, a multiple of its weight under standard gravity,
     *  as its strength and its weaker leg leave it, shared with what it carries: a person's 3 to 5
     *  landing on purpose. Every push its legs give — a landing's brake, a hop, its balance's and a
     *  dodge's or a run's push off the ground — no more. With `absorb`, it takes standing a drop of
     *  absorb × (brake − 1): 1 m on an adult. */
    brake: ratio(3.5, 1.5, 8),
    /** The fastest along the ground it lands and stays on its feet: past it, it rolls along its
     *  way. */
    run: legSpeed(1.6, 0, 10),
    /** How far from upright its trunk may stand as it touches down for its legs to take the
     *  landing: a person lands on its feet within some 30°; past it, it rolls out of it. */
    upright: radians(0.5, 0, 1.05),
    /** The fastest it lands and still comes up out of its roll: some 8 m/s on an adult, a drop
     *  of 3.5 m. Past it, it meets the ground with its arms and legs, rolls with the impact and
     *  stays down. */
    up: legSpeed(9, 0, 30),
    /** How long before it meets the ground — its soles' touch, or its chest's impact were it sooner
     *  — its legs come down under it to land, its arms circling on rather than reaching for the
     *  ground. */
    ready: seconds(0.3, 0.05, 1),
    /** How far its trunk turns about its length as it rolls, the shoulder of its side forward:
     *  the roll goes over that shoulder and across its back, never over its head. */
    twist: radians(0.4, 0, 1),
    /** The longest a roll lasts: past it, or slowed before it is round, it lies. */
    time: seconds(1.5, 0.3, 5),
    /** How long it takes at least to rise from its crouch once on its feet again — landed, out of
     *  a roll, up on a ledge or off a ladder, set down from a carry —; up off all fours by its own
     *  muscles, `rise.pace` instead. */
    rise: seconds(0.5, 0.1, 3),
    /** Slower than this along the ground — 0.2 m/s on `RAGDOLL_REFERENCE_BODY` —, a roll goes
     *  along its front: no way of its own. */
    way: legSpeed(0.2 / RAGDOLL_REFERENCE_BODY.leg, 0, 2 / RAGDOLL_REFERENCE_BODY.leg),
  },
  /** `act('wallSlide')`: driven back against a wall, slid down it to sit. */
  wallSlide: {
    /** How far behind it, moving back, a wall is looked for from its chest. */
    reach: legs(0.5, 0.1, 2),
    /** The share of its weight each leg's hip and knee still carry as they give: under a half they
     *  fold under it, the slower the more they carry. */
    give: ratio(0.25, 0, 1),
    /** How long its hips and knees take to fold to its seat. */
    time: seconds(1.2, 0.2, 5),
    /** How far its hips and knees are folded sat against the wall: knees up at the defaults, a
     *  person's seat on the ground, some 80° at the hips and 90° at the knees. */
    hips: radians(1.4, 0, 2),
    knees: radians(1.6, 0, 2.4),
    /** Its trunk's and its neck's muscle as it slides, a multiple of the page's: the trunk kept
     *  along the wall, the head off it. */
    tone: ratio(1.5, 0, 4),
    /** How far its head is bowed forward off the wall. */
    chin: radians(0.3, 0, 1),
    /** The slowest it is driven across the ground for a wall to be looked for — behind it, or
     *  ahead toward one it staggers to (`act('wallPush')`): a body standing still, or swaying,
     *  looks for none. */
    driven: legSpeed(0.35, 0.05, 2),
  },
  /** `act('wallPush')`: hands put on a wall it staggers toward. */
  wallPush: {
    /** How far ahead of its chest, beyond what its speed carries it over a reaction, a wall is
     *  looked for: a wall an arm and a step away is one it reaches. */
    reach: arms(1.5, 0.5, 4),
    /** The most each arm pushes off the wall with, a share of its weight, each joint no stronger
     *  than that on its bone's own length: what stops it, then sends it back over its feet. A
     *  person's two arms stop a stagger at some 0.3 to 0.8 of their weight. */
    strength: ratio(0.3, 0, 1),
    /** How far its elbows give on the wall, taking its speed, before its hands hold: met faster
     *  than its arms stop it over that, it takes the wall on its forearms. */
    give: arms(0.35, 0.05, 0.8),
    /** How far its head is turned away as it takes the wall on its forearms. */
    turn: radians(1, 0, 1.4),
  },
  /** `act('rise')`, and `getUp` with no clip: up from lying by its own muscles. */
  rise: {
    /** The share of its weight each arm lifts, and each leg, each joint no stronger than that
     *  share on its bone's own length: a person pushes up from the ground at some 0.6 to 0.8 of
     *  their weight on two limbs; less, it is slower, and past what lifts it, it lies back. */
    strength: ratio(0.4, 0, 1.5),
    /** How long each move takes to come — over onto its front, up on its arms, its knees under
     *  it —, and up off all fours onto its feet at the least: a person's whole rise, 2 to 4 s. */
    pace: seconds(0.5, 0.15, 3),
    /** How long it strains on a move before it lies back, too weak for it. */
    give: seconds(1.5, 0.3, 10),
    /** How far its trunk turns about its length as it rolls over onto its front. */
    twist: radians(0.6, 0, 1.2),
    /** How far its knees fold on its hands and knees, each thigh hanging plumb from its hip, and
     *  the knee it draws up to turn over: some 90°. */
    kneel: radians(1.6, 0.8, 2.2),
    /** Read by nothing: its rise draws no foot up to set it forward; on all fours, its balance
     *  takes it up, and a foot forward from there is a step of that balance. */
    lunge: radians(1.9, 1, 2.4),
    /** How far from facing straight down its pelvis's front may stand for it to lie on its front:
     *  past it, it turns over first — the crawl's too. */
    prone: radians(1.05, 0.3, 1.5),
    /** How high its shoulders come up on its arms before its knees come under it. */
    arms: arms(0.6, 0.3, 1),
    /** How high its pelvis comes up on its knees, both its soles down, before its balance takes it
     *  up off all fours. */
    hips: legs(0.35, 0.15, 0.7),
    /** Read by nothing: its rise sets no foot down ahead of its hip; on all fours, both its soles
     *  down, its balance takes it up, and a foot forward from there is a step of that balance. */
    foot: legs(0.12, 0, 0.4),
    /** Read by nothing: its trunk is not brought up on its knees; its balance brings it up with
     *  its pelvis. */
    upright: radians(0.6, 0.2, 1),
    /** How far ahead of its shoulder a hand is planted to push up on. */
    hand: arms(0.15, 0, 0.5),
  },
  /** `act('crawl')`: on its front along the ground. */
  crawl: {
    /** How far ahead of its shoulder a hand reaches, a share of its arm to its hand's tip. */
    reach: ratio(0.7, 0.2, 1),
    /** How long one stroke takes — an arm's reach and pull, the other side's knee drawn up and
     *  pushed —: a wounded crawl's 0.6 to 1.2 s, a few tenths of a metre a second. */
    cadence: seconds(0.9, 0.3, 3),
    /** The share of its weight a pulling arm and a pushing leg carry, each joint no stronger than
     *  that on its bone's length. */
    strength: ratio(0.5, 0, 2),
    /** How far a pushing leg's hip is drawn up beside it, its knee out. */
    knee: radians(1.2, 0, 2),
    /** The share of a stroke its arm reaches in, the other side's knee drawn up; the rest it pulls,
     *  the knee pushing back. */
    reaching: ratio(0.4, 0.1, 0.9),
    /** How far a drawn-up knee turns out to its own side, about its pelvis's front, at its most. */
    out: radians(0.6, 0, 1.2),
  },
  /** `act('carry')`: an object taken up in both hands and carried. */
  carry: {
    /** How long it takes to come down to what it takes up, and to lift it: a person's second or
     *  so. */
    lift: seconds(1, 0.2, 5),
    /** The share of its own mass past which it takes an object up from a crouch, its trunk upright —
     *  lighter, it stoops for it: a person squats for some 7 kg and more. */
    heavy: ratio(0.1, 0.01, 1),
    /** How deep it crouches at most, its pelvis lowered: a full squat, some 40 % of the leg. */
    squat: legs(0.4, 0, 0.6),
    /** How far its trunk bends forward at most to take something low. */
    stoop: radians(1.1, 0, 1.6),
    /** How far under its shoulders its hands take what it lifts: its arms near straight. */
    reach: arms(0.8, 0.3, 1),
    /** How far before its trunk it holds what it carries: against it. */
    gap: arms(0.03, 0, 0.5),
    /** How long it strains at a load too heavy before it gives up and lets go. */
    strain: seconds(1.5, 0, 10),
    /** How far what it lifts may lag the rise its hands are asked, its grips bearing what its arms
     *  bear at most, before it strains: a few centimetres. */
    lag: arms(0.065, 0.01, 0.3),
    /** How far under its top it takes what it lifts at its sides, a share of its height: a quarter,
     *  over its middle. */
    hold: ratio(0.25, 0, 0.5),
    /** The share of what its arms bear at most its grips bear, its lift lagging past `lag`, for it
     *  to strain. */
    strainShare: ratio(0.9, 0.1, 1),
    /** Setting it down, the share of its weight its grips still bear under which it rests on what
     *  is under it, and is let go of. */
    setDown: ratio(0.25, 0, 1),
    /** How many of its `lift`s it lowers what it sets down before it lets go all the same. */
    setLongest: ratio(2, 0.5, 10),
    /** Farther than this from what it is asked to take — a carry's, a push's, a body to carry or to
     *  throw —, a share of its arm from the shoulder to the wrist across up, it walks there. */
    walk: ratio(1, 0.3, 3),
    /** How near what it walks to it stops, a share of `walk`: always nearer than it walks from. */
    near: ratio(0.5, 0, 0.95),
  },
  /** `act('pushPull')`: an object walked along by its hands. */
  pushPull: {
    /** The most it pushes or pulls with, a share of its weight: a person leaning into a crate gives
     *  some half of theirs on a good footing. */
    strength: ratio(0.6, 0, 2),
  },
  /** `act('throwObject')`: what its hands hold thrown. */
  throwing: {
    /** How long its wind-up takes: its arm drawn back, its trunk turned and its weight back. */
    windUp: seconds(0.4, 0.1, 2),
    /** How long its follow-through takes once it has let go. */
    follow: seconds(0.4, 0.1, 2),
    /** How steeply it throws over the ground: along a way at this angle, at a point at this one or
     *  steeper for a point higher than it. */
    arc: radians(0.6, 0, 1.4),
    /** How far its trunk turns back as it winds up one-handed, then through as it throws. */
    twist: radians(0.6, 0, 1.2),
    /** How far its weight goes back onto its back foot, then forward. */
    lean: legs(0.08, 0, 0.3),
    /** The heaviest it throws with one hand, a share of its own mass: a few kilograms for an
     *  adult. */
    oneHand: ratio(0.04, 0, 0.3),
    /** The throwing arm's muscle as its joints drive it, no hold on it, a multiple of the page's:
     *  its effort, all that gives what it throws its speed — a 1 kg object leaves an adult's hand at
     *  some 10 m/s, a 10 kg one at some 5. */
    tone: ratio(4, 1, 20),
    /** How far back along its throw its hand is drawn: the path its hand is thrown over. */
    draw: arms(1.2, 0.3, 2),
    /** Where a one-handed throw lets go, overarm: this far before its shoulder, a share of its arm
     *  from the shoulder to the wrist. */
    overAhead: ratio(0.3, 0, 1),
    /** And this far over its shoulder, a share of its arm. */
    overUp: ratio(0.4, -0.5, 1),
    /** Where a two-handed throw lets go, a heave from the chest: this far before its shoulders, a
     *  share of its arm. */
    passAhead: ratio(0.6, 0, 1),
    /** And this far under its shoulders, a share of its arm. */
    passDown: ratio(0.1, -0.5, 0.5),
    /** How much shorter a two-handed throw's path is than `draw`, a share of it. */
    passDraw: ratio(0.5, 0.1, 1),
    /** How much steeper than straight at it a point higher than its `arc` asks its path. */
    arcOver: radians(0.15, 0, 0.6),
    /** How far its hand follows through on along its throw past where it lets go, a share of its
     *  arm — and how far past its release point its drive aims it. */
    followOn: ratio(0.3, 0, 1),
    /** How far down its hand follows through, a share of its arm. */
    followDown: ratio(0.6, 0, 1.5),
    /** A throw's and a swing's drive is a whip from the body out: its trunk and its weight turned
     *  through by this share of the way its wrist goes, ahead of its arm. */
    twistLead: ratio(0.8, 0.3, 1),
    /** Its elbow held as it stood cocked till this share of its wrist's way, then let go after the
     *  shoulder. */
    elbowFrom: ratio(0.3, 0, 0.9),
    /** Its wrist held as it stood cocked till this share of its wrist's way, then let go after the
     *  elbow. */
    wristFrom: ratio(0.6, 0, 0.95),
    /** The longest a throw or a swing drives its arm from its wind-up: what its arm has not given
     *  it by then, it has not. */
    driveMost: seconds(0.5, 0.1, 2),
  },
  /** `act('catchObject')`: an object flying at it caught. */
  catching: {
    /** How far from its shoulders it takes what comes. */
    reach: arms(0.95, 0.5, 1),
    /** How far its hands give back toward its chest with what they catch. */
    give: arms(0.4, 0, 1),
    /** How long they take to give so, from the speed it came at to none. */
    absorb: seconds(0.25, 0.05, 1),
    /** Its arms' muscle as they reach and give, multiples of the page's. */
    tone: ratio(3, 1, 20),
    /** How far within what comes each hand's surface aims past its side face, in its hand's
     *  radii: it meets it, and closes on it as it touches. */
    inside: ratio(0.5, 0, 2),
    /** How far ahead it reads where what comes meets it. */
    ahead: seconds(1.5, 0.3, 5),
    /** The fastest its arms sweep to meet what comes, and how long they take to come up to that
     *  speed and to slow from it: a catch's quick reach, a quarter turn of its arm in some 0.3 s —
     *  where an aim's deliberate one takes twice that (`aim.speed`, `aim.rise`). */
    speed: perSecond(10, 0.1, 40),
    rise: seconds(0.15, 0.02, 2),
  },
  /** `act('swing')`: what a hand holds swung at a point — a bat, a sword (with `strike`'s tone and
   *  lean, and `throwing`'s whip: `twistLead`, `elbowFrom`, `wristFrom`, `driveMost`). */
  swing: {
    /** How long its wind-up takes. */
    windUp: seconds(0.35, 0.1, 2),
    /** How far round its arm is drawn back from the blow along its arc. */
    back: radians(1.8, 0.5, 3),
    /** How far round it follows through past the blow. */
    through: radians(1.5, 0, 3),
    /** How far its arc is tilted from level about the way to the blow: 0 a bat's level swing, 1.57
     *  a sword's chop from over the head. */
    tilt: radians(0.4, 0, 1.6),
    /** How far its trunk turns back as it winds up, then through ahead of its arm. */
    twist: radians(0.7, 0, 1.2),
    /** How much its arm yields when the blow lands, from none to its whole muscle and hold. */
    give: ratio(0.5, 0, 1),
    /** How long it takes to come back once through, or once its blow landed. */
    recover: seconds(0.4, 0.1, 2),
    /** Its blow lands once its wrist slows under this share of the fastest it went: what it swings
     *  stopped by what it met. */
    struck: ratio(0.5, 0.1, 0.9),
    /** Read so only past this share of its way back to the blow. */
    blowFrom: ratio(0.5, 0, 1),
    /** How far round its arc ahead of its wrist its arm is driven — its follow-through's end at the
     *  most —: the shortest turn there goes the way round its arc. */
    ahead: radians(HALF_PI, 0.3, 3),
  },
  /** `act('carried')`: borne by what carries it — another's arms, a strap, a stretcher. */
  carried: {
    /** A limp carried body's muscle, a share of the page's: its joints damp the swing of its head
     *  and limbs and pull none of them back — a relaxed body's, some 5 %. */
    limp: ratio(0.05, 0, 0.5),
    /** An awake one's trunk and neck muscle, a multiple of the page's: its head held up. */
    tone: ratio(1, 0, 4),
    /** How far an awake one folds its hips forward: some 50°, a body held in arms. */
    hips: radians(0.9, 0, 2),
    /** How far an awake one bends its knees: some 70°. */
    knees: radians(1.2, 0, 2.4),
    /** How far its arm round what carries it draws it in, a share of its grip's pull (`grab`'s):
     *  it shifts itself up to help. */
    hug: ratio(0.3, 0, 1),
    /** How fast what holds it up must move it for it to be carried — slower, it is set down: a
     *  slow step. */
    moving: legSpeed(0.1, 0, 2),
    /** How awake it must be to stand where it is set down on its feet. */
    stand: ratio(0.5, 0, 1),
    /** The share of gravity what bears it must take off it for it to be held up, not falling free. */
    heldUp: ratio(0.5, 0.1, 1),
    /** How far over its soles it must stand its pelvis, a share of its leg, to be set on its feet. */
    standsOver: ratio(0.5, 0, 1),
  },
  /** `act('holdHands')`: another's hand taken and held. */
  holdHands: {
    /** How far toward the other's hand its wrist is held from its shoulder, a share of its arm:
     *  pulled further, its arm gives. */
    reach: ratio(0.8, 0.3, 1),
    /** Its holding arm's muscle, a multiple of the page's: an arm that gives as an arm does. */
    tone: ratio(1, 0, 4),
  },
  /** `act('carryBody')`: another body taken up or dragged (with `carry`'s come-down, lift and
   *  strain, and `pushPull`'s strength as it drags). */
  carryBody: {
    /** The heaviest body it lifts in its arms, a share of its own mass as its strength leaves it:
     *  a fit adult cradles some 80 % of its own weight; heavier, it drags it under the arms. */
    lift: ratio(0.8, 0, 2),
    /** How far its arms bend to bring what they lift to its chest: its grips' pull (`grab`'s). */
    pull: ratio(0.6, 0, 1),
    /** How far its trunk bows over its hands as it drags. */
    bow: radians(0.4, 0, 1.2),
  },
  /** `act('grabAndThrow')`: another body seized and thrown (with `throwing`'s wind-up, twist, lean,
   *  tone and follow-through). */
  grabThrow: {
    /** The longest it reaches to seize the other, from its reaction: past it, it throws nothing. */
    seize: seconds(1.5, 0.3, 5),
    /** How far its arms draw the other in as it winds up, a share of its grips' pull (`grab`'s): off
     *  its support. */
    pull: ratio(0.5, 0, 1),
    /** How long its hips and trunk take to turn through the throw: a hip throw's 0.3 to 0.6 s. */
    drive: seconds(0.45, 0.15, 2),
    /** How near the throw's way the other's momentum must turn for it to let go. */
    along: radians(0.5, 0.1, 1.5),
    /** The share of its drive past which that momentum, gaining no more along the throw, lets it
     *  go: before, it holds on. */
    releaseFrom: ratio(0.5, 0, 1),
  },
  /** `act('crowd')`: pressed in a crowd. */
  crowd: {
    /** How far before its chest its forearms are held, a share of its arm: room to breathe. */
    guard: ratio(0.45, 0.2, 0.9),
    /** How far its trunk turns at most to set a shoulder into the press. */
    turn: radians(0.6, 0, 1.2),
    /** How far its capture point stands carried by the press when it turns its shoulder wholly. */
    felt: legs(0.05, 0.005, 0.5),
    /** How long its steps take, a multiple of `step`'s: small quick steps with the flow. */
    shuffle: ratio(0.7, 0.3, 1.5),
    /** How high its feet are lifted, a multiple of `step`'s: shuffled, near the ground. */
    lift: ratio(0.5, 0, 1.5),
    /** How far ahead of its centre of mass a body pressing along its way leads its weight. */
    press: legs(0.3, 0, 1),
  },
  /** `Ragdoll.shot`: a bullet's reaction past its push and the shot's own reactions — the wound's
   *  weakness and how it recovers, how a burst adds up, a bone against flesh, the startle. At the
   *  defaults, none of it. */
  bullet: {
    /** How much the struck part and those hanging from it give at once, as a hit's stagger gives
     *  (`stagger`) but whatever the bullet's push — a shot arm hangs, a shot leg buckles. */
    give: ratio(0, 0, 1),
    /** How long the wound stays that weak, and how long it then takes to come back to full. */
    weak: seconds(1, 0, 30),
    recover: seconds(2, 0.05, 30),
    /** How much harder a bone stops a bullet than flesh: struck on the pelvis, the chest, a
     *  shoulder, the neck or the head, its muscles' snap is this many times as strong and its give
     *  as many times less — its push and the turn it gives are the bullet's own —; in the belly or a
     *  limb's flesh, as asked. */
    bone: ratio(1, 0.25, 2),
    /** How a hit adds to the weakness the ones before left: 0 the larger of the two; 1 its give of
     *  what is left whole — a burst, each hit landing on a body already yielding. */
    adds: ratio(0, 0, 1),
    /** The share of the whole body's muscle and hold each hit takes, added and recovered as the
     *  wound's give: one hit shakes it, a burst brings it down. */
    wear: ratio(0, 0, 1),
    /** The startle as it is hit: `act('flinch')` asked at this weight from where the bullet came —
     *  its guard up, its trunk bent away, its knees dipped (`flinch`'s). */
    flinch: ratio(0, 0, 1),
  },
  /** `reflexes.stagger` struck by a moving body (`Ragdoll.struckBy`): what its reflexes feel of the
   *  blow. */
  bump: {
    /** How strongly it feels it: 0 not at all — pushed, no more —, 1 as a hit of that impulse
     *  (`stagger.struck` the least that counts), more a blow it fears. */
    felt: ratio(1, 0, 4),
    /** How far it feels only the share of the blow the striking body brought — that body's own
     *  speed into the part, over the floor it stands on, over the speed the two closed at —: 0 the
     *  whole blow, whoever moved; 1 that share alone — none of a thing it walks into, all of one
     *  striking it as it stands. */
    share: ratio(0, 0, 1),
  },
  /** `act('swim')`: its strokes afloat in the world's water, a head-up breaststroke — its arms
   *  pulling back along its way, then its legs kicking, `lag` of a stroke later —, the water's drag
   *  on its own limbs what carries it. At the defaults it has never learnt: it struggles. */
  swim: {
    /** How well it swims: its strokes' pull and kick take `power` of each stroke at 1 — fast, their
     *  recovery slow, the water pushed back more than it is drawn on, its whole stroke kept in the
     *  water —; 0, the default, a body that cannot swim: as long both ways, it pushes nothing on
     *  and struggles where the water leaves it — in water it is heavier than it sinks, where a
     *  trained swimmer's strokes hold it up. */
    skill: ratio(0, 0, 1),
    /** How long one stroke takes: a person's breaststroke some 1.2 to 1.8 s. */
    stroke: seconds(1.4, 0.4, 4),
    /** The share of a stroke its arms pull in, and its legs kick in, trained. */
    power: ratio(0.3, 0.1, 0.5),
    /** How far from its shoulder along its way its hands reach before they pull, how far back past
     *  it they pull to, and how far out to its sides they sweep as they pull. */
    reach: arms(0.85, 0.2, 1),
    pull: arms(0.35, 0, 1),
    sweep: arms(0.3, 0, 1),
    /** How far its hips and its knees fold as its legs draw up before they kick: some 60° and 90° —
     *  trained, from its legs laid along its way behind it, its hips swinging them there no farther
     *  either way than `hips`. */
    hips: radians(1, 0, 2),
    knees: radians(1.6, 0, 2.4),
    /** The share of its weight each joint of a stroking limb bears as it drives, on its bone's own
     *  length — an arm brought back bearing (power / (1 − power))² of it, relaxed —: a person's arm
     *  pulls some 50 to 100 N through the water. */
    strength: ratio(0.25, 0, 1),
    /** How far over level the way it swims along rises: its strokes bear its head up out of the
     *  water to breathe, as a head-up stroke does. */
    climb: radians(0.35, 0, 1.2),
    /** The share of a stroke its legs kick after its arms pull: half, a breaststroke's. */
    lag: ratio(0.5, 0, 1),
  },
  /** `act('bounce')`: bouncing on what gives under its feet, as trained as its landing
   *  (`roll.skill`). */
  bounce: {
    /** How far its knees bend to drive the bed down at the bottom, its hips `hips` as far: the
     *  more, the higher it goes — and as far as they give to come lower. */
    pump: radians(0.6, 0, 1.4),
    /** The share of its weight each leg's hip and knee bear as it rides the bed, on its bone's
     *  own length: a trampolinist's legs take some three times their weight at the bottom. */
    strength: ratio(1.5, 0, 4),
    /** Its trunk's and neck's muscle as it bounces, a multiple of the page's: upright. */
    tone: ratio(1.5, 0, 4),
    /** How far its arms are held out from its sides, up from hanging, as it bounces. */
    arms: radians(1.2, 0, 2.6),
    /** How far its hips fold for each radian its knees bend as it rides the bed: a squat that
     *  keeps its trunk over its feet. */
    hips: ratio(0.5, 0, 2),
  },
  /** `act('ride')`: seated in what moves — a vehicle. */
  ride: {
    /** How far its pelvis may go from its seat's point and still be in its seat: a belted
     *  passenger's hips go some 10 to 20 cm in a crash; past it, it is thrown out. */
    seat: legs(0.35, 0.05, 2),
    /** The longest it takes to let itself down into its seat once asked: not in it by then, it
     *  rides nothing and its fall takes it. */
    sit: seconds(2, 0.2, 10),
    /** An unaware rider's muscle, a share of the page's: its posture kept, nothing braced against
     *  a jolt — its head and limbs loll with it. */
    relaxed: ratio(0.4, 0, 1),
    /** A braced rider's muscle, a multiple of the page's: tense, its neck stiff — a braced neck is
     *  some twice as stiff as a relaxed one. */
    tense: ratio(2, 1, 4),
    /** How far its hips and its knees are folded, seated: a car seat's some 80° each. */
    hips: radians(1.4, 0, 2.2),
    knees: radians(1.4, 0, 2.4),
  },
  /** `act('belt')`: a lap and a shoulder strap holding it to its seat. */
  belt: {
    /** How much longer each strap is than it lies as it is buckled: a belt locked on its retractor
     *  pays out some 2 to 5 cm before it holds. */
    slack: legs(0.03, 0, 0.3),
    /** The rate the body rings at on its straps' stretch, half its mass on each: webbing stretches
     *  some 10 % of its length at its load limit, a person's chest held over some 0.1 s. */
    hertz: hertz(6, 0.5, 30),
    /** Its straps' damping, a share of critical: webbing gives back little of its stretch. */
    damping: ratio(0.5, 0, 2),
    /** The pull each strap holds before it pays out, multiples of the weight it holds — half the
     *  body's: a load limiter gives at some 4 kN, ten times that on an adult. */
    strength: ratio(10, 0.5, 100),
  },
  /** A limb torn off (`RagdollPartControl.torn`, `Ragdoll.on('torn')`): its joint gone for good,
   *  the part a body of its own. At the default, none. */
  tear: {
    /** The pull its joints stand, as the stress over the section of the thinner of the two parts a
     *  joint joins (radius `r`: its capsule's, narrowed by `fracture.density`), evened over
     *  `fracture.time`: past `strength · π r²` the joint tears — a person's flesh, skin and tendons
     *  stand some 1 to 3, a wrist several kilonewtons: torn by a blast. 0: none tears. */
    strength: megapascals(0, 0, 100),
  },
  /** `act('giveWay')`: its muscles going, knocked out. */
  giveWay: {
    /** The share of its muscles gone past which its legs give and it falls, before the last of
     *  them has. */
    fall: ratio(0.5, 0, 1),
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
