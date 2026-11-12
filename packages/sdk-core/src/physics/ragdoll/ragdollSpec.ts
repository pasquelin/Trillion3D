/**
 * What a ragdoll may be and be asked: the roles and sides of its parts, the bounds of each field of
 * an asset (`ragdollAsset.ts`), which `checkRagdollAsset` (`ragdollCheck.ts`) holds, and the
 * controls a ragdoll starts with — one table the runtime reads and `RAGDOLL_SCHEMA`
 * (`../../llm/ragdollSchema.ts`) publishes.
 */
import type { RagdollRole } from './ragdollAsset.ts'
import { RAGDOLL_MODE, RAGDOLL_ROLE, RAGDOLL_SHOT_ARMS } from './ragdollLayout.ts'

/** Every role a part may have, `'other'` last, in the order the module numbers them. */
export const RAGDOLL_ROLES = Object.keys(RAGDOLL_ROLE) as readonly RagdollRole[]
/** Whether `role` is one of `RAGDOLL_ROLES`: what a part's role, a string as a file holds it, must be. */
export const isRagdollRole = (role: string): role is RagdollRole =>
  (RAGDOLL_ROLES as readonly string[]).includes(role)

/** How a ragdoll moves (`Ragdoll.mode`, `RAGDOLL_MODE`'s names but the level of detail's sleep):
 *  its parts follow the animation, kinematic, pushing what they meet; they are driven toward it,
 *  simulated, and react to hits; or they are a plain ragdoll. */
export type RagdollMode = Exclude<keyof typeof RAGDOLL_MODE, 'asleep'>
/** Every mode a ragdoll has (`Ragdoll.mode`). */
export const RAGDOLL_MODES: readonly RagdollMode[] = ['animated', 'active', 'limp']

/** A number's bounds, and its default and bounds. */
type Bounds = { readonly minimum: number; readonly maximum: number }
type Bounded = Bounds & { readonly default: number }

/** The controls of a ragdoll, each with its default and bounds: what `Ragdoll` starts with. */
export const RAGDOLL_CONTROLS = {
  /** The muscles of every part at once, a multiple of each part's own (Unreal's physical
   *  animation `StrengthMultiplyer`). */
  strength: { default: 1, minimum: 0, maximum: 4 },
  /** In `'active'`, how firmly the parts are held at the animation's place in the world, from 0
   *  (the joints' muscles alone: it keeps its shape but falls) to 1 (it stands as animated). */
  hold: { default: 1, minimum: 0, maximum: 1 },
  /** A part's muscle: its joint's motor toward the animated pose, 1 holding its limb out against
   *  three times its weight. */
  partStrength: { default: 1, minimum: 0, maximum: 4 },
  /** How much of a part's simulation is drawn, 0 the animation alone, 1 the simulation alone
   *  (Unreal's physics blend weight). */
  blend: { default: 1, minimum: 0, maximum: 1 },
  /** Seconds `recover()` blends the drawn pose back to the animation over. */
  recover: { default: 0.5, minimum: 0, maximum: 60 },
  /** A part's own pose over what drives it: each of its turns about its joint's axes, radians,
   *  none by default; its joint's limits hold it. */
  pose: { default: 0, minimum: -Math.PI, maximum: Math.PI },
} as const satisfies Record<string, Bounded>

/**
 * The reflexes of a ragdoll (`Ragdoll.reflexes`), each a strength from 0 (off) to 1 with its
 * default: an `'active'` ragdoll balances on its feet, steps to catch a push and staggers under a
 * hit, braces and guards its head as it falls, writhes, rests and gets up; a `'limp'` one braces,
 * guards its head and writhes as it falls, and stays down. The module runs them each step
 * (`packages/physics-jolt-wasm/src/ragdollReflexes.h`, where each control law is written); the
 * get-up is the page's.
 */
export const RAGDOLL_REFLEXES = {
  /** Keeps the centre of mass over the feet — ankles, hips, then a step to the capture point —;
   *  its strength scales the hips' reach and the longest step. */
  balance: { default: 1, minimum: 0, maximum: 1 },
  /** Falling, reaches the hands for the predicted impact, elbows soft; braced while a hand is
   *  down on a surface, until it lies. */
  brace: { default: 1, minimum: 0, maximum: 1 },
  /** Guards the head with the arms and drops the chin when it would strike first or is hit. */
  protectHead: { default: 1, minimum: 0, maximum: 1 },
  /** Lying, moves weakly about where it fell a while (`RAGDOLL_TUNING.writhe`), then relaxes. */
  writhe: { default: 0.5, minimum: 0, maximum: 1 },
  /** At rest after a fall of its own, gets up: sooner the stronger (`RAGDOLL_TUNING.getUp`). */
  getUp: { default: 1, minimum: 0, maximum: 1 },
  /** A hit — `hit`, or a moving body striking a part — makes the part struck and those hanging
   *  from it yield (`RAGDOLL_TUNING.stagger`), the balance stepping to catch the push. */
  stagger: { default: 1, minimum: 0, maximum: 1 },
  /** Balancing at a drop's edge, no step lands past it: held back, it leans away, arms out,
   *  until it steadies or goes over. */
  teeter: { default: 1, minimum: 0, maximum: 1 },
  /** Its balance lost against a low wall — between its knees and its chest —, it goes over it,
   *  trunk first, legs after. */
  overWall: { default: 1, minimum: 0, maximum: 1 },
  /** Falling far, or held back at an edge, the arms circle in the plane the body tips in, the way
   *  it turns — at an edge, the way it would tip over it —, taking its spin; in the air its legs
   *  pedal with them and its trunk is turned upright (`RAGDOLL_TUNING.windmill`). */
  windmill: { default: 1, minimum: 0, maximum: 1 },
} as const satisfies Record<string, Bounded>

/** A reflex's name (`RAGDOLL_REFLEXES`). */
export type RagdollReflexName = keyof typeof RAGDOLL_REFLEXES

/**
 * A ragdoll's damping (`Ragdoll.damping`), Unreal's body instance damping and a whole body's
 * tumble damping: each part's body loses `linear` of its speed and `angular` of its spin a second; the
 * whole body's spin about its centre of mass — a somersault, a cartwheel — loses `tumble` of what
 * it has past `tumbleAbove` rad/s a second.
 */
export const RAGDOLL_DAMPING = {
  /** The share of its speed each part's body loses a second (Unreal's linear damping). */
  linear: { default: 0.05, minimum: 0, maximum: 100 },
  /** The share of its spin each part's body loses a second (Unreal's angular damping). */
  angular: { default: 0.05, minimum: 0, maximum: 100 },
  /** The share a second the whole body loses of its spin about its centre of mass past
   *  `tumbleAbove`; 0 lets it tumble freely. */
  tumble: { default: 0, minimum: 0, maximum: 100 },
  /** The spin, rad/s, a tumble is damped above. */
  tumbleAbove: { default: 0, minimum: 0, maximum: 100 },
} as const satisfies Record<string, Bounded>

/** A damping's name (`RAGDOLL_DAMPING`). */
export type RagdollDampingName = keyof typeof RAGDOLL_DAMPING

/**
 * What a bullet makes a body do (`Ragdoll.shot`), a shot's behaviours, each a strength from
 * 0 (off) to 1 with its default: `snap`, the flinch of its joints as the bullet lands; `spin`, the
 * turn a hit off its axis gives it; `guts`, doubling over a hit in the belly; `knees`, dropping to
 * its knees before it falls when the shot loses its balance; `look`, its head turned to the wound,
 * then to where the shot came from.
 */
export const RAGDOLL_SHOT = {
  /** The flinch as the bullet lands: a twitch of the struck part's joint and, less, of each up
   *  to the pelvis, by its muscles alone (`RAGDOLL_TUNING.shot.snapAngle`, `snapTime`). */
  snap: { default: 1, minimum: 0, maximum: 1 },
  /** The turn about its height a hit off its axis gives it — its balance off as well —, lent by
   *  the ground through a foot on it; in the air the bullet's own push alone turns it. */
  spin: { default: 0.5, minimum: 0, maximum: 1 },
  /** Doubling over a hit in the belly: spine and neck bent forward, knees giving. */
  guts: { default: 1, minimum: 0, maximum: 1 },
  /** Dropping to its knees, a moment, after the shot or as it loses its balance, before it goes
   *  limp and falls on: an `'active'` body's on its feet, whatever its balance reflex. */
  knees: { default: 0, minimum: 0, maximum: 1 },
  /** Its head turned to the wound, then to where the shot came from: below 1, that share of the
   *  way there from where the page's look holds it (`lookAt`), else from the animation's. */
  look: { default: 1, minimum: 0, maximum: 1 },
} as const satisfies Record<string, Bounded>

/** A shot reaction's name (`RAGDOLL_SHOT`). */
export type RagdollShotName = keyof typeof RAGDOLL_SHOT

/** What a shot body's arms do (`RagdollShotReactions.arms`): nothing of their own, a hand to the
 *  wound, both out as for a fall, circling, or kept on their aim. */
export type RagdollShotArms = keyof typeof RAGDOLL_SHOT_ARMS
/** Every mode a shot body's arms have, in the order the module numbers them. */
export const RAGDOLL_SHOT_ARM_MODES = Object.keys(RAGDOLL_SHOT_ARMS) as readonly RagdollShotArms[]
/** The arms of a shot that names none: a hand goes to the wound. */
export const RAGDOLL_SHOT_ARMS_DEFAULT: RagdollShotArms = 'wound'

/** A grip's controls (`Ragdoll.grab`): the pull, newtons, past which a hand lets go (0: none set),
 *  and how far the gripping arms bend to lift the body, from 0 (it hangs) to 1. */
export const RAGDOLL_GRIP = {
  /** The pull, newtons, past which a gripping hand lets go — 5000 at most, some ten times a strong
   *  hand's grip —: as given while `RAGDOLL_TUNING.grip.load` is 0, the default; with a load set,
   *  less as the body's strength and the hand's endurance leave it. 0 sets none: the hand holds
   *  what `RAGDOLL_TUNING.grip` lets it (as made, whatever it grips). */
  strength: { default: 0, minimum: 0, maximum: 5000 },
  /** How far the gripping arms bend to lift the body: 0 hangs at arm's length, 1 a pull-up. */
  pull: { default: 0, minimum: 0, maximum: 1 },
} as const satisfies Record<string, Bounded>

/** What a ragdoll tells (`Ragdoll.on`): a step to catch its balance, its balance lost, a hand
 *  braced on the ground, its root fallen below half its standing height, every part at rest, and
 *  up again after a get-up; held back at a drop's edge, going over a low wall, a hand gripping
 *  what `grab` reached for and the last one letting go, down on its knees after a shot; a part of
 *  it torn off (`RAGDOLL_TUNING.tear`), told that part; a moving body's blow its reflexes answered
 *  (`struckBy`, `RAGDOLL_TUNING.bump`), told the part struck and what struck it. */
export const RAGDOLL_EVENTS = [
  'stumbled',
  'lostBalance',
  'braced',
  'fallen',
  'settled',
  'gotUp',
  'teetering',
  'overWall',
  'grabbed',
  'released',
  'kneeled',
  'torn',
  'struck',
] as const

/** What each event a ragdoll tells means (`RAGDOLL_EVENTS`): what `RAGDOLL_SCHEMA` publishes. */
export const RAGDOLL_EVENT_MEANINGS: Readonly<Record<(typeof RAGDOLL_EVENTS)[number], string>> = {
  stumbled: 'a step to catch its balance (once a stagger)',
  lostBalance: 'its balance lost',
  braced: 'a hand on the ground in its fall',
  fallen: 'its root below half its standing height',
  settled: 'every part at rest',
  gotUp: 'up again after its get-up',
  teetering: "held back at a drop's edge",
  overWall: 'going over a low wall',
  grabbed: 'a hand gripping what grab reached for',
  released: 'the last grip let go',
  kneeled: 'down on its knees after a shot',
  torn: 'a part torn off for good (tuning.tear), told with that part',
  struck:
    'a moving body of a type it is struck by (struckBy) struck a part hard enough for its reflexes to answer (tuning.bump, tuning.stagger.struck), told with that part and what struck it; a touch too light is none',
}

/** The colours a ragdoll's guides are drawn in by default (`helper.ragdoll`,
 *  `RagdollHelperColours`): the capsules orange, the joints' cones sky blue, the one selected in
 *  Unreal's editor selection blue, the one hovered in the yellow of a hovered handle. */
export const RAGDOLL_GUIDE_COLOURS = {
  capsule: '#ff8800',
  joint: '#00ccff',
  selected: '#18a0fb',
  hovered: '#ffff00',
} as const

/** The bounds of a part's and a joint's numbers, as `checkRagdollAsset` (`ragdollCheck.ts`) holds
 *  them. */
export const RAGDOLL_PART_BOUNDS = {
  radius: { exclusiveMinimum: 0 },
  halfHeight: { minimum: 0 },
  mass: { exclusiveMinimum: 0 },
  normalHalfCone: { minimum: 0, maximum: Math.PI },
  planeHalfCone: { minimum: 0, maximum: Math.PI },
  twistMin: { minimum: -Math.PI, maximum: Math.PI },
  twistMax: { minimum: -Math.PI, maximum: Math.PI },
} as const

/** The bounds of a swing cone's middle (`RagdollJoint.planeCentre`, `normalCentre`), each left
 *  out for 0. */
export const RAGDOLL_CENTRE_BOUNDS = {
  planeCentre: { minimum: -Math.PI, maximum: Math.PI },
  normalCentre: { minimum: -Math.PI, maximum: Math.PI },
} as const

/** The bounds of a joint's soft limit (`RagdollJoint.soft`): how far before the limit its spring
 *  begins, radians; the spring's frequency, Hz; its damping ratio. */
export const RAGDOLL_SOFT_BOUNDS = {
  margin: { exclusiveMinimum: 0, maximum: Math.PI },
  frequency: { exclusiveMinimum: 0, maximum: 30 },
  damping: { minimum: 0, maximum: 4 },
} as const

/** How much of what a body does an act is (`RagdollActOptions.weight`): its default and bounds. */
export const RAGDOLL_ACT_WEIGHT = { default: 1, minimum: 0, maximum: 1 } as const satisfies Bounded

/** `value` held to `bound`, a non-finite one or one past it refused by its name — `name` between
 *  `before` and `after`, joined for a refusal alone: a value checked each frame makes no string.
 *  The one bounds check of a ragdoll's numbers: its controls', an act's, a behaviour's params. */
export function within(bound: Bounds, value: number, name: string, before = '', after = '') {
  const { minimum, maximum } = bound
  if (!Number.isFinite(value) || value < minimum || value > maximum)
    throw new RangeError(
      `A ragdoll's ${before}${name}${after} is a number from ${minimum} to ${maximum}, not ${value}.`,
    )
  return value
}

/** `value` held to the bounds of control `name`, a non-finite one refused by name. */
export const boundedControl = (name: keyof typeof RAGDOLL_CONTROLS, value: number) =>
  within(RAGDOLL_CONTROLS[name], value, name)

/** `value` held to the bounds of reflex `name`, a non-finite one refused by name. */
export const boundedReflex = (name: RagdollReflexName, value: number) =>
  within(RAGDOLL_REFLEXES[name], value, name, '', ' reflex')

/** `value` held to the bounds of damping `name`, a non-finite one refused by name. */
export const boundedDamping = (name: RagdollDampingName, value: number) =>
  within(RAGDOLL_DAMPING[name], value, name, '', ' damping')

/** `value` held to the bounds of shot reaction `name`, a non-finite one refused by name. */
export const boundedShot = (name: RagdollShotName, value: number) =>
  within(RAGDOLL_SHOT[name], value, name, "shot's ")

/** `value` held to the bounds of grip control `name`, a non-finite one refused by name. */
export const boundedGrip = (name: keyof typeof RAGDOLL_GRIP, value: number) =>
  within(RAGDOLL_GRIP[name], value, name, "grip's ")
