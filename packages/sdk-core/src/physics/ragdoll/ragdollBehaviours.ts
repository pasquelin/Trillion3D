/**
 * THE CATALOGUE OF A RAGDOLL'S BEHAVIOURS (`RAGDOLL_BEHAVIOURS`): one row for each thing a ragdoll
 * does — what it is, how a page starts it (`trigger`, `params`), what fits it to a body (`tuning`,
 * the groups of `RAGDOLL_TUNING`), and how to show it: the state the body starts in (`from`), what
 * the scene holds (`needs`), what is done to the body (`stimulus`), what it then tells (`events`)
 * and the state it is in `within` seconds (`ends`).
 *
 * One table a page lists the behaviours from, an editor builds its panel from, and a test runs each
 * row from: `ragdoll.perform(id, params)` starts a row, `ragdoll.is(state)` reads where it ends.
 * A row is here once the engine does what it says; a behaviour to come has none.
 *
 * Every length a row holds is in the body's own measures (`RagdollMeasures`), so a row shows the
 * same on a child and on a giant: a height in its heights, a distance along the ground in its legs,
 * a push as the speed it gives the whole body, in its legs a second (a push of `speed` is
 * `speed × leg × mass` N·s).
 */
import { RAGDOLL_ACTS, type RagdollActName, type RagdollActSpec } from './ragdollActs.ts'
import type { RagdollRole } from './ragdollAsset.ts'
import {
  RAGDOLL_CONTROLS,
  RAGDOLL_DAMPING,
  RAGDOLL_GRIP,
  RAGDOLL_MODES,
  RAGDOLL_REFLEXES,
  RAGDOLL_ROLES,
  RAGDOLL_SHOT,
  RAGDOLL_SHOT_ARM_MODES,
  RAGDOLL_SHOT_ARMS_DEFAULT,
  type RAGDOLL_EVENTS,
  type RagdollReflexName,
  type RagdollShotName,
} from './ragdollSpec.ts'
import { RAGDOLL_TUNING, type RagdollTuningGroup, type RagdollTuningUnit } from './ragdollTuning.ts'

/** What a behaviour is about: how the body is posed and driven, its balance on its feet, its
 *  fall, a hit and what it answers, a bullet's reactions, its head and arms, what is held to it,
 *  what the world does to it — pushed, pulled, lifted, blown —, the condition it is in — its
 *  health, a limb it spares, its fatigue —, and what shapes every other. */
export const RAGDOLL_FAMILIES = [
  'pose',
  'balance',
  'fall',
  'reaction',
  'shot',
  'arms',
  'attach',
  'force',
  'condition',
  'config',
] as const
/** A family of behaviours (`RAGDOLL_FAMILIES`). */
export type RagdollFamily = (typeof RAGDOLL_FAMILIES)[number]

/** Where a ragdoll is (`Ragdoll.is`): on its feet, its balance kept (`'standing'`); taking a step
 *  to catch it; held back at a drop's edge; its balance lost; a hand braced on the ground, until
 *  it lies; down on its knees; going over a wall; fallen; lying on its front; every part at rest;
 *  a hand gripping; an act at work (`Ragdoll.act`); floating, nothing weighing on it; hanging by
 *  the part that lifts it; pulled, a rope of a yank, a drag or a lift holding a part of it;
 *  broken, a joint of it past what `RAGDOLL_TUNING.fracture` lets it stand; the animation's alone (`'animated'`), its mode `'animated'` and no recovery still blending its
 *  pose back. Several hold at once. */
export const RAGDOLL_STATES = [
  'standing',
  'stumbling',
  'teetering',
  'lostBalance',
  'braced',
  'kneeling',
  'overWall',
  'fallen',
  'faceDown',
  'settled',
  'gripping',
  'acting',
  'floating',
  'hanging',
  'pulled',
  'broken',
  'animated',
] as const
/** A state a ragdoll is in (`RAGDOLL_STATES`). */
export type RagdollState = (typeof RAGDOLL_STATES)[number]

/** The state a row's showing starts from: `'active'` and settled on its feet; lying at rest
 *  after a fall of its own; gripping what `grab` took; on its feet, its arm pointed where the row
 *  `aim` points it; `'active'` and let go in the air, its soles as high above the ground as its
 *  row's drop says (`needs`); or whatever it is in. */
export const RAGDOLL_STARTS = ['standing', 'lying', 'gripping', 'aiming', 'falling', 'any'] as const
/** A state a row's showing starts from (`RAGDOLL_STARTS`). */
export type RagdollStart = (typeof RAGDOLL_STARTS)[number]

/** A way across the ground in the body's own frame. */
export const RAGDOLL_WAYS = ['front', 'back', 'left', 'right'] as const
/** A way across the ground (`RAGDOLL_WAYS`). */
export type RagdollWay = (typeof RAGDOLL_WAYS)[number]

/** A point by the body: `right` and `front` of where it stands, `up` from its soles, each in its
 *  heights. */
export interface RagdollBodyPoint {
  /** How far to the right of where the body stands, in the body's heights. */
  readonly right: number
  /** How far up from its soles, in the body's heights. */
  readonly up: number
  /** How far in front of where the body stands, in the body's heights. */
  readonly front: number
}

/** What a param is counted in: newtons, or a tuning value's unit — a plain number, a count,
 *  seconds, hertz, radians, radians a second, a length in the body's legs, arms or heights, or its
 *  legs a second (a push: `speed × leg × mass` N·s). */
export type RagdollParamUnit = RagdollTuningUnit | 'newtons'

/** A value `Ragdoll.perform` takes for a row: a number with its default, bounds and unit; one of
 *  a list; or a point of the world, its default given by the body (`RagdollBodyPoint`). */
export type RagdollParam =
  | {
      readonly default: number
      readonly minimum: number
      readonly maximum: number
      readonly unit: RagdollParamUnit
    }
  | {
      readonly default: string | number
      readonly options: readonly (string | number)[]
    }
  | { readonly default: RagdollBodyPoint; readonly unit: 'heights' }

/** The calls a row starts by (`Ragdoll`'s own methods). */
export const RAGDOLL_CALLS = [
  'fall',
  'recover',
  'hit',
  'shot',
  'lookAt',
  'aim',
  'weapon',
  'grab',
  'release',
  'resetTuning',
] as const
/** A call a row starts by (`RAGDOLL_CALLS`). */
export type RagdollCall = (typeof RAGDOLL_CALLS)[number]

/** What a row sets on a ragdoll: its mode, its muscles' strength, its hold, the blend of a role's
 *  parts and those below, the muscle of a role's parts, its damping, the reach of a role's joints'
 *  limits, every joint's soft limit. */
export const RAGDOLL_SETTINGS = [
  'mode',
  'strength',
  'hold',
  'blend',
  'partStrength',
  'damping',
  'limits',
  'softLimits',
] as const
/** A setting a row sets (`RAGDOLL_SETTINGS`). */
export type RagdollSetting = (typeof RAGDOLL_SETTINGS)[number]

/**
 * How a page starts a behaviour. `'reflex'`: a weight of `Ragdoll.reflexes`, which then answers
 * its situation by itself (param `weight`). `'shot'`: a reaction of `Ragdoll.shot` — a weight, or
 * its arms' mode —, shown by a shot with that reaction alone. `'call'`: one of the ragdoll's
 * methods, its params the row's. `'setting'`: a value set on the ragdoll. `'joint'`: a joint the
 * page adds to the world between a part and what it holds (`joint.fixed(ragdoll.part(…), object)`),
 * which no ragdoll can add itself: `perform` refuses the row. `'act'`: an act of `Ragdoll.act`,
 * its options the row's params — `weight`; `toward`, a way across the ground from where the body
 * stands; `at`, a point; `role` and `side`, the part it is on — `twin` 1, its twin of the other
 * side too —, `side` alone the side it is asked of; the param `value` names, the act's own number
 * —, a way of its own for `random`, about the
 * object its scene holds for `object`. `'tuning'`: a group of `Ragdoll.tuning`, its values the
 * row's params.
 */
export type RagdollTrigger =
  | { readonly kind: 'reflex'; readonly key: RagdollReflexName }
  | { readonly kind: 'shot'; readonly key: RagdollShotName | 'arms' }
  | { readonly kind: 'call'; readonly method: RagdollCall }
  | { readonly kind: 'setting'; readonly path: RagdollSetting }
  | { readonly kind: 'joint' }
  | {
      readonly kind: 'act'
      readonly act: RagdollActName
      readonly value?: string
      readonly random?: true
      readonly object?: true
    }
  | { readonly kind: 'tuning'; readonly group: RagdollTuningGroup }
/** Every kind of trigger a row starts by. */
export const RAGDOLL_TRIGGERS = [
  'reflex',
  'shot',
  'call',
  'setting',
  'joint',
  'act',
  'tuning',
] as const

/**
 * What the scene holds for a row, lengths in the body's measures: the ground it stands on; a
 * platform it stands on whose edge is `ahead` legs in front of its soles' front — its toes, its
 * shins' ends with no feet —, the ground `height` heights below; a wall `height` heights tall,
 * its near face `ahead` legs in front of the body's own place — where its model stands, between
 * its ankles, not its soles' front —; a fixed point to take hold of (the row's param `at`); a
 * simulated object within reach; a weapon — a simulated object jointed to its right hand; a drop —
 * nothing under its soles for `height` heights, where a row that starts `'falling'` is let go; a
 * flight of `steps` stairs going down in front of it from the landing it stands on, each `rise`
 * heights lower and `run` legs deep, the first's edge `ahead` legs in front of its soles' front;
 * a fixed bar across its way to take hold of, `up` heights above the point under its pelvis a
 * leg down and `front` heights ahead of it (the row's param `at`); water, its surface `up` heights
 * above that point (the row's param `at`): nothing of the scene's bears the body up, its row's
 * act does.
 */
export type RagdollNeed =
  | { readonly kind: 'floor' }
  | { readonly kind: 'ledge'; readonly height: number; readonly ahead: number }
  | { readonly kind: 'wall'; readonly height: number; readonly ahead: number }
  | { readonly kind: 'anchor' }
  | { readonly kind: 'object' }
  | { readonly kind: 'weapon' }
  | { readonly kind: 'drop'; readonly height: number }
  | {
      readonly kind: 'stairs'
      readonly steps: number
      readonly rise: number
      readonly run: number
      readonly ahead: number
    }
  | { readonly kind: 'bar'; readonly up: number; readonly front: number }
  | { readonly kind: 'water'; readonly up: number }
/** Every kind of thing a row's scene holds. */
export const RAGDOLL_NEEDS = [
  'floor',
  'ledge',
  'wall',
  'anchor',
  'object',
  'weapon',
  'drop',
  'stairs',
  'bar',
  'water',
] as const

/**
 * What is done to the body once the row is started, for it to show: nothing more; a shove on its
 * trunk — shared by its pelvis, spine and chest — along `toward`; a tip, such a shove sized to
 * carry its capture point — where its weight would come to rest pivoting over its soles: its
 * centre of mass, plus its speed over √(g / h), h that centre's height — `past` legs beyond its
 * soles' front, the same lean past its feet on any body, whatever its feet and build; or a hit on
 * its part of `role` (`side` where it has two). `speed` is the push, in the body's legs a second.
 */
export type RagdollStimulus =
  | { readonly kind: 'none' }
  | { readonly kind: 'shove'; readonly toward: RagdollWay; readonly speed: number }
  | { readonly kind: 'tip'; readonly toward: RagdollWay; readonly past: number }
  | {
      readonly kind: 'hit'
      readonly role: RagdollRole
      readonly side?: -1 | 1
      readonly toward: RagdollWay
      readonly speed: number
    }
/** Every kind of thing done to the body for a row to show. */
export const RAGDOLL_STIMULI = ['none', 'shove', 'tip', 'hit'] as const

/** A row of the catalogue. */
export interface RagdollBehaviour {
  /** Its name, kept: what `Ragdoll.perform` takes and a page links to. */
  readonly id: string
  /** The group of behaviours it belongs to (`RAGDOLL_FAMILIES`). */
  readonly family: RagdollFamily
  /** What it does, one sentence. */
  readonly summary: string
  /** What starts the row: a reflex, a shot, a call, a setting, a joint, an act or a tuning group. */
  readonly trigger: RagdollTrigger
  /** What `Ragdoll.perform` takes for it, by name, each with its default. */
  readonly params: Readonly<Record<string, RagdollParam>>
  /** The groups of `RAGDOLL_TUNING` that fit it to a body. */
  readonly tuning: readonly RagdollTuningGroup[]
  /** The state its showing starts from. */
  readonly from: RagdollStart
  /** What the scene holds for its showing. */
  readonly needs: readonly RagdollNeed[]
  /** The reflexes its showing sets first, over the ragdoll's own: what lets it show alone. */
  readonly reflexes: Readonly<Partial<Record<RagdollReflexName, number>>>
  /** What is done to the body once it is started. */
  readonly stimulus: RagdollStimulus
  /** What it tells then, in this order; others may come between. */
  readonly events: readonly (typeof RAGDOLL_EVENTS)[number][]
  /** The state it is in `within` seconds after. */
  readonly ends: RagdollState
  /** The time in seconds after its start at which the body is in `ends`. */
  readonly within: number
}

const number = (
  bounds: { readonly default: number; readonly minimum: number; readonly maximum: number },
  unit: RagdollParamUnit = 'ratio',
): RagdollParam => ({ ...bounds, unit })
const option = <T extends string | number>(value: T, options: readonly T[]): RagdollParam => ({
  default: value,
  options,
})
const point = (right: number, up: number, front: number): RagdollParam => ({
  default: { right, up, front },
  unit: 'heights',
})
/** A push's speed, legs a second: up to what throws a person off their feet twice over. */
const push = (speed: number) => number({ default: speed, minimum: 0, maximum: 6 }, 'legsPerSecond')
const weight = (key: RagdollReflexName) => ({ weight: number(RAGDOLL_REFLEXES[key]) })
/** A shot's own params: the part struck, the way the bullet goes, its push — a bullet's 3 to
 *  15 N·s on a person. */
const bullet = (role: RagdollRole, toward: RagdollWay = 'back') => ({
  role: option(role, RAGDOLL_ROLES),
  side: option(1, [-1, 1]),
  toward: option(toward, RAGDOLL_WAYS),
  speed: push(0.13),
})
const reaction = (key: RagdollShotName, role: RagdollRole) => ({
  weight: number({ ...RAGDOLL_SHOT[key], default: 1 }),
  ...bullet(role),
})

const FLOOR: readonly RagdollNeed[] = [{ kind: 'floor' }]
const NOTHING: RagdollStimulus = { kind: 'none' }
/** Every reflex off: the plain drive. */
const PLAIN = Object.fromEntries(Object.keys(RAGDOLL_REFLEXES).map((key) => [key, 0])) as Record<
  RagdollReflexName,
  number
>
/** A shove that makes a person step, and one that throws them down. */
const STEP: RagdollStimulus = { kind: 'shove', toward: 'front', speed: 0.65 }
const FELL: RagdollStimulus = { kind: 'shove', toward: 'front', speed: 2.9 }

/** An act's share among what the body does, a way across the ground, a point by the body, and the
 *  part an act is on. */
const SHARE = { weight: number({ default: 1, minimum: 0, maximum: 1 }) }
const way = (toward: RagdollWay) => ({ ...SHARE, toward: option(toward, RAGDOLL_WAYS) })
const ahead = { ...SHARE, at: point(0, 0.6, 1) }
const on = (role: RagdollRole, side: -1 | 1 = 1) => ({
  role: option(role, RAGDOLL_ROLES),
  side: option(side, [-1, 1]),
})
/** An act's own number as a row's param, `initial` in place of its default. */
function amount(name: RagdollActName, initial?: number): RagdollParam {
  const { default: usual, minimum, maximum, unit } = (RAGDOLL_ACTS[name] as RagdollActSpec).value!
  return { default: initial ?? usual, minimum, maximum, unit }
}
/** Lying where it fell: a row that ends down sets no get-up. */
const STAYS = { getUp: 0 } as const

/** What a row of an act says beyond its name: the rest as a body asked it on its feet. */
type Shown = Partial<Omit<RagdollBehaviour, 'id' | 'family' | 'summary' | 'trigger'>> &
  Pick<Extract<RagdollTrigger, { kind: 'act' }>, 'value' | 'random' | 'object'>

/** The row `id` of the act `name`: started `'standing'` on the ground with its own reflexes,
 *  nothing done to it, on its feet 2 s after, but for what `shown` says. */
function acted<I extends string>(
  id: I,
  family: RagdollFamily,
  name: RagdollActName,
  summary: string,
  { value, random, object, ...shown }: Shown = {},
): RagdollBehaviour & { readonly id: I } {
  const about = { ...(value && { value }), ...(random && { random }), ...(object && { object }) }
  return {
    id,
    family,
    summary,
    trigger: { kind: 'act', act: name, ...about },
    params: SHARE,
    tuning: [],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 2,
    ...shown,
  }
}
const THING: readonly RagdollNeed[] = [{ kind: 'floor' }, { kind: 'object' }]
const DROP: readonly RagdollNeed[] = [{ kind: 'floor' }, { kind: 'drop', height: 1 }]

/** Every behaviour a ragdoll has. */
export const RAGDOLL_BEHAVIOURS = [
  {
    id: 'activePose',
    family: 'pose',
    summary:
      'Drives every part toward the animation by its muscles: it looks animated, gives under what strikes it and comes back.',
    trigger: { kind: 'setting', path: 'mode' },
    params: { mode: option('active', RAGDOLL_MODES) },
    tuning: [],
    from: 'any',
    needs: FLOOR,
    reflexes: PLAIN,
    stimulus: { kind: 'hit', role: 'lowerArm', side: -1, toward: 'front', speed: 0.33 },
    events: [],
    ends: 'standing',
    within: 2,
  },
  {
    id: 'animPose',
    family: 'pose',
    summary:
      'Puts the parts of a role, and those hanging from them, exactly on the animation while the rest is simulated: animated legs under a body that flinches.',
    trigger: { kind: 'setting', path: 'blend' },
    params: {
      role: option('thigh', RAGDOLL_ROLES),
      blend: number({ ...RAGDOLL_CONTROLS.blend, default: 0 }),
    },
    tuning: [],
    from: 'standing',
    needs: FLOOR,
    reflexes: PLAIN,
    stimulus: { kind: 'hit', role: 'chest', toward: 'back', speed: 0.5 },
    events: [],
    ends: 'standing',
    within: 2,
  },
  {
    id: 'relax',
    family: 'pose',
    summary:
      'Lets go of every muscle: it drops as a plain ragdoll, its fall’s reflexes still its own.',
    trigger: { kind: 'call', method: 'fall' },
    params: {},
    tuning: [],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: ['lostBalance', 'fallen', 'settled'],
    ends: 'settled',
    within: 6,
  },
  {
    id: 'recover',
    family: 'pose',
    summary:
      'Blends the pose it lies in back into the animation over a time, where its model stands.',
    trigger: { kind: 'call', method: 'recover' },
    params: { seconds: number(RAGDOLL_CONTROLS.recover, 'seconds') },
    tuning: [],
    from: 'lying',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'animated',
    within: 1,
  },
  {
    id: 'stop',
    family: 'pose',
    summary:
      'Gives the body back to the animation at once: every part on its pose, still, nothing simulated.',
    trigger: { kind: 'setting', path: 'mode' },
    params: { mode: option('animated', RAGDOLL_MODES) },
    tuning: [],
    from: 'any',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'animated',
    within: 0.5,
  },
  {
    id: 'strength',
    family: 'config',
    summary:
      'Scales every muscle at once: weak, it sags and sways under a hit; strong, it barely gives.',
    trigger: { kind: 'setting', path: 'strength' },
    params: { strength: number(RAGDOLL_CONTROLS.strength) },
    tuning: [],
    from: 'standing',
    needs: FLOOR,
    reflexes: PLAIN,
    stimulus: { kind: 'hit', role: 'chest', toward: 'back', speed: 0.5 },
    events: [],
    ends: 'standing',
    within: 3,
  },
  {
    id: 'stayUpright',
    family: 'balance',
    summary:
      'Holds every part at the animation’s place in the world: pushed, it is drawn back to where it stood.',
    trigger: { kind: 'setting', path: 'hold' },
    params: { hold: number(RAGDOLL_CONTROLS.hold) },
    tuning: [],
    from: 'standing',
    needs: FLOOR,
    reflexes: PLAIN,
    stimulus: STEP,
    events: [],
    ends: 'standing',
    within: 3,
  },
  {
    id: 'damping',
    family: 'config',
    summary:
      'Slows each part’s speed and spin, and the whole body’s tumbling past a rate: a fall that neither whips nor cartwheels on.',
    trigger: { kind: 'setting', path: 'damping' },
    params: {
      linear: number(RAGDOLL_DAMPING.linear),
      angular: number(RAGDOLL_DAMPING.angular),
      tumble: number({ ...RAGDOLL_DAMPING.tumble, default: 2 }),
      tumbleAbove: number({ ...RAGDOLL_DAMPING.tumbleAbove, default: 2 }),
    },
    tuning: [],
    from: 'standing',
    needs: FLOOR,
    reflexes: { getUp: 0 },
    stimulus: FELL,
    events: ['lostBalance', 'fallen'],
    ends: 'fallen',
    within: 3,
  },
  {
    id: 'limits',
    family: 'config',
    summary:
      'How far each joint swings and twists is its asset’s — its cones, their middles, its twist range —; scaled for a role, its joints are tighter or looser.',
    trigger: { kind: 'setting', path: 'limits' },
    params: {
      role: option('calf', RAGDOLL_ROLES),
      scale: number({ default: 0.5, minimum: 0, maximum: 2 }),
    },
    tuning: [],
    from: 'standing',
    needs: FLOOR,
    reflexes: { getUp: 0 },
    stimulus: FELL,
    events: ['lostBalance', 'fallen'],
    ends: 'fallen',
    within: 3,
  },
  {
    id: 'softLimits',
    family: 'config',
    summary:
      'Springs every joint back before its limit: a limb slows into the end of its range where it struck it; with no margin, each joint’s own soft limit again, as its asset has it.',
    trigger: { kind: 'setting', path: 'softLimits' },
    params: {
      margin: number({ default: 0.3, minimum: 0, maximum: Math.PI }, 'radians'),
      frequency: number({ default: 4, minimum: 0.1, maximum: 30 }, 'hertz'),
      damping: number({ default: 1, minimum: 0, maximum: 4 }),
    },
    tuning: [],
    from: 'standing',
    needs: FLOOR,
    reflexes: { getUp: 0 },
    stimulus: FELL,
    events: ['lostBalance', 'fallen'],
    ends: 'fallen',
    within: 3,
  },
  {
    id: 'balance',
    family: 'balance',
    summary:
      'Keeps its weight over its feet — ankles, hips, then a step to where the push carries it — and stands again.',
    trigger: { kind: 'reflex', key: 'balance' },
    params: weight('balance'),
    tuning: ['balance', 'body'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: STEP,
    events: ['stumbled'],
    ends: 'standing',
    within: 4,
  },
  {
    id: 'stagger',
    family: 'balance',
    summary:
      'Gives where it is struck — the part and what hangs from it —, steps to catch the blow and gathers itself.',
    trigger: { kind: 'reflex', key: 'stagger' },
    params: weight('stagger'),
    tuning: ['body', 'stagger'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: { kind: 'hit', role: 'chest', toward: 'back', speed: 0.65 },
    events: ['stumbled'],
    ends: 'standing',
    within: 4,
  },
  {
    id: 'teeter',
    family: 'balance',
    summary:
      'Pushed toward a drop at its toes, steps no foot past the edge: held back there, leaning away, arms circling, until it steadies.',
    trigger: { kind: 'reflex', key: 'teeter' },
    params: weight('teeter'),
    tuning: ['teeter', 'balance', 'body', 'windmill'],
    from: 'standing',
    needs: [{ kind: 'ledge', height: 1.1, ahead: 0.02 }],
    reflexes: {},
    stimulus: { kind: 'tip', toward: 'front', past: 0.04 },
    events: ['teetering'],
    ends: 'standing',
    within: 3,
  },
  {
    id: 'getUp',
    family: 'fall',
    summary:
      'At rest after a fall of its own, gets up by the clip of the side it lies on and stands, active again.',
    trigger: { kind: 'reflex', key: 'getUp' },
    params: weight('getUp'),
    tuning: ['getUp'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: FELL,
    events: ['lostBalance', 'fallen', 'settled', 'gotUp'],
    ends: 'standing',
    within: 12,
  },
  {
    id: 'brace',
    family: 'fall',
    summary: 'Falling, reaches its hands for where it will strike, elbows giving as they land.',
    trigger: { kind: 'reflex', key: 'brace' },
    params: weight('brace'),
    tuning: ['body', 'fall'],
    from: 'standing',
    needs: FLOOR,
    reflexes: { getUp: 0 },
    stimulus: FELL,
    events: ['lostBalance', 'braced'],
    ends: 'fallen',
    within: 3,
  },
  {
    id: 'protectHead',
    family: 'reaction',
    summary:
      'Struck on the head, or falling head first, brings its arms up beside it and drops its chin.',
    trigger: { kind: 'reflex', key: 'protectHead' },
    params: weight('protectHead'),
    tuning: ['body'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: { kind: 'hit', role: 'head', toward: 'back', speed: 0.16 },
    events: [],
    ends: 'standing',
    within: 2,
  },
  {
    id: 'overWall',
    family: 'fall',
    summary:
      'Its balance lost against a rail or a low wall, folds over the top and is carried across, legs after.',
    trigger: { kind: 'reflex', key: 'overWall' },
    params: weight('overWall'),
    tuning: ['overWall', 'fall'],
    from: 'standing',
    needs: [{ kind: 'floor' }, { kind: 'wall', height: 0.5, ahead: 0.55 }],
    reflexes: { getUp: 0 },
    stimulus: FELL,
    events: ['lostBalance', 'overWall', 'fallen'],
    ends: 'fallen',
    within: 2.5,
  },
  {
    id: 'windmill',
    family: 'fall',
    summary:
      'In a long fall, or held back at an edge, its arms circle the way its body turns — at an edge, the way it would tip over it —, taking its spin, until they reach for the ground.',
    trigger: { kind: 'reflex', key: 'windmill' },
    params: weight('windmill'),
    tuning: ['windmill'],
    from: 'standing',
    needs: [{ kind: 'ledge', height: 1.7, ahead: 0.28 }],
    reflexes: { getUp: 0 },
    stimulus: { kind: 'shove', toward: 'front', speed: 2.45 },
    events: ['lostBalance', 'fallen'],
    ends: 'fallen',
    within: 4,
  },
  {
    id: 'rollDownStairs',
    family: 'fall',
    summary:
      'Shoved at the top of a flight of stairs, it goes down them step after step, its arms about its head, to the ground below.',
    trigger: { kind: 'reflex', key: 'protectHead' },
    params: weight('protectHead'),
    tuning: ['fall'],
    from: 'standing',
    needs: [{ kind: 'stairs', steps: 8, rise: 0.1, run: 0.3, ahead: 0.3 }],
    reflexes: STAYS,
    stimulus: FELL,
    events: ['lostBalance', 'fallen'],
    ends: 'fallen',
    within: 6,
  },
  {
    id: 'writhe',
    family: 'fall',
    summary:
      'Lying after its fall, moves weakly about where it fell for a few seconds, then lets go.',
    trigger: { kind: 'reflex', key: 'writhe' },
    params: weight('writhe'),
    tuning: ['writhe', 'fall'],
    from: 'standing',
    needs: FLOOR,
    reflexes: { getUp: 0 },
    stimulus: FELL,
    events: ['lostBalance', 'fallen', 'settled'],
    ends: 'settled',
    within: 8,
  },
  {
    id: 'hit',
    family: 'reaction',
    summary: 'Pushes the part struck at a point: a punch, a thrown object, a bullet’s plain push.',
    trigger: { kind: 'call', method: 'hit' },
    params: {
      role: option('chest', RAGDOLL_ROLES),
      side: option(1, [-1, 1]),
      toward: option('back', RAGDOLL_WAYS),
      speed: push(0.33),
    },
    tuning: [],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 3,
  },
  {
    id: 'punch',
    family: 'reaction',
    summary:
      'A blow to the head: it goes with it, its neck giving and its trunk after it, and it comes back on its feet.',
    trigger: { kind: 'call', method: 'hit' },
    params: {
      role: option('head', RAGDOLL_ROLES),
      side: option(1, [-1, 1]),
      toward: option('left', RAGDOLL_WAYS),
      speed: push(0.2),
    },
    tuning: ['stagger'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 3,
  },
  {
    id: 'shot',
    family: 'shot',
    summary:
      'A bullet: its push, and the body answers as a shot one — flinch, turn, a hand to the wound, its head to it.',
    trigger: { kind: 'call', method: 'shot' },
    params: bullet('chest'),
    tuning: ['shot', 'body'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 3,
  },
  {
    id: 'shotFromBehind',
    family: 'shot',
    summary:
      'A bullet in the back: it is thrown forward and arches over it, no hand reaching a wound behind it.',
    trigger: { kind: 'call', method: 'shot' },
    params: bullet('chest', 'front'),
    tuning: ['shot', 'body'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 3,
  },
  {
    id: 'shotSnap',
    family: 'shot',
    summary:
      'The flinch as the bullet lands: the struck joint twitches away some ten degrees and back, each joint up to the pelvis less.',
    trigger: { kind: 'shot', key: 'snap' },
    params: reaction('snap', 'upperArm'),
    tuning: ['shot'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 1,
  },
  {
    id: 'shotSpin',
    family: 'shot',
    summary:
      'A bullet off the body’s axis turns it about its height, more the farther off, less with both feet down.',
    trigger: { kind: 'shot', key: 'spin' },
    params: reaction('spin', 'upperArm'),
    tuning: ['shot'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 2,
  },
  {
    id: 'shotGuts',
    family: 'shot',
    summary:
      'Struck in the belly from the front, doubles over: spine and neck bent forward, knees giving.',
    trigger: { kind: 'shot', key: 'guts' },
    params: reaction('guts', 'spine'),
    tuning: ['shot'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 3,
  },
  {
    id: 'shotKnees',
    family: 'shot',
    summary:
      'Shot, drops to its knees — shins folded under it, hips over its knees, trunk sagging — and stays a moment before it falls on.',
    trigger: { kind: 'shot', key: 'knees' },
    params: reaction('knees', 'chest'),
    tuning: ['shot'],
    from: 'standing',
    needs: FLOOR,
    reflexes: { getUp: 0 },
    stimulus: NOTHING,
    events: ['lostBalance', 'kneeled', 'fallen'],
    ends: 'fallen',
    within: 6,
  },
  {
    id: 'shotLook',
    family: 'shot',
    summary: 'Its head turns to the wound, then to where the shot came from.',
    trigger: { kind: 'shot', key: 'look' },
    params: reaction('look', 'upperArm'),
    tuning: ['shot', 'look', 'body'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 2,
  },
  {
    id: 'shotArms',
    family: 'shot',
    summary:
      'What a shot body’s arms do: a hand pressed on the wound, both out as for a fall, circling, or kept on their aim.',
    trigger: { kind: 'shot', key: 'arms' },
    params: { arms: option(RAGDOLL_SHOT_ARMS_DEFAULT, RAGDOLL_SHOT_ARM_MODES), ...bullet('spine') },
    tuning: ['shot', 'body'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 2,
  },
  {
    id: 'lookAt',
    family: 'arms',
    summary: 'Turns its head toward a point, as far and as fast as a neck does, and follows it.',
    trigger: { kind: 'call', method: 'lookAt' },
    params: { at: point(1, 0.9, 1) },
    tuning: ['look'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 1,
  },
  {
    id: 'aim',
    family: 'arms',
    summary:
      'Points an arm at a point — its hand, or the line of fire of what it holds, the other hand on its support.',
    trigger: { kind: 'call', method: 'aim' },
    params: { at: point(0.4, 0.8, 2), side: option(1, [-1, 0, 1]) },
    tuning: ['aim'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 1.5,
  },
  {
    id: 'aimSettings',
    family: 'config',
    summary:
      'Sets how an arm aims: how far out its hand is held, alone or with the other hand on what it holds, how fast it sweeps there and how soon it is up to that speed.',
    trigger: { kind: 'tuning', group: 'aim' },
    params: RAGDOLL_TUNING.aim,
    tuning: ['aim'],
    from: 'aiming',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 1.5,
  },
  {
    id: 'weapon',
    family: 'arms',
    summary:
      'Names what a hand holds and its line of fire — one hand, both hands on one, one in each —, which its aim then points.',
    trigger: { kind: 'call', method: 'weapon' },
    params: { at: point(0.2, 0.8, 2), side: option(1, [-1, 1]) },
    tuning: ['aim'],
    from: 'standing',
    needs: [{ kind: 'floor' }, { kind: 'weapon' }],
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 1.5,
  },
  {
    id: 'grab',
    family: 'arms',
    summary:
      'Reaches for a point with its hands and grips it once one touches: held there until released or pulled past its grip.',
    trigger: { kind: 'call', method: 'grab' },
    params: {
      at: point(0, 0.75, 0.22),
      hands: option(0, [-1, 0, 1]),
      strength: number(RAGDOLL_GRIP.strength, 'newtons'),
      pull: number(RAGDOLL_GRIP.pull),
    },
    tuning: ['grab'],
    from: 'standing',
    needs: [{ kind: 'floor' }, { kind: 'anchor' }],
    reflexes: {},
    stimulus: NOTHING,
    events: ['grabbed'],
    ends: 'gripping',
    within: 2,
  },
  {
    id: 'holdBar',
    family: 'arms',
    summary:
      'Takes hold of a bar over its head with both hands, each laid on it where its arm meets it, and grips: a pull-up bar, a bus’s rail, a branch.',
    trigger: { kind: 'call', method: 'grab' },
    params: {
      at: point(0, 1.01, 0.148),
      hands: option(0, [-1, 0, 1]),
      strength: number(RAGDOLL_GRIP.strength, 'newtons'),
      pull: number(RAGDOLL_GRIP.pull),
    },
    tuning: ['grab', 'aim'],
    from: 'standing',
    needs: [{ kind: 'floor' }, { kind: 'bar', up: 1.01, front: 0.148 }],
    reflexes: {},
    stimulus: NOTHING,
    events: ['grabbed'],
    ends: 'gripping',
    within: 2,
  },
  {
    id: 'release',
    family: 'arms',
    summary: 'Lets go of what a hand grips or reaches for.',
    trigger: { kind: 'call', method: 'release' },
    params: { side: option(0, [-1, 0, 1]) },
    tuning: [],
    from: 'gripping',
    needs: [{ kind: 'floor' }, { kind: 'anchor' }],
    reflexes: {},
    stimulus: NOTHING,
    events: ['released'],
    ends: 'standing',
    within: 1,
  },
  {
    id: 'attach',
    family: 'attach',
    summary:
      'Holds an object to a part by a joint of the world: a prop in a hand, a hat on a head, cuffs between two wrists, a body hung from a hook.',
    trigger: { kind: 'joint' },
    params: {},
    tuning: [],
    from: 'standing',
    needs: [{ kind: 'floor' }, { kind: 'object' }],
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 2,
  },
  acted(
    'lean',
    'balance',
    'lean',
    'Leans its weight and bends its trunk a way while it keeps its feet.',
    {
      params: way('front'),
      tuning: ['lean'],
    },
  ),
  acted(
    'leanRandom',
    'balance',
    'lean',
    'Leans a way of its own that wanders, as a body that cannot keep still.',
    {
      random: true,
      tuning: ['lean'],
    },
  ),
  acted(
    'leanToPoint',
    'balance',
    'lean',
    'Leans toward a point of the world, wherever it stands from it.',
    {
      params: ahead,
      tuning: ['lean'],
    },
  ),
  acted('leanToObject', 'balance', 'lean', 'Leans toward an object and follows it as it moves.', {
    object: true,
    needs: THING,
    tuning: ['lean'],
  }),
  acted(
    'hipsLean',
    'balance',
    'hipsLean',
    'Pushes its hips a way while its trunk bends back over its feet.',
    {
      params: way('right'),
      tuning: ['lean'],
    },
  ),
  acted(
    'hipsLeanRandom',
    'balance',
    'hipsLean',
    'Pushes its hips a way of its own that wanders, its trunk kept over its feet.',
    {
      random: true,
      tuning: ['lean'],
    },
  ),
  acted(
    'hipsLeanToPoint',
    'balance',
    'hipsLean',
    'Pushes its hips toward a point of the world, its trunk kept over its feet.',
    {
      params: ahead,
      tuning: ['lean'],
    },
  ),
  acted(
    'hipsLeanToObject',
    'balance',
    'hipsLean',
    'Pushes its hips toward an object and follows it as it moves.',
    {
      object: true,
      needs: THING,
      tuning: ['lean'],
    },
  ),
  acted(
    'forceLean',
    'balance',
    'forceLean',
    'Pushes its trunk a way by a share of its weight, which its ankles and hips hold or its steps follow.',
    {
      params: way('front'),
      tuning: ['lean'],
    },
  ),
  acted(
    'forceLeanRandom',
    'balance',
    'forceLean',
    'Pushes its trunk a way that wanders, as a body jostled in a crowd.',
    {
      random: true,
      tuning: ['lean'],
    },
  ),
  acted(
    'forceLeanToPoint',
    'balance',
    'forceLean',
    'Pushes its trunk toward a point of the world, as a body drawn there.',
    {
      params: ahead,
      tuning: ['lean'],
    },
  ),
  acted(
    'forceLeanToObject',
    'balance',
    'forceLean',
    'Pushes its trunk toward an object and follows it as it moves.',
    {
      object: true,
      needs: THING,
      tuning: ['lean'],
    },
  ),
  acted(
    'crouch',
    'pose',
    'crouch',
    'Lowers its pelvis and folds its trunk over its knees, on its feet.',
    {
      tuning: ['crouch'],
    },
  ),
  acted(
    'foetal',
    'pose',
    'curl',
    'Curls up where it lies, its knees to its chest and its hands by them.',
    {
      value: 'hug',
      params: { ...SHARE, hug: amount('curl') },
      tuning: ['curl'],
      from: 'lying',
      reflexes: STAYS,
      ends: 'fallen',
      within: 3,
    },
  ),
  acted(
    'rollUp',
    'pose',
    'curl',
    'Lets itself down from its feet and rolls up into a ball, its arms round its knees.',
    {
      value: 'hug',
      params: { ...SHARE, hug: amount('curl', 1) },
      tuning: ['curl'],
      reflexes: STAYS,
      ends: 'fallen',
      within: 4,
    },
  ),
  acted('tuck', 'fall', 'curl', 'Tucks into a ball in the air and lands so, rolling.', {
    value: 'hug',
    params: { ...SHARE, hug: amount('curl', 1) },
    tuning: ['curl'],
    from: 'falling',
    needs: DROP,
    reflexes: STAYS,
    events: ['fallen'],
    ends: 'fallen',
    within: 4,
  }),
  acted(
    'pedalLegs',
    'fall',
    'pedal',
    'Pedals its legs in the air as it falls, a half turn apart.',
    {
      value: 'rate',
      params: { ...SHARE, rate: amount('pedal'), side: option(0, [-1, 0, 1]) },
      tuning: ['pedal'],
      from: 'falling',
      needs: DROP,
      reflexes: STAYS,
      events: ['fallen'],
      ends: 'fallen',
      within: 4,
    },
  ),
  acted(
    'circleArms',
    'arms',
    'circleArms',
    'Circles its free arms about its shoulders, whatever else it does.',
    {
      value: 'rate',
      params: { ...SHARE, rate: amount('circleArms'), side: option(0, [-1, 0, 1]) },
      tuning: ['circle'],
    },
  ),
  acted(
    'shiver',
    'reaction',
    'shiver',
    'Trembles in every joint, its muscles tense, as in cold or fear.',
    {
      tuning: ['shiver'],
    },
  ),
  acted(
    'electrocute',
    'reaction',
    'spasm',
    'Seizes every joint in hard, fast jerks, its back arched, and falls where it stands.',
    {
      tuning: ['spasm'],
      reflexes: STAYS,
      events: ['lostBalance', 'fallen'],
      ends: 'fallen',
      within: 4,
    },
  ),
  acted(
    'onFire',
    'reaction',
    'flail',
    'Beats its own body with its hands, driven about on its feet, and rolls once it lies.',
    {
      tuning: ['flail'],
      ends: 'acting',
      within: 3,
    },
  ),
  acted(
    'dazed',
    'reaction',
    'sway',
    'Wanders on its feet, its head hanging, its arms slack and its answers slow.',
    {
      tuning: ['sway'],
      within: 4,
    },
  ),
  acted(
    'flinch',
    'reaction',
    'flinch',
    'Raises its guard toward what comes at it, bends away and ducks, for a moment.',
    {
      params: way('front'),
      tuning: ['flinch'],
    },
  ),
  acted(
    'dodge',
    'reaction',
    'dodge',
    'Throws itself aside off its planted feet, bent and ducked, its steps catching it.',
    {
      params: way('left'),
      tuning: ['dodge'],
      within: 3,
    },
  ),
  acted(
    'parry',
    'reaction',
    'guard',
    'Holds its forearms up between its head and what comes at it, for as long as it is asked: a block, a parry.',
    {
      params: way('front'),
    },
  ),
  acted(
    'clutch',
    'reaction',
    'clutch',
    'Brings its free hands to a part of its own body and holds them there: its heart, its throat.',
    {
      params: { ...SHARE, ...on('chest') },
    },
  ),
  acted(
    'braceForImpact',
    'reaction',
    'guard',
    'Holds its guard toward an object and follows it as it comes: braced for what is thrown at it.',
    {
      object: true,
      needs: THING,
    },
  ),
  acted(
    'injuredOnGround',
    'reaction',
    'clutch',
    'Lying wounded, brings its hands to its wound and holds them there.',
    {
      params: { ...SHARE, ...on('chest') },
      from: 'lying',
      reflexes: STAYS,
      ends: 'fallen',
    },
  ),
  acted(
    'force',
    'force',
    'force',
    'Pushes a part by a share of its weight for as long as it is held, along a way or toward a point.',
    {
      value: 'force',
      params: { ...way('back'), ...on('chest'), force: amount('force', 0.1) },
    },
  ),
  acted(
    'yanked',
    'force',
    'yank',
    'Jerks a part a way for a moment, the limb giving and the body after it.',
    {
      value: 'speed',
      params: { ...way('front'), ...on('hand'), speed: amount('yank') },
      tuning: ['pull'],
    },
  ),
  acted(
    'dragged',
    'force',
    'drag',
    'Draws a part along by a rope it reels in, the body following along the ground.',
    {
      value: 'speed',
      params: { ...way('front'), ...on('hand'), speed: amount('drag') },
      tuning: ['pull'],
      from: 'lying',
      reflexes: STAYS,
      ends: 'fallen',
      within: 3,
    },
  ),
  acted(
    'lifted',
    'force',
    'lift',
    'Lifts it off its feet by a part: it hangs from it, neither landed nor braced.',
    {
      value: 'speed',
      params: { ...SHARE, ...on('chest'), speed: amount('lift') },
      tuning: ['pull'],
      ends: 'hanging',
      within: 3,
    },
  ),
  acted(
    'hangFoot',
    'attach',
    'lift',
    'Hauls it up by a leg to a point above: it goes over and hangs head down, a body in a snare.',
    {
      value: 'speed',
      params: { ...SHARE, ...on('calf'), at: point(0, 1.6, 0), speed: amount('lift') },
      tuning: ['pull'],
      events: ['lostBalance'],
      ends: 'hanging',
      within: 5,
    },
  ),
  acted(
    'hangWrists',
    'attach',
    'lift',
    'Hauls it up by both wrists to a point above: it hangs at arm’s length, its feet off the ground.',
    {
      value: 'speed',
      params: {
        ...SHARE,
        ...on('hand'),
        twin: option(1, [0, 1]),
        at: point(0, 1.5, 0),
        speed: amount('lift'),
      },
      tuning: ['pull'],
      events: ['lostBalance'],
      ends: 'hanging',
      within: 5,
    },
  ),
  acted(
    'bound',
    'attach',
    'drag',
    'Ties both wrists to a point: its hands drawn together there and held; thrown, it goes no further than its arms let it.',
    {
      value: 'speed',
      params: {
        ...SHARE,
        ...on('hand'),
        twin: option(1, [0, 1]),
        at: point(0, 0.6, 0.2),
        speed: amount('drag'),
      },
      tuning: ['pull'],
      within: 3,
    },
  ),
  acted(
    'pinned',
    'attach',
    'lift',
    'Pins a part where it is, a rope to a point reeled at no speed — an arrow through it, a nail, a hook —: thrown, the body goes nowhere and hangs from it.',
    {
      value: 'speed',
      params: { ...SHARE, ...on('chest'), at: point(0, 0.73, 0), speed: amount('lift', 0) },
      tuning: ['pull'],
      stimulus: FELL,
      events: ['lostBalance'],
      ends: 'hanging',
      within: 3,
    },
  ),
  acted(
    'blast',
    'force',
    'blast',
    'Throws every part away from a point, upward too, weaker the farther, its muscles stunned and its head guarded.',
    {
      value: 'speed',
      params: { ...SHARE, at: point(0, 0.2, 0.6), speed: amount('blast') },
      tuning: ['blast'],
      reflexes: STAYS,
      events: ['fallen'],
      ends: 'fallen',
      within: 4,
    },
  ),
  acted(
    'pushStream',
    'force',
    'stream',
    'Pushes each part as a stream of air or water flowing past it does, by its side’s area and the square of the flow’s speed.',
    {
      value: 'speed',
      params: { ...way('back'), speed: amount('stream') },
      tuning: ['stream'],
      ends: 'acting',
      within: 3,
    },
  ),
  acted(
    'zeroG',
    'force',
    'weightless',
    'Takes its weight off: it floats, no balance and no landing, its limbs in the posture nothing weighs on.',
    {
      tuning: ['weightless'],
      ends: 'floating',
    },
  ),
  acted(
    'buoyancy',
    'force',
    'afloat',
    'Bears it up in water over its head, each part by the share of it under the surface, and slows what moves through it: it floats up off its feet.',
    {
      value: 'lift',
      params: { ...SHARE, at: point(0, 1.2, 0), lift: amount('afloat') },
      tuning: ['water', 'weightless'],
      needs: [{ kind: 'floor' }, { kind: 'water', up: 1.2 }],
      ends: 'floating',
      within: 3,
    },
  ),
  acted(
    'underwater',
    'force',
    'afloat',
    'Sinks through deep water it is heavier than, slowed all the way down, its limbs afloat.',
    {
      value: 'lift',
      params: { ...SHARE, at: point(0, 3, 0), lift: amount('afloat', 0.9) },
      tuning: ['water', 'weightless'],
      from: 'falling',
      needs: [...DROP, { kind: 'water', up: 3 }],
      ends: 'floating',
    },
  ),
  acted(
    'strike',
    'arms',
    'strike',
    'Throws a fist at a point, its weight behind it, and brings it back: a punch; with both hands, a shove.',
    {
      params: { ...SHARE, at: point(0, 0.7, 0.3), side: option(1, [-1, 0, 1]) },
      tuning: ['strike'],
    },
  ),
  acted(
    'shoveOther',
    'arms',
    'strike',
    'Shoves what stands before it with both hands, its weight behind them: another body, a door.',
    {
      params: { ...SHARE, at: point(0, 0.68, 0.3), side: option(0, [-1, 0, 1]) },
      tuning: ['strike'],
    },
  ),
  acted(
    'recoil',
    'arms',
    'recoil',
    'Kicks what an aiming hand fires back along its line of fire and up: its arm gives, its line climbs, and both come back.',
    {
      value: 'speed',
      params: { ...SHARE, side: option(1, [-1, 1]), speed: amount('recoil') },
      tuning: ['recoil'],
      from: 'aiming',
    },
  ),
  acted(
    'health',
    'condition',
    'health',
    'Weakens every muscle and hold, slows its answers and sags its stance as its health ebbs.',
    {
      value: 'health',
      params: { ...SHARE, health: amount('health') },
      tuning: ['health'],
    },
  ),
  acted(
    'selfAvoidance',
    'arms',
    'avoid',
    'Keeps its reaching hands out of its own trunk and head.',
    {
      tuning: ['avoid'],
    },
  ),
  acted(
    'injuredArm',
    'condition',
    'injuredArm',
    'Spares an arm: its muscles weak, no reflex posing it.',
    {
      params: { ...SHARE, side: option(1, [-1, 1]) },
      tuning: ['injured'],
    },
  ),
  acted(
    'injuredLeg',
    'condition',
    'injuredLeg',
    'Spares a leg: its muscles weak, its weight on the other.',
    {
      params: { ...SHARE, side: option(1, [-1, 1]) },
      tuning: ['injured'],
    },
  ),
  acted('fatigue', 'condition', 'fatigue', 'Wears it out over a time: weaker, lower, stooped.', {
    value: 'seconds',
    params: { ...SHARE, seconds: amount('fatigue') },
    tuning: ['fatigue'],
    within: 6,
  }),
  acted(
    'knockout',
    'condition',
    'giveWay',
    'Lets every muscle go at once: its legs give and it drops, neither braced nor writhing.',
    {
      value: 'seconds',
      params: { ...SHARE, seconds: amount('giveWay') },
      reflexes: STAYS,
      events: ['lostBalance', 'fallen'],
      ends: 'fallen',
      within: 4,
    },
  ),
  acted(
    'headShot',
    'shot',
    'giveWay',
    'Drops dead at a bullet in the head: every muscle gone at once, thrown the way it struck.',
    {
      value: 'seconds',
      params: { ...SHARE, seconds: amount('giveWay', 0) },
      reflexes: STAYS,
      stimulus: { kind: 'hit', role: 'head', toward: 'back', speed: 0.13 },
      events: ['lostBalance', 'fallen'],
      ends: 'fallen',
      within: 4,
    },
  ),
  acted(
    'shotRelax',
    'shot',
    'giveWay',
    'Goes slack over a time after a bullet: its muscles ebb, its legs give and it sinks.',
    {
      value: 'seconds',
      params: { ...SHARE, seconds: amount('giveWay', 1.5) },
      reflexes: STAYS,
      stimulus: { kind: 'hit', role: 'chest', toward: 'back', speed: 0.13 },
      events: ['lostBalance', 'fallen'],
      ends: 'fallen',
      within: 6,
    },
  ),
  acted(
    'friction',
    'config',
    'friction',
    'Scales the friction of every part, its share of what it rubs against: a greased body slides on, one caked in mud stops short.',
    {
      value: 'scale',
      params: { ...SHARE, scale: amount('friction') },
      from: 'lying',
      reflexes: STAYS,
      stimulus: { kind: 'shove', toward: 'front', speed: 2 },
      ends: 'fallen',
      within: 3,
    },
  ),
  {
    id: 'landJump',
    family: 'fall',
    summary:
      'Lands on its feet from a drop its legs take — a step down, a kerb, a low wall jumped off —, its knees giving, and keeps its balance; from higher, its balance is lost in the air and it falls.',
    trigger: { kind: 'tuning', group: 'fall' },
    params: RAGDOLL_TUNING.fall,
    tuning: ['fall', 'step'],
    from: 'falling',
    needs: [{ kind: 'floor' }, { kind: 'drop', height: 0.15 }],
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 2,
  },
  {
    id: 'fracture',
    family: 'reaction',
    summary:
      'Forced past its limits harder than its bone stands, a joint breaks: it turns loose beyond them and all that hangs below it hangs limp, its body standing on if it can — a leg or its back broken, it falls —, until it is made whole again.',
    trigger: { kind: 'tuning', group: 'fracture' },
    params: {
      ...RAGDOLL_TUNING.fracture,
      strength: { ...RAGDOLL_TUNING.fracture.strength, default: 0.25 },
    },
    tuning: ['fracture'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: { kind: 'hit', role: 'hand', side: 1, toward: 'back', speed: 0.45 },
    events: [],
    ends: 'broken',
    within: 1,
  },
  {
    id: 'stiffness',
    family: 'config',
    summary:
      'Sets its muscles’ own spring, their rate and their damping: a loose body that gives, a stiff one that barely does.',
    trigger: { kind: 'tuning', group: 'muscle' },
    params: RAGDOLL_TUNING.muscle,
    tuning: ['muscle'],
    from: 'standing',
    needs: FLOOR,
    reflexes: PLAIN,
    stimulus: { kind: 'hit', role: 'lowerArm', side: -1, toward: 'front', speed: 0.33 },
    events: [],
    ends: 'standing',
    within: 2,
  },
  {
    id: 'partStrength',
    family: 'config',
    summary:
      'Sets the muscle of a role’s parts and of those hanging from them: a limp arm on a body that stands.',
    trigger: { kind: 'setting', path: 'partStrength' },
    params: {
      role: option('upperArm', RAGDOLL_ROLES),
      strength: number({ ...RAGDOLL_CONTROLS.partStrength, default: 0.1 }),
    },
    tuning: [],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 2,
  },
  {
    id: 'balanceSettings',
    family: 'config',
    summary:
      'Sets how it steps to catch its balance: how far, how fast, how high its foot, how many steps in a row.',
    trigger: { kind: 'tuning', group: 'step' },
    params: RAGDOLL_TUNING.step,
    tuning: ['step'],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: STEP,
    events: ['stumbled'],
    ends: 'standing',
    within: 3,
  },
  {
    id: 'balanceReset',
    family: 'config',
    summary:
      'Gives back its tuning as its asset holds it, every value the page set forgotten: shoved, it steps as its asset has it step.',
    trigger: { kind: 'call', method: 'resetTuning' },
    params: {},
    tuning: [],
    from: 'standing',
    needs: FLOOR,
    reflexes: {},
    stimulus: STEP,
    events: ['stumbled'],
    ends: 'standing',
    within: 3,
  },
] as const satisfies readonly RagdollBehaviour[]

/** A behaviour's id (`RAGDOLL_BEHAVIOURS`). */
export type RagdollBehaviourId = (typeof RAGDOLL_BEHAVIOURS)[number]['id']

/** The rows by id, read once. */
const BY_ID: ReadonlyMap<string, RagdollBehaviour> = new Map(
  RAGDOLL_BEHAVIOURS.map((row): [string, RagdollBehaviour] => [row.id, row]),
)

/** The row of `id`; throws `RangeError` for none. */
export function ragdollBehaviour(id: string): RagdollBehaviour {
  const row = BY_ID.get(id)
  if (!row) throw new RangeError(`A ragdoll has no behaviour '${id}'.`)
  return row
}
