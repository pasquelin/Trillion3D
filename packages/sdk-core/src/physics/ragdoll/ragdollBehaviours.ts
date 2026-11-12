/**
 * THE CATALOGUE OF A RAGDOLL'S BEHAVIOURS (`RAGDOLL_BEHAVIOURS`): one row for each thing a ragdoll
 * does — what it is, which of NaturalMotion's Euphoria messages it answers (`EUPHORIA_MESSAGES`),
 * how a page starts it (`trigger`, `params`), what fits it to a body (`tuning`, the groups of
 * `RAGDOLL_TUNING`), and how to show it: the state the body starts in (`from`), what the scene
 * holds (`needs`), what is done to the body (`stimulus`), what it then tells (`events`) and the
 * state it is in `within` seconds (`ends`).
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
import type { RagdollTuningGroup } from './ragdollTuning.ts'

/** NaturalMotion's Euphoria messages, in the order of its reference: what a character there is
 *  asked. A row names the ones it answers (`RagdollBehaviour.euphoria`). */
export const EUPHORIA_MESSAGES = [
  'activePose',
  'animPose',
  'incomingTransforms',
  'bodyRelax',
  'setStiffness',
  'setMuscleStiffness',
  'setCharacterStrength',
  'setCharacterHealth',
  'setCharacterDamping',
  'configureLimits',
  'configureSoftLimit',
  'configureSelfAvoidance',
  'setCharacterCollisions',
  'setFrictionScale',
  'custom',
  'stopAllBehaviours',
  'bodyBalance',
  'configureBalance',
  'configureBalanceReset',
  'stayUpright',
  'staggerFall',
  'teeter',
  'balancerCollisionsReaction',
  'leanInDirection',
  'leanRandom',
  'leanToPosition',
  'leanTowardsObject',
  'hipsLeanInDirection',
  'hipsLeanRandom',
  'hipsLeanToPosition',
  'hipsLeanTowardsObject',
  'forceLeanInDirection',
  'forceLeanRandom',
  'forceLeanToPosition',
  'forceLeanTowardsObject',
  'catchFall',
  'braceForImpact',
  'highFall',
  'smartFall',
  'setFallingReaction',
  'rollDownStairs',
  'fallOverWall',
  'armsWindmill',
  'armsWindmillAdaptive',
  'pedalLegs',
  'bodyFoetal',
  'bodyRollUp',
  'bodyWrithe',
  'injuredOnGround',
  'upperBodyFlinch',
  'applyImpulse',
  'applyBulletImpulse',
  'forceToBodyPart',
  'configureBullets',
  'configureBulletsExtra',
  'shot',
  'shotNewBullet',
  'shotConfigureArms',
  'shotFallToKnees',
  'shotFromBehind',
  'shotHeadLook',
  'shotInGuts',
  'shotRelax',
  'shotShockSpin',
  'shotSnap',
  'configureShotInjuredArm',
  'configureShotInjuredLeg',
  'headLook',
  'pointArm',
  'pointGun',
  'pointGunExtra',
  'registerWeapon',
  'setWeaponMode',
  'fireWeapon',
  'grab',
  'defineAttachedObject',
  'configureConstraints',
  'dangle',
  'carried',
  'yanked',
  'buoyancy',
  'setCharacterUnderwater',
  'electrocute',
  'onFire',
] as const
/** One of Euphoria's messages. */
export type EuphoriaMessage = (typeof EUPHORIA_MESSAGES)[number]

/** What a behaviour is about: how the body is posed and driven, its balance on its feet, its
 *  fall, a hit and what it answers, a bullet's reactions, its head and arms, what is held to it,
 *  and what shapes every other. */
export const RAGDOLL_FAMILIES = [
  'pose',
  'balance',
  'fall',
  'reaction',
  'shot',
  'arms',
  'attach',
  'config',
] as const
export type RagdollFamily = (typeof RAGDOLL_FAMILIES)[number]

/** Where a ragdoll is (`Ragdoll.is`): on its feet, its balance kept (`'standing'`); taking a step
 *  to catch it; held back at a drop's edge; its balance lost; a hand braced on the ground, until
 *  it lies; down on its knees; going over a wall; fallen; lying on its front; every part at rest;
 *  a hand gripping. Several hold at once. */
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
] as const
export type RagdollState = (typeof RAGDOLL_STATES)[number]

/** The state a row's showing starts from: `'active'` and settled on its feet; lying at rest
 *  after a fall of its own; gripping what `grab` took; or whatever it is in. */
export const RAGDOLL_STARTS = ['standing', 'lying', 'gripping', 'any'] as const
export type RagdollStart = (typeof RAGDOLL_STARTS)[number]

/** A way across the ground in the body's own frame. */
export const RAGDOLL_WAYS = ['front', 'back', 'left', 'right'] as const
export type RagdollWay = (typeof RAGDOLL_WAYS)[number]

/** A point by the body: `right` and `front` of where it stands, `up` from its soles, each in its
 *  heights. */
export interface RagdollBodyPoint {
  readonly right: number
  readonly up: number
  readonly front: number
}

/** What a param is counted in: a plain number, seconds, radians, hertz, newtons, or the body's
 *  legs a second (a push: `speed × leg × mass` N·s). */
export type RagdollParamUnit =
  'ratio' | 'seconds' | 'radians' | 'hertz' | 'newtons' | 'legsPerSecond'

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
] as const
export type RagdollCall = (typeof RAGDOLL_CALLS)[number]

/** What a row sets on a ragdoll: its mode, its muscles' strength, its hold, the blend of a role's
 *  parts and those below, its damping, the reach of a role's joints' limits, every joint's soft
 *  limit. */
export const RAGDOLL_SETTINGS = [
  'mode',
  'strength',
  'hold',
  'blend',
  'damping',
  'limits',
  'softLimits',
] as const
export type RagdollSetting = (typeof RAGDOLL_SETTINGS)[number]

/**
 * How a page starts a behaviour. `'reflex'`: a weight of `Ragdoll.reflexes`, which then answers
 * its situation by itself (param `weight`). `'shot'`: a reaction of `Ragdoll.shot` — a weight, or
 * its arms' mode —, shown by a shot with that reaction alone. `'call'`: one of the ragdoll's
 * methods, its params the row's. `'setting'`: a value set on the ragdoll. `'joint'`: a joint the
 * page adds to the world between a part and what it holds (`joint.fixed(ragdoll.part(…), object)`),
 * which no ragdoll can add itself: `perform` refuses the row.
 */
export type RagdollTrigger =
  | { readonly kind: 'reflex'; readonly key: RagdollReflexName }
  | { readonly kind: 'shot'; readonly key: RagdollShotName | 'arms' }
  | { readonly kind: 'call'; readonly method: RagdollCall }
  | { readonly kind: 'setting'; readonly path: RagdollSetting }
  | { readonly kind: 'joint' }
export const RAGDOLL_TRIGGERS = ['reflex', 'shot', 'call', 'setting', 'joint'] as const

/**
 * What the scene holds for a row, lengths in the body's measures: the ground it stands on; a
 * platform it stands on whose edge is `ahead` legs in front of its soles' front — its toes, its
 * shins' ends with no feet —, the ground `height` heights below; a wall `height` heights tall,
 * `ahead` legs in front of it; a fixed point to take hold of
 * (the row's param `at`); a simulated object within reach; a weapon — a simulated object jointed
 * to its right hand.
 */
export type RagdollNeed =
  | { readonly kind: 'floor' }
  | { readonly kind: 'ledge'; readonly height: number; readonly ahead: number }
  | { readonly kind: 'wall'; readonly height: number; readonly ahead: number }
  | { readonly kind: 'anchor' }
  | { readonly kind: 'object' }
  | { readonly kind: 'weapon' }
export const RAGDOLL_NEEDS = ['floor', 'ledge', 'wall', 'anchor', 'object', 'weapon'] as const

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
export const RAGDOLL_STIMULI = ['none', 'shove', 'tip', 'hit'] as const

/** A row of the catalogue. */
export interface RagdollBehaviour {
  /** Its name, kept: what `Ragdoll.perform` takes and a page links to. */
  readonly id: string
  readonly family: RagdollFamily
  /** What it does, one sentence. */
  readonly summary: string
  /** The Euphoria messages it answers; none, a behaviour Euphoria has not. */
  readonly euphoria: readonly EuphoriaMessage[]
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

/** Every behaviour a ragdoll has. */
export const RAGDOLL_BEHAVIOURS = [
  {
    id: 'activePose',
    family: 'pose',
    summary:
      'Drives every part toward the animation by its muscles: it looks animated, gives under what strikes it and comes back.',
    euphoria: ['activePose', 'incomingTransforms'],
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
    euphoria: ['animPose'],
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
    euphoria: ['bodyRelax'],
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
    euphoria: [],
    trigger: { kind: 'call', method: 'recover' },
    params: { seconds: number(RAGDOLL_CONTROLS.recover, 'seconds') },
    tuning: [],
    from: 'lying',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 1,
  },
  {
    id: 'stop',
    family: 'pose',
    summary:
      'Gives the body back to the animation at once: every part on its pose, still, nothing simulated.',
    euphoria: ['stopAllBehaviours'],
    trigger: { kind: 'setting', path: 'mode' },
    params: { mode: option('animated', RAGDOLL_MODES) },
    tuning: [],
    from: 'any',
    needs: FLOOR,
    reflexes: {},
    stimulus: NOTHING,
    events: [],
    ends: 'standing',
    within: 0.5,
  },
  {
    id: 'strength',
    family: 'config',
    summary:
      'Scales every muscle at once: weak, it sags and sways under a hit; strong, it barely gives.',
    euphoria: ['setCharacterStrength'],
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
    euphoria: ['stayUpright'],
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
    euphoria: ['setCharacterDamping'],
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
    euphoria: ['configureLimits'],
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
      'Springs every joint back before its limit: a limb slows into the end of its range where it struck it.',
    euphoria: ['configureSoftLimit'],
    trigger: { kind: 'setting', path: 'softLimits' },
    params: {
      margin: number({ default: 0.3, minimum: 0.01, maximum: Math.PI }, 'radians'),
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
    euphoria: ['bodyBalance'],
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
    euphoria: ['staggerFall'],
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
    euphoria: ['teeter'],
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
    euphoria: [],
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
    euphoria: ['catchFall'],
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
    euphoria: [],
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
    euphoria: ['fallOverWall'],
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
    euphoria: ['armsWindmillAdaptive'],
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
    id: 'writhe',
    family: 'fall',
    summary:
      'Lying after its fall, moves weakly about where it fell for a few seconds, then lets go.',
    euphoria: ['bodyWrithe'],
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
    euphoria: ['applyImpulse', 'applyBulletImpulse'],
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
    id: 'shot',
    family: 'shot',
    summary:
      'A bullet: its push, and the body answers as a shot one — flinch, turn, a hand to the wound, its head to it.',
    euphoria: ['shot', 'shotNewBullet'],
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
    id: 'shotSnap',
    family: 'shot',
    summary:
      'The flinch as the bullet lands: the struck joint twitches away some ten degrees and back, each joint up to the pelvis less.',
    euphoria: ['shotSnap'],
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
    euphoria: ['shotShockSpin'],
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
    euphoria: ['shotInGuts'],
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
    euphoria: ['shotFallToKnees'],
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
    euphoria: ['shotHeadLook'],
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
    euphoria: ['shotConfigureArms'],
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
    euphoria: ['headLook'],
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
    euphoria: ['pointArm', 'pointGun'],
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
    id: 'weapon',
    family: 'arms',
    summary:
      'Names what a hand holds and its line of fire — one hand, both hands on one, one in each —, which its aim then points.',
    euphoria: ['registerWeapon', 'setWeaponMode'],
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
    euphoria: ['grab'],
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
    id: 'release',
    family: 'arms',
    summary: 'Lets go of what a hand grips or reaches for.',
    euphoria: [],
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
    euphoria: ['defineAttachedObject', 'configureConstraints'],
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
