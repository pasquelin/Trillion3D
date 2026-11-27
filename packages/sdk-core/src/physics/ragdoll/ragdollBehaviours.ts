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
import { ENGINE_CHANNELS, RESPONSE_NAMES } from '../collisionChannels.ts'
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
import {
  RAGDOLL_TUNING,
  type RagdollTuningGroup,
  type RagdollTuningSpec,
  type RagdollTuningUnit,
} from './ragdollTuning.ts'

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
 *  a hand gripping, its left one gripping, its right one gripping — each while its own grip holds
 *  —; an act at work (`Ragdoll.act`); floating, nothing weighing on it; hanging by
 *  the part that lifts it; pulled, a rope of a yank, a drag or a lift holding a part of it;
 *  broken, a joint of it past what `RAGDOLL_TUNING.fracture` lets it stand; passive, a body with
 *  nothing to stand on — a quadruped, a bird, a tail —, which never balances nor gets up; carried,
 *  borne off its feet by what carries it (`act('carried')`), never fallen then; seated, its pelvis
 *  in the seat it rides in (`act('ride')`), never fallen then; torn, a part of it torn off for
 *  good (`RAGDOLL_TUNING.tear`); the animation's alone (`'animated'`), its mode `'animated'` and no recovery still blending its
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
  'gripLeft',
  'gripRight',
  'acting',
  'floating',
  'hanging',
  'pulled',
  'broken',
  'passive',
  'carried',
  'seated',
  'torn',
  'animated',
] as const
/** A state a ragdoll is in (`RAGDOLL_STATES`). */
export type RagdollState = (typeof RAGDOLL_STATES)[number]

/** The state a row's showing starts from: `'active'` and settled on its feet; lying at rest
 *  after a fall of its own, `'active'` again where it lies, its get-up off; gripping what `grab`
 *  took; on its feet, its arm pointed where the row `aim` points it; `'active'` and let go in the
 *  air, its soles as high above the ground as its row's drop says (`needs`); hanging by both hands
 *  from its row's bar or platform's edge, its arms straight and its soles off the ground — stood
 *  under it, it took hold of it overhead, each hand under its shoulder (`grab`, one a side), and
 *  once both gripped the ground went a third of its height lower —; on its feet carrying its row's
 *  object in both hands before its chest, taken up by `act('carry')` until both hands hold it off
 *  the ground; seated in its row's vehicle, asked `act('ride')` about it — stood before its seat,
 *  it let itself down into it —, the vehicle then set off; or whatever it is in. */
export const RAGDOLL_STARTS = [
  'standing',
  'lying',
  'gripping',
  'aiming',
  'falling',
  'hanging',
  'carrying',
  'riding',
  'any',
] as const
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
 *  limits, every joint's soft limit, the pose of one part (`RagdollPartControl.pose`), what its
 *  parts collide with (`Ragdoll.collision`). */
export const RAGDOLL_SETTINGS = [
  'mode',
  'strength',
  'hold',
  'blend',
  'partStrength',
  'damping',
  'limits',
  'softLimits',
  'pose',
  'collision',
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
 * object its scene holds for `object`; `with`, the acts asked along with it,
 * after it, each at the row's `weight`: its name, the row's params it takes as its options
 * (`takes`, of `toward`, `at`, `role`, `side` and `twin` — the leg a limp spares —), which the
 * row's own act is then not asked, and the param its own number is (`value`), as the row's act's.
 * `'tuning'`: a group of `Ragdoll.tuning`, its values the row's params. Whatever its trigger, a row
 * may set a group of the tuning first (`RagdollBehaviour.tuned`).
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
      readonly with?: readonly {
        readonly act: RagdollActName
        readonly takes?: readonly ('toward' | 'at' | 'role' | 'side' | 'twin')[]
        readonly value?: string
      }[]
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
 * shins' ends with no feet —, the ground `height` heights below; a wall `height` heights tall, its
 * near face `ahead` legs in front of the body's own place — where its model stands, between its
 * ankles, not its soles' front —, behind it for a negative `ahead`, never nearer that place than
 * the body itself reaches that way as it is staged, past its touch gap (`tuning.body.touchGap`): no
 * wall stands in the body it is staged for, nor on it; a fixed point to take hold of (the row's
 * param `at`); a simulated object within reach; a weapon — a simulated object jointed to its right
 * hand, which, jointed with `collide: false`, passes through the whole body; a drop —
 * nothing under its soles for `height` heights, where a row that starts `'falling'` is let go:
 * upright and still unless the drop says how — its top tilted `tilt` radians toward `toward` (its
 * front unless named), turning `spin` rad/s and moving `run` legs a second that way; let go tilted
 * or turning, its balance is lost as it leaves (its animation stays upright: what it lands back on
 * its feet into) —; a flight of `steps` stairs going down in front of it from the landing it stands on, each `rise`
 * heights lower and `run` legs deep, the first's edge `ahead` legs in front of its soles' front;
 * a fixed bar across its way to take hold of, `up` heights above its soles — `measures.stand`
 * under its root part — and `front` heights ahead of them (the row's param `at`); the world's water
 * (`world.physics.water`), still, its surface `up` heights over its soles as staged, `lift` times as dense
 * as the body — its parts' masses over their capsules' volume —, laid as the row starts: over 1 it
 * floats, under 1 it sinks — a person with its lungs full floats at 1.03 —; a beam `width` legs wide
 * along its front through its place, its top `height` heights
 * over the ground and as long as a few steps each way: it stands on it — a beam no wider than
 * its feet stand apart holds both of them as it starts; a creature in the person's place — a body
 * of four legs and a tail, its own kind's ragdoll (`'foreLeg'`, `'hindLeg'`, `'tail'`) —, shown
 * as the person would be; a floor of `friction` under it a few steps each way, its top a
 * centimetre over the ground — ice at 0.03, the contact's friction the mean of it and the soles',
 * as the world meets two bodies —; a platform under it a few steps each way, its top a tenth of a
 * metre over the ground, kinematic — moved by its node each frame, as a page moves any kinematic
 * body: the simulation follows it over the step and it is drawn where it is —, that sets off along
 * `toward` once the row is shown, gathering speed at `accel` legs a second each second to `speed`
 * legs a second and going on at it till the row's showing is over (`within`), then slowing as it
 * gathered to rest; the
 * ground under it a slope rising `angle` radians toward its front through its place, a few steps
 * each way, its low end on the ground; a step up across its way `rise` heights high and `run` legs
 * deep, its near face `ahead` legs in front of its soles' front — a kerb, or, shallower than a
 * sole, a lip it trips on; a platform to climb onto, its top `height` heights over the ground and
 * deep enough to stand on, its near face `ahead` legs in front of the body's own place, going down
 * past the ground a hanging start lowers; a ladder of `rungs` rungs as static boxes, each `width`
 * heights wide across its way, the lowest `spacing` heights over the ground and each next as much
 * over the one under it, their middles' line `front` heights ahead of its soles — `measures.stand`
 * under its root part —: its foot, the row's param `at`; a crate — the object it is given —, a cube `size`
 * heights wide weighing `mass` times the body's own mass, before it on a fixed stand `high`
 * heights tall as wide as it — on the ground with none —, its near face `ahead` legs in front of
 * its soles' front; `count` other ragdolls made from its own asset — characters —, the first `ahead`
 * legs in front of its place and `aside` legs to its right, each next turned `around` radians
 * about its place toward its right, each facing its front (`faces` `'ahead'`) or its place
 * (`'body'`), standing, or — `from` `'lying'` — let fall there and at rest before it is shown; once
 * it is staged, each asked the act `asked` along the way to its place; the row's object, about
 * whose body its act is (`Ragdoll.act`'s `object`), the first one's part of role `about` — on
 * `side` where it has two; a pool of mud before it, its surface level with the platform it stands
 * on, `height` heights tall — the pool as deep —, its edge `ahead` legs in front of its soles'
 * front, the pool's floor the ground, the mud the world's water at that level, `density` kg/m³,
 * its `yield` and `suction` Pa (`WaterSpec`), laid as the row starts; a trampoline under it a few steps each
 * way, its bed `height` heights over the ground, sprung up and down alone — the body's weight
 * pressing it `give` legs at rest — and giving a body on it back `bounce` of the speed it meets it
 * at (a drop's `height` still counted from the ground); a vehicle of the engine's (`vehicle.car`)
 * on a long road, its seat's point — its origin — a thigh behind the body's place, where its
 * pelvis sits — the row's object, the seat its act is about —, sized by the body: an open top, a seat back behind its pelvis, a cushion
 * under it, a floor its soles stand on in front of the cushion, a dashboard a little before its
 * knees as high as its hips seated, the frame's sills at its sides; once the body is seated
 * (`'riding'`), driven straight ahead at full throttle to `speed` legs a second and held there, till
 * its front strikes a fixed wall across the road whose near face stood `ahead` legs before it,
 * stopping it dead.
 */
export type RagdollNeed =
  | { readonly kind: 'floor' }
  | { readonly kind: 'ledge'; readonly height: number; readonly ahead: number }
  | { readonly kind: 'wall'; readonly height: number; readonly ahead: number }
  | { readonly kind: 'anchor' }
  | { readonly kind: 'object' }
  | { readonly kind: 'weapon' }
  | {
      readonly kind: 'drop'
      readonly height: number
      readonly tilt?: number
      readonly toward?: RagdollWay
      readonly spin?: number
      readonly run?: number
    }
  | {
      readonly kind: 'stairs'
      readonly steps: number
      readonly rise: number
      readonly run: number
      readonly ahead: number
    }
  | { readonly kind: 'bar'; readonly up: number; readonly front: number }
  | { readonly kind: 'water'; readonly up: number; readonly lift: number }
  | { readonly kind: 'beam'; readonly width: number; readonly height: number }
  | { readonly kind: 'creature' }
  | { readonly kind: 'ice'; readonly friction: number }
  | {
      readonly kind: 'mover'
      readonly toward: RagdollWay
      readonly accel: number
      readonly speed: number
    }
  | { readonly kind: 'slope'; readonly angle: number }
  | { readonly kind: 'step'; readonly rise: number; readonly run: number; readonly ahead: number }
  | { readonly kind: 'platform'; readonly height: number; readonly ahead: number }
  | {
      readonly kind: 'ladder'
      readonly rungs: number
      readonly spacing: number
      readonly width: number
      readonly front: number
    }
  | {
      readonly kind: 'crate'
      readonly mass: number
      readonly size: number
      readonly ahead: number
      readonly high: number
    }
  | {
      readonly kind: 'character'
      readonly count: number
      readonly ahead: number
      readonly aside: number
      readonly around: number
      readonly faces: 'ahead' | 'body'
      readonly from: 'standing' | 'lying'
      readonly asked?: RagdollActName
      readonly about?: RagdollRole
      readonly side?: -1 | 1
    }
  | {
      readonly kind: 'mud'
      readonly height: number
      readonly ahead: number
      readonly density: number
      readonly yield: number
      readonly suction: number
    }
  | {
      readonly kind: 'trampoline'
      readonly height: number
      readonly give: number
      readonly bounce: number
    }
  | { readonly kind: 'vehicle'; readonly speed: number; readonly ahead: number }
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
  'beam',
  'creature',
  'ice',
  'mover',
  'slope',
  'step',
  'platform',
  'ladder',
  'crate',
  'character',
  'mud',
  'trampoline',
  'vehicle',
] as const

/**
 * What is done to the body once the row is started, for it to show: nothing more; a shove on its
 * trunk — shared by its pelvis, spine and chest — along `toward`; a tip, such a shove sized to
 * carry its capture point — where its weight would come to rest pivoting over its soles: its
 * centre of mass, plus its speed over √(g / h), h that centre's height — `past` legs beyond its
 * soles' front, the same lean past its feet on any body, whatever its feet and build; a hit on
 * its part of `role` (`side` where it has two); a bullet there, its push the hit's, the body
 * answering with a shot's own reactions (`Ragdoll.shot`'s defaults); or its row's object thrown at
 * it from where its scene holds it, on the path under gravity that brings its centre to the point
 * `up` heights over the body's soles — its chest by default (`RAGDOLL_STAGING.start.throwAt`, the
 * staging's own when staged) —, `speed` across the ground. `speed` is the push, or the throw, in
 * the body's legs a second. A tip and a throw are sized for the gravity of the world a staged
 * showing is given, else the engine's (`GRAVITY_PRESETS.earth`). The rows the catalogue shows by
 * `STEP`, shoves on the trunk that promise a step on level ground that holds its soles, say theirs
 * by the body's measure, a tip: a shove of so many legs a second carries a body on short soles past
 * them and leaves one on long soles within them, held by its ankles with no step.
 */
export type RagdollStimulus =
  | { readonly kind: 'none' }
  | { readonly kind: 'shove'; readonly toward: RagdollWay; readonly speed: number }
  | { readonly kind: 'tip'; readonly toward: RagdollWay; readonly past: number }
  | {
      readonly kind: 'hit' | 'shot'
      readonly role: RagdollRole
      readonly side?: -1 | 1
      readonly toward: RagdollWay
      readonly speed: number
    }
  | { readonly kind: 'throw'; readonly speed: number; readonly up?: number }
/** Every kind of thing done to the body for a row to show. */
export const RAGDOLL_STIMULI = ['none', 'shove', 'tip', 'hit', 'shot', 'throw'] as const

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
  /** The group of `Ragdoll.tuning` it sets before it starts, whatever its trigger, each value a
   *  param of the row — a gait's numbers, a person's air (`windmill`) beside its landing, a sole a
   *  blow sweeps (`slip`) beside a hit —: the values given and those the row sets of its own. */
  readonly tuned?: RagdollTuningGroup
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
  /** The state it is in `within` seconds after: what its showing is judged by — a row of a held
   *  act is not stopped then; `act(name, null)` ends it. */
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
/** How far past its soles' front a tip that steps the body carries its capture point, legs
 *  (`RagdollStimulus` 'tip'): a lean one step catches, the same on any body whatever its feet —
 *  the push `SHOVE` gives a body standing on its calves' ends, a step where `SHOVE` leaves a
 *  body on long feet within its soles. */
const STEP_PAST = 0.166
/** A tip that makes a person step, on short feet or long (`STEP_PAST`): what a row shows that
 *  shoves the trunk for a step on level ground that holds its soles. */
const STEP: RagdollStimulus = { kind: 'tip', toward: 'front', past: STEP_PAST }
/** A shove of a set speed, legs a second: on ground that holds its soles, one that steps a body
 *  standing on its calves' ends, and none on long feet. Kept by a row that promises no step — a
 *  body held to its animation —, by a step on ice and by a step up a slope, where tipped as
 *  `STEP` a body standing on its calves' ends falls, and a set speed steps no body on long feet
 *  up the slope. `stepUp` at its kerb keeps a set speed of its own, which steps no body on long
 *  feet; tipped, a body on long feet falls there. */
const SHOVE: RagdollStimulus = { kind: 'shove', toward: 'front', speed: 0.65 }
/** A shove that throws a person down. */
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
/** A person's hands (`RAGDOLL_TUNING.grip`), which hold a little past its weight. */
const PERSON_HANDS = { load: 0.9 } as const
/** A grab's own params (`Ragdoll.grab`): the hands that reach, the grip's strength and pull. */
const GRIP = {
  hands: option(0, [-1, 0, 1]),
  strength: number(RAGDOLL_GRIP.strength, 'newtons'),
  pull: number(RAGDOLL_GRIP.pull),
}

/** The values of `RAGDOLL_TUNING[group]` as a row's params, each `defaults` names at its own default
 *  in place of the group's: a gait's numbers, a trained body's, a weaker grip. */
function retuned<G extends RagdollTuningGroup>(
  group: G,
  defaults: Readonly<Partial<Record<keyof (typeof RAGDOLL_TUNING)[G], number>>>,
) {
  const specs: Readonly<Record<string, RagdollTuningSpec>> = RAGDOLL_TUNING[group]
  const given: Readonly<Partial<Record<string, number>>> = defaults
  return Object.fromEntries(
    Object.entries(specs).map(([name, spec]) => [
      name,
      { ...spec, default: given[name] ?? spec.default },
    ]),
  )
}

/** What a row says beyond its name, its family, its summary and its trigger. */
type Shown = Partial<Omit<RagdollBehaviour, 'id' | 'family' | 'summary' | 'trigger'>>

/** The row `id`, started by `trigger`: no params and no tuning, started `'standing'` on the ground
 *  with its own reflexes, nothing done to it, telling nothing and on its feet 2 s after, but for
 *  what `shown` says. */
function row<I extends string>(
  id: I,
  family: RagdollFamily,
  summary: string,
  trigger: RagdollTrigger,
  shown: Shown = {},
): RagdollBehaviour & { readonly id: I } {
  return {
    id,
    family,
    summary,
    trigger,
    params: {},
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

/** The row `id` of the group `group` of the tuning: its params the group's values (`retuned`'s,
 *  for a row that sets a person's), its tuning the group and `shown`'s others, else as `row`. */
function tuningRow<I extends string>(
  id: I,
  family: RagdollFamily,
  group: RagdollTuningGroup,
  summary: string,
  { tuning: others = [], ...shown }: Shown = {},
): RagdollBehaviour & { readonly id: I } {
  return row(
    id,
    family,
    summary,
    { kind: 'tuning', group },
    { params: RAGDOLL_TUNING[group], tuning: [group, ...others], ...shown },
  )
}

/** What a row of an act says beyond its name: what its trigger asks of the act — its own number
 *  as the param `value.param` (its default `value.initial`, else the act's) —, and the rest. */
type ShownAct = Shown &
  Pick<Extract<RagdollTrigger, { kind: 'act' }>, 'random' | 'object' | 'with'> & {
    readonly value?: { readonly param: string; readonly initial?: number }
  }

/** The row `id` of the act `name`: its params its share (`SHARE`), else as `row`, but for what
 *  `shown` says. */
function acted<I extends string>(
  id: I,
  family: RagdollFamily,
  name: RagdollActName,
  summary: string,
  { value, random, object, with: also, params = SHARE, ...shown }: ShownAct = {},
): RagdollBehaviour & { readonly id: I } {
  const about = {
    ...(value && { value: value.param }),
    ...(random && { random }),
    ...(object && { object }),
    ...(also && { with: also }),
  }
  const own = value ? { [value.param]: amount(name, value.initial) } : {}
  return row(
    id,
    family,
    summary,
    { kind: 'act', act: name, ...about },
    { params: { ...params, ...own }, ...shown },
  )
}
const THING: readonly RagdollNeed[] = [{ kind: 'floor' }, { kind: 'object' }]
const DROP: readonly RagdollNeed[] = [{ kind: 'floor' }, { kind: 'drop', height: 1 }]
/** `RAGDOLL_TUNING.roll` as a row's params: a trained person's landing. */
const TRAINED = retuned('roll', { skill: 1 })
/** `RAGDOLL_TUNING.windmill` as a row's params: a person's air — its trunk righted, its legs
 *  pedalling and tucked, a twist about its length where its arms cannot turn it. */
const AIR = retuned('windmill', { right: 4, legs: 0.5, tuck: 0.6, trunkTwist: 0.7, follow: 1 })
/** A bar to hang from: overhead, a shade ahead of its shoulders, within its reach. */
const HUNG: readonly RagdollNeed[] = [{ kind: 'floor' }, { kind: 'bar', up: 1.12, front: 0.1 }]
/** The ground and a crate on it — or on a stand `high` heights tall —, `mass` of the body's own,
 *  `size` heights wide, its near face `ahead` legs before its soles' front. */
const crate = (mass: number, size: number, ahead: number, high = 0): readonly RagdollNeed[] => [
  { kind: 'floor' },
  { kind: 'crate', mass, size, ahead, high },
]
/** A car it rides in, driven at 12 legs a second — some 40 km/h for an adult — into a wall 40
 *  legs on: a run-up the car reaches that speed in. */
const CRASH: readonly RagdollNeed[] = [{ kind: 'floor' }, { kind: 'vehicle', speed: 12, ahead: 40 }]

/** Every behaviour a ragdoll has. */
export const RAGDOLL_BEHAVIOURS = [
  row(
    'activePose',
    'pose',
    'Drives every part toward the animation by its muscles: it looks animated, gives under what strikes it and comes back.',
    { kind: 'setting', path: 'mode' },
    {
      params: { mode: option('active', RAGDOLL_MODES) },
      from: 'any',
      reflexes: PLAIN,
      stimulus: { kind: 'hit', role: 'lowerArm', side: -1, toward: 'front', speed: 0.33 },
    },
  ),
  row(
    'animPose',
    'pose',
    'Puts the parts of a role, and those hanging from them, exactly on the animation while the rest is simulated: animated legs under a body that flinches.',
    { kind: 'setting', path: 'blend' },
    {
      params: {
        role: option('thigh', RAGDOLL_ROLES),
        blend: number({ ...RAGDOLL_CONTROLS.blend, default: 0 }),
      },
      reflexes: PLAIN,
      stimulus: { kind: 'hit', role: 'chest', toward: 'back', speed: 0.5 },
    },
  ),
  row(
    'relax',
    'pose',
    'Lets go of every muscle: it drops as a plain ragdoll, its fall’s reflexes still its own.',
    { kind: 'call', method: 'fall' },
    { events: ['lostBalance', 'fallen', 'settled'], ends: 'settled', within: 6 },
  ),
  row(
    'recover',
    'pose',
    'Blends the pose it lies in back into the animation over a time, where its model stands.',
    { kind: 'call', method: 'recover' },
    {
      params: { seconds: number(RAGDOLL_CONTROLS.recover, 'seconds') },
      from: 'lying',
      ends: 'animated',
      within: 1,
    },
  ),
  row(
    'stop',
    'pose',
    'Gives the body back to the animation at once: every part on its pose, still, nothing simulated.',
    { kind: 'setting', path: 'mode' },
    {
      params: { mode: option('animated', RAGDOLL_MODES) },
      from: 'any',
      ends: 'animated',
      within: 0.5,
    },
  ),
  row(
    'strength',
    'config',
    'Scales every muscle at once: weak, it sags and sways under a hit; strong, it barely gives.',
    { kind: 'setting', path: 'strength' },
    {
      params: { strength: number(RAGDOLL_CONTROLS.strength) },
      reflexes: PLAIN,
      stimulus: { kind: 'hit', role: 'chest', toward: 'back', speed: 0.5 },
      within: 3,
    },
  ),
  row(
    'stayUpright',
    'balance',
    'Holds every part at the animation’s place in the world: pushed, it is drawn back to where it stood.',
    { kind: 'setting', path: 'hold' },
    {
      params: { hold: number(RAGDOLL_CONTROLS.hold) },
      reflexes: PLAIN,
      stimulus: SHOVE,
      within: 3,
    },
  ),
  row(
    'damping',
    'config',
    'Slows each part’s speed and spin, and the whole body’s tumbling past a rate: a fall that neither whips nor cartwheels on.',
    { kind: 'setting', path: 'damping' },
    {
      params: {
        linear: number(RAGDOLL_DAMPING.linear),
        angular: number(RAGDOLL_DAMPING.angular),
        tumble: number({ ...RAGDOLL_DAMPING.tumble, default: 2 }),
        tumbleAbove: number({ ...RAGDOLL_DAMPING.tumbleAbove, default: 2 }),
      },
      reflexes: STAYS,
      stimulus: FELL,
      events: ['lostBalance', 'fallen'],
      ends: 'fallen',
      within: 3,
    },
  ),
  row(
    'limits',
    'config',
    'How far each joint swings and twists is its asset’s — its cones, their middles, its twist range —; scaled for a role, its joints are tighter or looser.',
    { kind: 'setting', path: 'limits' },
    {
      params: {
        role: option('calf', RAGDOLL_ROLES),
        scale: number({ default: 0.5, minimum: 0, maximum: 2 }),
      },
      reflexes: STAYS,
      stimulus: FELL,
      events: ['lostBalance', 'fallen'],
      ends: 'fallen',
      within: 3,
    },
  ),
  row(
    'softLimits',
    'config',
    'Springs every joint back before its limit: a limb slows into the end of its range where it struck it; with no margin, each joint’s own soft limit again, as its asset has it.',
    { kind: 'setting', path: 'softLimits' },
    {
      params: {
        margin: number({ default: 0.3, minimum: 0, maximum: Math.PI }, 'radians'),
        frequency: number({ default: 4, minimum: 0.1, maximum: 30 }, 'hertz'),
        damping: number({ default: 1, minimum: 0, maximum: 4 }),
      },
      reflexes: STAYS,
      stimulus: FELL,
      events: ['lostBalance', 'fallen'],
      ends: 'fallen',
      within: 3,
    },
  ),
  row(
    'balance',
    'balance',
    'Keeps its weight over its feet — ankles, hips, then a step to where the push carries it — and stands again.',
    { kind: 'reflex', key: 'balance' },
    {
      params: weight('balance'),
      tuning: ['balance', 'body'],
      stimulus: STEP,
      events: ['stumbled'],
      within: 4,
    },
  ),
  row(
    'stagger',
    'balance',
    'Gives where it is struck — the part and what hangs from it —, steps to catch the blow and gathers itself.',
    { kind: 'reflex', key: 'stagger' },
    {
      params: weight('stagger'),
      tuning: ['body', 'stagger'],
      stimulus: { kind: 'hit', role: 'chest', toward: 'back', speed: 0.65 },
      events: ['stumbled'],
      within: 4,
    },
  ),
  row(
    'teeter',
    'balance',
    'Pushed toward a drop at its toes, steps no foot past the edge: held back there, leaning away, arms circling, until it steadies.',
    { kind: 'reflex', key: 'teeter' },
    {
      // Its arms circle the way it would tip over the edge (`windmill.follow`), a person's.
      tuned: 'windmill',
      params: { ...weight('teeter'), ...retuned('windmill', { follow: 1 }) },
      tuning: ['teeter', 'balance', 'body', 'windmill'],
      needs: [{ kind: 'ledge', height: 1.1, ahead: 0.02 }],
      stimulus: { kind: 'tip', toward: 'front', past: 0.04 },
      events: ['teetering'],
      within: 3,
    },
  ),
  row(
    'getUp',
    'fall',
    'At rest after a fall of its own, gets up by the clip of the side it lies on — with none, by its own muscles (riseUnaided) — and stands, active again.',
    { kind: 'reflex', key: 'getUp' },
    {
      params: weight('getUp'),
      tuning: ['getUp', 'rise'],
      stimulus: FELL,
      events: ['lostBalance', 'fallen', 'settled', 'gotUp'],
      within: 12,
    },
  ),
  row(
    'brace',
    'fall',
    'Falling, reaches its hands for where it will strike, elbows giving as they land.',
    { kind: 'reflex', key: 'brace' },
    {
      params: weight('brace'),
      tuning: ['body', 'fall'],
      reflexes: STAYS,
      stimulus: FELL,
      events: ['lostBalance', 'braced'],
      ends: 'fallen',
      within: 3,
    },
  ),
  row(
    'protectHead',
    'reaction',
    'Struck on the head, or falling head first, brings its arms up beside it and drops its chin.',
    { kind: 'reflex', key: 'protectHead' },
    {
      params: weight('protectHead'),
      tuning: ['body'],
      stimulus: { kind: 'hit', role: 'head', toward: 'back', speed: 0.16 },
    },
  ),
  row(
    'overWall',
    'fall',
    'Its balance lost against a rail or a low wall, folds over the top and is carried across, legs after.',
    { kind: 'reflex', key: 'overWall' },
    {
      params: weight('overWall'),
      tuning: ['overWall', 'fall'],
      needs: [{ kind: 'floor' }, { kind: 'wall', height: 0.5, ahead: 0.55 }],
      reflexes: STAYS,
      stimulus: FELL,
      events: ['lostBalance', 'overWall', 'fallen'],
      ends: 'fallen',
      within: 2.5,
    },
  ),
  row(
    'windmill',
    'fall',
    'In a long fall, or held back at an edge, its arms circle in the plane it tips in, the way it turns — at an edge, the way it would tip over it, to its front or to its side —, taking its spin, and in the air its legs pedal with them and its trunk is turned upright, until they reach for the ground.',
    { kind: 'reflex', key: 'windmill' },
    {
      params: weight('windmill'),
      tuning: ['windmill'],
      needs: [{ kind: 'ledge', height: 1.7, ahead: 0.28 }],
      reflexes: STAYS,
      stimulus: { kind: 'shove', toward: 'front', speed: 2.45 },
      events: ['lostBalance', 'fallen'],
      ends: 'fallen',
      within: 4,
    },
  ),
  row(
    'rollDownStairs',
    'fall',
    'Shoved at the top of a flight of stairs, it goes down them step after step, its arms about its head, to the ground below.',
    { kind: 'reflex', key: 'protectHead' },
    {
      params: weight('protectHead'),
      tuning: ['fall'],
      needs: [{ kind: 'stairs', steps: 8, rise: 0.1, run: 0.3, ahead: 0.3 }],
      reflexes: STAYS,
      stimulus: FELL,
      events: ['lostBalance', 'fallen'],
      ends: 'fallen',
      within: 6,
    },
  ),
  row(
    'writhe',
    'fall',
    'Lying after its fall, moves weakly about where it fell for a few seconds, then lets go.',
    { kind: 'reflex', key: 'writhe' },
    {
      params: weight('writhe'),
      tuning: ['writhe', 'fall'],
      reflexes: STAYS,
      stimulus: FELL,
      events: ['lostBalance', 'fallen', 'settled'],
      ends: 'settled',
      within: 8,
    },
  ),
  row(
    'hit',
    'reaction',
    'Pushes the part struck at a point: a punch, a thrown object, a bullet’s plain push.',
    { kind: 'call', method: 'hit' },
    {
      params: {
        role: option('chest', RAGDOLL_ROLES),
        side: option(1, [-1, 1]),
        toward: option('back', RAGDOLL_WAYS),
        speed: push(0.33),
      },
      within: 3,
    },
  ),
  row(
    'punch',
    'reaction',
    'A blow to the head: it goes with it, its neck giving and its trunk after it, and it comes back on its feet.',
    { kind: 'call', method: 'hit' },
    {
      params: {
        role: option('head', RAGDOLL_ROLES),
        side: option(1, [-1, 1]),
        toward: option('left', RAGDOLL_WAYS),
        speed: push(0.2),
      },
      tuning: ['stagger'],
      within: 3,
    },
  ),
  row(
    'shot',
    'shot',
    'A bullet: its push, and the body answers as a shot one — flinch, turn, a hand to the wound, its head to it.',
    { kind: 'call', method: 'shot' },
    { params: bullet('chest'), tuning: ['shot', 'body'], within: 3 },
  ),
  row(
    'shotFromBehind',
    'shot',
    'A bullet in the back: it is thrown forward and arches over it, no hand reaching a wound behind it.',
    { kind: 'call', method: 'shot' },
    { params: bullet('chest', 'front'), tuning: ['shot', 'body'], within: 3 },
  ),
  row(
    'shotSnap',
    'shot',
    'The flinch as the bullet lands: the struck joint twitches away some ten degrees and back, each joint up to the pelvis less.',
    { kind: 'shot', key: 'snap' },
    { params: reaction('snap', 'upperArm'), tuning: ['shot'], within: 1 },
  ),
  row(
    'shotSpin',
    'shot',
    'A bullet off the body’s axis turns it about its height, more the farther off, less with both feet down.',
    { kind: 'shot', key: 'spin' },
    { params: reaction('spin', 'upperArm'), tuning: ['shot'] },
  ),
  row(
    'shotGuts',
    'shot',
    'Struck in the belly from the front, doubles over: spine and neck bent forward, knees giving.',
    { kind: 'shot', key: 'guts' },
    { params: reaction('guts', 'spine'), tuning: ['shot'], within: 3 },
  ),
  row(
    'shotKnees',
    'shot',
    'Shot, drops to its knees — shins folded under it, hips over its knees, trunk sagging — and stays a moment before it falls on.',
    { kind: 'shot', key: 'knees' },
    {
      params: reaction('knees', 'chest'),
      tuning: ['shot'],
      reflexes: STAYS,
      events: ['lostBalance', 'kneeled', 'fallen'],
      ends: 'fallen',
      within: 6,
    },
  ),
  row(
    'shotLook',
    'shot',
    'Its head turns to the wound, then to where the shot came from.',
    { kind: 'shot', key: 'look' },
    { params: reaction('look', 'upperArm'), tuning: ['shot', 'look', 'body'] },
  ),
  row(
    'shotArms',
    'shot',
    'What a shot body’s arms do: a hand pressed on the wound, both out as for a fall, circling, or kept on their aim.',
    { kind: 'shot', key: 'arms' },
    {
      params: {
        arms: option(RAGDOLL_SHOT_ARMS_DEFAULT, RAGDOLL_SHOT_ARM_MODES),
        ...bullet('spine'),
      },
      tuning: ['shot', 'body'],
    },
  ),
  row(
    'lookAt',
    'arms',
    'Turns its head toward a point, as far and as fast as a neck does, and follows it.',
    { kind: 'call', method: 'lookAt' },
    { params: { at: point(1, 0.9, 1) }, tuning: ['look'], within: 1 },
  ),
  row(
    'aim',
    'arms',
    'Points an arm at a point — its hand, or the line of fire of what it holds, the other hand on its support.',
    { kind: 'call', method: 'aim' },
    {
      params: { at: point(0.4, 0.8, 2), side: option(1, [-1, 0, 1]) },
      tuning: ['aim'],
      within: 1.5,
    },
  ),
  tuningRow(
    'aimSettings',
    'config',
    'aim',
    'Sets how an arm aims: how far out its hand is held, alone or with the other hand on what it holds, how fast it sweeps there and how soon it is up to that speed.',
    { from: 'aiming', within: 1.5 },
  ),
  row(
    'weapon',
    'arms',
    'Names what a hand holds and its line of fire — one hand, both hands on one, one in each —, which its aim then points.',
    { kind: 'call', method: 'weapon' },
    {
      params: { at: point(0.2, 0.8, 2), side: option(1, [-1, 1]) },
      tuning: ['aim'],
      needs: [{ kind: 'floor' }, { kind: 'weapon' }],
      within: 1.5,
    },
  ),
  row(
    'grab',
    'arms',
    'Reaches for a point with its hands and grips it once one touches: held there until released or pulled past its grip.',
    { kind: 'call', method: 'grab' },
    {
      params: { at: point(0, 0.75, 0.22), ...GRIP },
      tuning: ['grab'],
      needs: [{ kind: 'floor' }, { kind: 'anchor' }],
      events: ['grabbed'],
      ends: 'gripping',
    },
  ),
  row(
    'holdBar',
    'arms',
    'Takes hold of a bar over its head with both hands, each laid on it where its arm meets it, and grips: a pull-up bar, a bus’s rail, a branch.',
    { kind: 'call', method: 'grab' },
    {
      params: { at: point(0, 1.01, 0.148), ...GRIP },
      tuning: ['grab', 'aim'],
      needs: [{ kind: 'floor' }, { kind: 'bar', up: 1.01, front: 0.148 }],
      events: ['grabbed'],
      ends: 'gripping',
    },
  ),
  row(
    'release',
    'arms',
    'Lets go of what a hand grips or reaches for.',
    { kind: 'call', method: 'release' },
    {
      params: { side: option(0, [-1, 0, 1]) },
      from: 'gripping',
      needs: [{ kind: 'floor' }, { kind: 'anchor' }],
      events: ['released'],
      within: 1,
    },
  ),
  row(
    'attach',
    'attach',
    'Holds an object to a part by a joint of the world: a prop in a hand, a hat on a head, cuffs between two wrists, a body hung from a hook.',
    { kind: 'joint' },
    { needs: [{ kind: 'floor' }, { kind: 'object' }] },
  ),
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
      value: { param: 'hug' },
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
      value: { param: 'hug', initial: 1 },
      tuning: ['curl'],
      reflexes: STAYS,
      ends: 'fallen',
      within: 4,
    },
  ),
  acted('tuck', 'fall', 'curl', 'Tucks into a ball in the air and lands so, rolling.', {
    value: { param: 'hug', initial: 1 },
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
      value: { param: 'rate' },
      params: { ...SHARE, side: option(0, [-1, 0, 1]) },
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
      value: { param: 'rate' },
      params: { ...SHARE, side: option(0, [-1, 0, 1]) },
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
      value: { param: 'force', initial: 0.1 },
      params: { ...way('back'), ...on('chest') },
    },
  ),
  acted(
    'yanked',
    'force',
    'yank',
    'Jerks a part a way for a moment, the limb giving and the body after it.',
    {
      value: { param: 'speed' },
      params: { ...way('front'), ...on('hand') },
      tuning: ['pull'],
    },
  ),
  acted(
    'dragged',
    'force',
    'drag',
    'Draws a part along by a rope it reels in, the body following along the ground.',
    {
      value: { param: 'speed' },
      params: { ...way('front'), ...on('hand') },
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
      value: { param: 'speed' },
      params: { ...SHARE, ...on('chest') },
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
      value: { param: 'speed' },
      params: { ...SHARE, ...on('calf'), at: point(0, 1.6, 0) },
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
      value: { param: 'speed' },
      params: { ...SHARE, ...on('hand'), twin: option(1, [0, 1]), at: point(0, 1.5, 0) },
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
      value: { param: 'speed' },
      params: { ...SHARE, ...on('hand'), twin: option(1, [0, 1]), at: point(0, 0.6, 0.2) },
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
      value: { param: 'speed', initial: 0 },
      params: { ...SHARE, ...on('chest'), at: point(0, 0.73, 0) },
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
      value: { param: 'speed' },
      params: { ...SHARE, at: point(0, 0.2, 0.6) },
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
      value: { param: 'speed' },
      params: way('back'),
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
    'In water over its head that bears it up — the world’s, lifting each part by the water it displaces and slowing what moves through it —, floats up off its feet as one nothing weighs on, no balance and no landing, its hands held out about it, where the same body left alone in it is borne up off its feet all the same, its balance lost and its fall’s reflexes taking it — its hands to its head.',
    {
      tuning: ['weightless'],
      needs: [{ kind: 'floor' }, { kind: 'water', up: 1.2, lift: 1.03 }],
      ends: 'floating',
      within: 3,
    },
  ),
  acted(
    'underwater',
    'force',
    'afloat',
    'Sinks through deep water it is heavier than — the world’s, slowing it all the way down —, its limbs afloat.',
    {
      tuning: ['weightless'],
      from: 'falling',
      needs: [...DROP, { kind: 'water', up: 3, lift: 0.9 }],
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
    'carryTwoHands',
    'arms',
    'carry',
    'Takes up a crate in both hands — come down to it from a crouch, its trunk upright, for a heavy one, stooped for a light one —, lifts it with its legs and back and holds it against its front, its weight in its balance; too heavy, it strains and lets go.',
    {
      object: true,
      value: { param: 'height' },
      tuning: ['carry', 'grab', 'gait'],
      // A 7 kg box on the ground before it, as tall as its knee.
      needs: crate(0.1, 0.3, 0.1),
      events: ['grabbed'],
      ends: 'gripping',
      within: 5,
    },
  ),
  acted(
    'pushPull',
    'arms',
    'pushPull',
    'Puts both hands on a crate on the ground and walks it away — or, at a negative speed, back toward itself —, leaning into what it takes, in shorter steps the heavier and rougher it is; one it cannot move, it strains on without sliding its feet.',
    {
      object: true,
      value: { param: 'speed' },
      tuning: ['pushPull', 'carry', 'grab', 'lean', 'gait'],
      // A 21 kg crate on the ground before it, as tall as its knee.
      needs: crate(0.3, 0.3, 0.2),
      events: ['grabbed'],
      ends: 'gripping',
      within: 6,
    },
  ),
  acted(
    'throwObject',
    'arms',
    'throwObject',
    'Throws what it carries at a point — one-handed and overarm for a light thing, a two-handed heave for a heavy one —: drawn back, its trunk turned and its weight back, driven through by its joints alone, its hips and trunk leading its shoulder, its elbow and its wrist, let go once what it throws goes as fast as the point asks, and followed through.',
    {
      params: { ...SHARE, at: point(0, 0, 3), side: option(1, [-1, 1]) },
      tuning: ['throwing', 'carry', 'grab'],
      from: 'carrying',
      // A 1.4 kg box on a low table before it, taken up first.
      needs: crate(0.02, 0.08, 0.1, 0.3),
      events: ['released'],
      within: 3,
    },
  ),
  acted(
    'catchObject',
    'arms',
    'catchObject',
    'Catches a crate thrown at it: a reaction after it is asked, its hands go to where the crate comes within reach, close on it as it strikes them and give with it toward its chest — too fast or too heavy, it is knocked back or drops it.',
    {
      object: true,
      tuned: 'grip',
      params: { ...SHARE, ...retuned('grip', PERSON_HANDS) },
      tuning: ['catching', 'grip', 'aim', 'body'],
      // A 2 kg box thrown from a table some steps before it, at a brisk lob.
      needs: crate(0.03, 0.1, 1.5, 0.4),
      stimulus: { kind: 'throw', speed: 2.5 },
      events: ['grabbed'],
      ends: 'gripping',
      within: 3,
    },
  ),
  acted(
    'swing',
    'arms',
    'swing',
    'Swings what its hand holds — a bat, a sword — at a point by its joints alone, its hips and trunk leading its shoulder, its elbow and its wrist through the blow and on through; a blow that lands stops it and jars its arm.',
    {
      params: { ...SHARE, at: point(0, 0.55, 0.45), side: option(1, [-1, 1]) },
      tuning: ['swing', 'strike'],
      needs: [{ kind: 'floor' }, { kind: 'weapon' }],
      within: 3,
    },
  ),
  acted(
    'recoil',
    'arms',
    'recoil',
    'Kicks what an aiming hand fires back along its line of fire and up: its arm gives, its line climbs, and both come back.',
    {
      value: { param: 'speed' },
      params: { ...SHARE, side: option(1, [-1, 1]) },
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
      value: { param: 'health' },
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
    value: { param: 'seconds' },
    tuning: ['fatigue'],
    within: 6,
  }),
  acted(
    'knockout',
    'condition',
    'giveWay',
    'Lets every muscle go at once: its legs give and it drops, neither braced nor writhing.',
    {
      value: { param: 'seconds' },
      tuning: ['giveWay'],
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
      value: { param: 'seconds', initial: 0 },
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
      value: { param: 'seconds', initial: 1.5 },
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
      value: { param: 'scale' },
      from: 'lying',
      reflexes: STAYS,
      stimulus: { kind: 'shove', toward: 'front', speed: 2 },
      ends: 'fallen',
      within: 3,
    },
  ),
  tuningRow(
    'landJump',
    'fall',
    'fall',
    'Lands on its feet from a drop its legs take — a step down, a kerb, a low wall jumped off —, its knees giving, and keeps its balance; from higher, its balance is lost in the air and it falls.',
    {
      tuning: ['step'],
      from: 'falling',
      needs: [{ kind: 'floor' }, { kind: 'drop', height: 0.15 }],
    },
  ),
  tuningRow(
    'fracture',
    'reaction',
    'fracture',
    'Forced past its limits harder than its bone stands, a joint breaks: it turns loose beyond them and all that hangs below it hangs limp, its body standing on if it can — a leg or its back broken, it falls —, until it is made whole again.',
    {
      params: retuned('fracture', { strength: 0.25, density: 1000 }),
      // A blow on its outstretched hand from before it: the hand's lever drives the forearm back
      // past the straight elbow, which takes it and breaks; the hand, flung on, meets its wrist's
      // cone and breaks it too, a light hand's bone narrower than its capsule. Across the forearm
      // the arm swings back free at the shoulder, the elbow bending its way, and the light hand
      // lags until its wrist takes it.
      stimulus: { kind: 'hit', role: 'hand', side: 1, toward: 'back', speed: 0.45 },
      ends: 'broken',
      within: 1,
    },
  ),
  tuningRow(
    'stiffness',
    'config',
    'muscle',
    'Sets its muscles’ own spring, their rate and their damping: a loose body that gives, a stiff one that barely does.',
    {
      reflexes: PLAIN,
      stimulus: { kind: 'hit', role: 'lowerArm', side: -1, toward: 'front', speed: 0.33 },
    },
  ),
  row(
    'partStrength',
    'config',
    'Sets the muscle of a role’s parts and of those hanging from them: a limp arm on a body that stands.',
    { kind: 'setting', path: 'partStrength' },
    {
      params: {
        role: option('upperArm', RAGDOLL_ROLES),
        strength: number({ ...RAGDOLL_CONTROLS.partStrength, default: 0.1 }),
      },
    },
  ),
  tuningRow(
    'balanceSettings',
    'config',
    'step',
    'Sets how it steps to catch its balance: how far, how fast, how high its foot, how many steps in a row.',
    { stimulus: STEP, events: ['stumbled'], within: 3 },
  ),
  row(
    'balanceReset',
    'config',
    'Gives back its tuning as its asset holds it, every value the page set forgotten: shoved, it steps as its asset has it step.',
    { kind: 'call', method: 'resetTuning' },
    { stimulus: STEP, events: ['stumbled'], within: 3 },
  ),
  row(
    'jointPose',
    'pose',
    'Turns one part about its own joint over what drives it — an elbow bent, a head turned aside —, no faster than a limb and no further than the joint goes, the body kept on its feet.',
    { kind: 'setting', path: 'pose' },
    {
      params: {
        ...on('lowerArm'),
        plane: number({ ...RAGDOLL_CONTROLS.pose, default: 1 }, 'radians'),
        normal: number(RAGDOLL_CONTROLS.pose, 'radians'),
        twist: number(RAGDOLL_CONTROLS.pose, 'radians'),
      },
      tuning: ['pose'],
    },
  ),
  acted(
    'oneLeg',
    'balance',
    'oneLeg',
    'Stands on one leg, the other held up: its weight over that foot before the other lifts, its arms spread; a light shove is taken by its ankle and hips, a harder one puts the foot down, and let go of it stands on both again.',
    {
      params: { ...SHARE, side: option(-1, [-1, 0, 1]) },
      tuning: ['oneLeg', 'balance', 'body'],
      within: 3,
    },
  ),
  acted(
    'hop',
    'balance',
    'hop',
    'Hops again and again in place, on both feet or on one with the other held up: crouched, pushed off by its legs, its legs gathered in the air, landed on giving knees and steady before the next.',
    {
      params: { ...SHARE, side: option(0, [-1, 0, 1]) },
      tuning: ['hop', 'oneLeg', 'fall', 'roll'],
      within: 3,
    },
  ),
  acted(
    'staggerWalk',
    'balance',
    'staggerWalk',
    'Walks ahead as a drunk does, with no clip: a wide base, its weight swaying across its way, its steps uneven in length and time, its corrections late.',
    {
      tuned: 'gait',
      params: { ...way('front'), ...RAGDOLL_TUNING.gait },
      tuning: ['gait', 'step', 'sway'],
      within: 6,
    },
  ),
  acted(
    'exhaustedWalk',
    'balance',
    'staggerWalk',
    'Walks ahead worn out, with no clip: short slow steps, its feet dragging, weaker, lower and stooped as its fatigue leaves it.',
    {
      tuned: 'gait',
      // Its weakness, its sag and its stoop are its fatigue's, worn out within its first second.
      with: [{ act: 'fatigue', value: 'seconds' }],
      params: {
        ...way('front'),
        seconds: amount('fatigue', 1),
        ...retuned('gait', {
          lead: 0.25,
          swing: 1.8,
          lift: 0.3,
          base: 1,
          sway: 0.03,
          irregular: 0.1,
          slow: 1.5,
        }),
      },
      tuning: ['gait', 'step', 'sway', 'fatigue'],
      within: 6,
    },
  ),
  acted(
    'limpWalk',
    'balance',
    'staggerWalk',
    'Walks ahead sparing a leg, with no clip: that leg weaker and its stance on it short, the other quick to take its weight.',
    {
      tuned: 'gait',
      with: [{ act: 'injuredLeg', takes: ['side'] }],
      params: {
        ...way('front'),
        side: option(1, [-1, 1]),
        ...retuned('gait', {
          lead: 0.45,
          lift: 1,
          base: 1.1,
          sway: 0,
          irregular: 0.05,
          slow: 1,
          bow: 0.05,
        }),
      },
      tuning: ['gait', 'step', 'injured'],
      within: 6,
    },
  ),
  acted(
    'beam',
    'balance',
    'beam',
    'Balances on a narrow beam: its feet brought in line on it heel to toe, its arms spread, its support what stands under its soles; a light shove across is taken on the beam, and past what it holds it goes over the side.',
    {
      tuning: ['beam', 'oneLeg', 'teeter', 'windmill'],
      needs: [{ kind: 'beam', width: 0.36, height: 0.3 }],
      within: 4,
    },
  ),
  row(
    'otherSkeletons',
    'fall',
    'A body that is no person — four legs and a tail, a bird’s wings — falls as its own kind: its knees, hocks and elbows bend the way they do, its tail hangs and whips, its wings fold, and it runs none of a person’s reflexes.',
    { kind: 'call', method: 'fall' },
    {
      needs: [{ kind: 'floor' }, { kind: 'creature' }],
      events: ['fallen', 'settled'],
      ends: 'settled',
      within: 6,
    },
  ),
  tuningRow(
    'iceSlip',
    'balance',
    'slip',
    'On ice its planted feet slide where the ground cannot hold them: shoved, it fights for its balance, lower, its arms out, in small quick steps its grip can stand on, and falls once they cannot catch it.',
    {
      params: retuned('slip', { felt: 1 }),
      tuning: ['step', 'balance', 'body'],
      needs: [{ kind: 'ice', friction: 0.03 }],
      // A shove of a set speed: tipped as `STEP`, a body on its calves' ends falls here.
      stimulus: SHOVE,
      events: ['stumbled'],
      within: 4,
    },
  ),
  tuningRow(
    'tripLow',
    'balance',
    'trip',
    'A step caught on a low lip it did not look for is stopped, the foot set down behind it as the body pitches over, and its other leg answers with a quick high step over the lip — a lip too high for it, and it falls forward onto its hands.',
    {
      params: retuned('trip', { felt: 1 }),
      tuning: ['step', 'balance', 'body'],
      needs: [{ kind: 'step', rise: 0.055, run: 0.03, ahead: 0.03 }],
      // Tipped as `STEP`, a body standing on its calves' ends falls here.
      stimulus: STEP,
      events: ['stumbled'],
      within: 4,
    },
  ),
  row(
    'movingFloor',
    'balance',
    'Keeps its feet on a floor that sets off under it — a bus, a deck, a platform —: its soles ride it, it leans into the floor’s gathering speed and steps when that carries its weight past them, and the floor’s steady speed asks nothing of it.',
    { kind: 'reflex', key: 'balance' },
    {
      params: weight('balance'),
      tuning: ['balance', 'lean', 'body', 'step'],
      needs: [{ kind: 'mover', toward: 'front', accel: 1.2, speed: 2 }],
      within: 4,
    },
  ),
  row(
    'slopeAndStep',
    'balance',
    'Stands on a slope, its trunk upright and its feet laid on the ground at their ankles, and shoved up it steps onto the slope and stands again — on a slope steeper than its soles’ grip, it slides.',
    { kind: 'reflex', key: 'balance' },
    {
      tuned: 'slip',
      params: { ...weight('balance'), ...retuned('slip', { felt: 1, slope: 1 }) },
      tuning: ['slip', 'balance', 'step'],
      needs: [{ kind: 'slope', angle: 0.26 }],
      // Short of what the row says: a shove of a set speed steps no body on long feet up the
      // slope, and tipped as `STEP`, a body on its calves' ends falls.
      stimulus: SHOVE,
      events: ['stumbled'],
      within: 4,
    },
  ),
  row(
    'stepUp',
    'balance',
    'Shoved toward a kerb in its way, lifts its foot over the riser onto the top, a step up its sole stands on, and stands with a foot on each level.',
    { kind: 'reflex', key: 'balance' },
    {
      tuned: 'step',
      params: { ...weight('balance'), ...retuned('step', { onto: 1 }) },
      tuning: ['step', 'teeter', 'balance'],
      needs: [{ kind: 'step', rise: 0.06, run: 1, ahead: 0.05 }],
      // A step past the kerb's edge, 0.1 legs ahead of its place: a shove a step still catches.
      stimulus: { kind: 'shove', toward: 'front', speed: 1 },
      events: ['stumbled'],
      within: 3,
    },
  ),
  acted(
    'dangle',
    'arms',
    'dangle',
    'Hangs by its hands from what holds them — a bar, a hook, a carrier that moves —, swings as a pendulum under a shove or what carries it, and stills its swing as a person does: its legs drawn up as it swings down, let down as it swings up.',
    {
      value: { param: 'kick' },
      tuning: ['dangle', 'pedal', 'grab'],
      from: 'hanging',
      needs: HUNG,
      // A firm push of a body hanging: its swing some 0.3 rad.
      stimulus: { kind: 'shove', toward: 'front', speed: 1 },
      ends: 'hanging',
      within: 6,
    },
  ),
  acted(
    'ledgeHang',
    'arms',
    'mantle',
    'Hanging from a ledge by its hands, pulls itself up by its arms, presses over its hands, sets a foot on the top, then the other, and stands up there; too weak for its weight, it rises short, gives up and hangs.',
    {
      tuned: 'grab',
      // A person's arms, who does a few pull-ups: its elbows lift 1.3 of its weight.
      params: { ...SHARE, side: option(1, [-1, 1]), ...retuned('grab', { hang: 12 }) },
      tuning: ['mantle', 'grab'],
      from: 'hanging',
      needs: [{ kind: 'floor' }, { kind: 'platform', height: 1.12, ahead: 0.2 }],
      events: ['released'],
      within: 8,
    },
  ),
  tuningRow(
    'gripFatigue',
    'condition',
    'grip',
    'Its grips tire under what they bear and let go, as a weak or tired person’s do: hanging, each hand drains as its share of its weight passes a light hold, the first spent opens, the other then bears it all and gives at once, and it falls.',
    {
      // A person's hands, tiring seven times as fast as a person's: spent in some 8 s by both
      // hands.
      params: retuned('grip', { ...PERSON_HANDS, tire: 0.2 }),
      tuning: ['grab'],
      from: 'hanging',
      needs: HUNG,
      events: ['released', 'fallen'],
      ends: 'fallen',
      within: 14,
    },
  ),
  acted(
    'ladder',
    'arms',
    'ladder',
    'Climbs a ladder one limb at a time, three on the rungs and its trunk close to them, each hand and each foot to the rung over the other at its pace: up, it stops at the top; down, it steps off onto the ground.',
    {
      value: { param: 'speed' },
      params: { ...SHARE, at: point(0, 0, 0.2) },
      tuning: ['ladder', 'grab', 'aim'],
      needs: [
        { kind: 'floor' },
        { kind: 'ladder', rungs: 9, spacing: 0.16, width: 0.25, front: 0.2 },
      ],
      ends: 'gripping',
      within: 10,
    },
  ),
  tuningRow(
    'landRoll',
    'fall',
    'roll',
    'Dropped from higher than its legs take standing, lands feet first, its knees and hips giving, then tucks and rolls over a shoulder along its way — never over its head — and comes up on its feet; past what a person comes up from, it stays down.',
    {
      params: TRAINED,
      tuning: ['fall', 'curl', 'step', 'balance'],
      from: 'falling',
      needs: [{ kind: 'floor' }, { kind: 'drop', height: 1, run: 1 }],
      events: ['lostBalance'],
      within: 4,
    },
  ),
  tuningRow(
    'catRight',
    'fall',
    'roll',
    'Let go on its side from a height a trained landing takes, turns itself feet down in the air by its own limbs alone — first twisting about its length as a falling cat does, its upper body turned against its hips, its hands in and its legs apart, then back, its arms out and its legs together; then its arms circling and its hips folding in the plane it must turn in —, its whole turning unchanged; lands on its feet, rolls out of it and stands.',
    {
      tuned: 'windmill',
      params: { ...TRAINED, ...AIR },
      tuning: ['windmill'],
      from: 'falling',
      needs: [{ kind: 'floor' }, { kind: 'drop', height: 1.5, tilt: 1.57, toward: 'right' }],
      events: ['fallen'],
      within: 5,
    },
  ),
  tuningRow(
    'fallReaction',
    'fall',
    'fall',
    'How strongly it reacts as it falls, every reflex of its fall at once — its arms bracing, its head guarded, its arms circling in the air, its writhing once down —, from a dead fall, slack, to each as strong as its own.',
    {
      tuning: ['writhe', 'windmill', 'body'],
      reflexes: STAYS,
      stimulus: FELL,
      events: ['lostBalance', 'fallen'],
      ends: 'fallen',
      within: 4,
    },
  ),
  tuningRow(
    'smartFall',
    'fall',
    'roll',
    'A long fall taken as a trained person takes it: reading how far the ground is and how fast it comes, it rights itself in the air, lands on its feet from low, lands and rolls from higher, and past what a roll takes meets the ground with its arms and legs, its chin tucked, and rolls with the impact.',
    {
      tuned: 'windmill',
      params: { ...TRAINED, ...AIR },
      tuning: ['windmill', 'curl', 'fall'],
      from: 'falling',
      needs: [{ kind: 'floor' }, { kind: 'drop', height: 1.5, tilt: 0.6, run: 1 }],
      events: ['fallen'],
      within: 5,
    },
  ),
  row(
    'highFall',
    'fall',
    'Falling from several times its height, alive in the air — its arms circling and its legs pedalling against the turn it fell with, its trunk kept nearer upright than a body left to tumble —, then braced before the impact and writhing after.',
    { kind: 'reflex', key: 'windmill' },
    {
      tuned: 'windmill',
      params: { ...weight('windmill'), ...AIR },
      tuning: ['windmill', 'pedal', 'fall', 'writhe'],
      from: 'falling',
      needs: [{ kind: 'floor' }, { kind: 'drop', height: 4, spin: 1.2 }],
      reflexes: STAYS,
      events: ['fallen'],
      ends: 'fallen',
      within: 5,
    },
  ),
  acted(
    'wallSlide',
    'fall',
    'wallSlide',
    'Shoved back against a wall, takes it with its back and lets its legs give: it slides down the wall — its back on it, its head kept off it — and sits there, its knees up, or its legs out where its feet slip.',
    {
      tuning: ['wallSlide', 'fall'],
      needs: [{ kind: 'floor' }, { kind: 'wall', height: 1.2, ahead: -0.35 }],
      reflexes: STAYS,
      stimulus: { kind: 'shove', toward: 'back', speed: 1.2 },
      events: ['lostBalance', 'fallen'],
      ends: 'fallen',
      within: 4,
    },
  ),
  acted(
    'wallPush',
    'balance',
    'wallPush',
    'Staggering toward a wall, puts its hands on it a reaction later, its elbows giving, stops itself on them and pushes back onto its feet; met faster than its arms take, it takes the wall on its forearms, its head turned away.',
    {
      tuning: ['wallPush', 'wallSlide', 'body', 'step'],
      needs: [{ kind: 'floor' }, { kind: 'wall', height: 1.2, ahead: 0.75 }],
      stimulus: { kind: 'shove', toward: 'front', speed: 1.2 },
      within: 3,
    },
  ),
  acted(
    'riseUnaided',
    'fall',
    'rise',
    'Knocked down, gets up with no clip by its own muscles against the ground — over onto its front, up on its arms, its knees under it, then, a body on feet, up off all fours by its balance, its trunk coming up with its hips, in 2 to 4 s, as getUp does with no clip —; with no feet it stays on all fours till it lies back; too weak for it, it lies back.',
    {
      params: { ...SHARE, side: option(1, [-1, 1]) },
      tuning: ['rise', 'roll', 'body'],
      reflexes: STAYS,
      stimulus: FELL,
      events: ['lostBalance', 'fallen'],
      within: 10,
    },
  ),
  acted(
    'crawl',
    'condition',
    'crawl',
    'Wounded on the ground, crawls slowly on its front along its way, turned onto it first: an arm reaching and pulling as the other side’s knee pushes, its trunk low; a hurt limb drags.',
    {
      params: way('front'),
      tuning: ['crawl', 'injured'],
      from: 'lying',
      reflexes: STAYS,
      ends: 'fallen',
      within: 6,
    },
  ),
  acted(
    'carried',
    'force',
    'carried',
    'Carried lying on what moves — a stretcher, a cart —, awake: it holds its head, gathers its knees and keeps its hands on its chest, never fighting for a balance off its feet nor fallen while borne; limp, its head and limbs swing; set down, it lies, or, awake and set on its feet, stands.',
    {
      value: { param: 'awake' },
      tuning: ['carried'],
      from: 'lying',
      // The platform that sets off under it: a cart, a stretcher borne away.
      needs: [{ kind: 'floor' }, { kind: 'mover', toward: 'front', accel: 1.2, speed: 2 }],
      reflexes: STAYS,
      ends: 'carried',
      within: 4,
    },
  ),
  acted(
    'holdHands',
    'arms',
    'holdHands',
    'Takes the hand of another standing at its side and keeps hold, both on their feet: both feel the pull through the joined hands, each arm giving as an arm does, its balance leaning against what pulls it.',
    {
      object: true,
      params: { ...SHARE, side: option(1, [-1, 1]) },
      tuning: ['holdHands', 'grab', 'grip', 'body'],
      // Another at its right, a little behind, its arms clear of the body's: its left hand within
      // the body's reach.
      needs: [
        { kind: 'floor' },
        {
          kind: 'character',
          count: 1,
          ahead: -0.28,
          aside: 1.33,
          around: 0,
          faces: 'ahead',
          from: 'standing',
          about: 'hand',
          side: -1,
        },
      ],
      events: ['grabbed'],
      ends: 'gripping',
      within: 3,
    },
  ),
  acted(
    'carryBody',
    'arms',
    'carryBody',
    'Takes another lying before it by the wrists and drags it, walking backwards and leaning away from its weight on the ground; by its pelvis, up in its arms when its strength allows, carried ahead — a body too heavy is dragged under the arms, or strained on.',
    {
      object: true,
      value: { param: 'speed' },
      // A person who squats full and stoops deep to take a body from the ground.
      tuned: 'carry',
      params: { ...SHARE, ...retuned('carry', { squat: 0.55, stoop: 1.3 }) },
      tuning: ['carryBody', 'carry', 'pushPull', 'grab', 'grip', 'gait'],
      // Another let fall before it, far enough that, however it falls, it lies clear of the body,
      // at rest on the ground: the body takes it by the wrists.
      needs: [
        { kind: 'floor' },
        {
          kind: 'character',
          count: 1,
          ahead: 1.8,
          aside: 0,
          around: 0,
          faces: 'ahead',
          from: 'lying',
          about: 'hand',
          side: 1,
        },
      ],
      events: ['grabbed'],
      ends: 'gripping',
      within: 8,
    },
  ),
  acted(
    'grabAndThrow',
    'arms',
    'grabAndThrow',
    'Seizes another standing before it by the collar and the belt, pulls it off its feet as its hips turn back, then turns through with a step and lets go as the other’s momentum goes its way: thrown a metre or two, the other falls as a thrown body does; a heavier or braced one is only shoved.',
    {
      object: true,
      params: { ...SHARE, side: option(1, [-1, 1]) },
      tuning: ['grabThrow', 'throwing', 'grab', 'grip', 'body'],
      // Another facing it within its reach.
      needs: [
        { kind: 'floor' },
        {
          kind: 'character',
          count: 1,
          ahead: 0.5,
          aside: 0,
          around: 0,
          faces: 'body',
          from: 'standing',
          about: 'chest',
        },
      ],
      events: ['grabbed', 'released'],
      within: 4,
    },
  ),
  acted(
    'crowd',
    'force',
    'crowd',
    'Pressed in a crowd from all sides: its forearms before its chest to keep room to breathe, a shoulder turned into the press, small quick steps with the flow, upright while the pushes balance — carried along, or down guarding its head, when they do not.',
    {
      params: { ...SHARE, side: option(0, [-1, 0, 1]) },
      tuning: ['crowd', 'step', 'balance', 'lean'],
      // Four others round it, a step off, facing it, each pressing toward it.
      needs: [
        { kind: 'floor' },
        {
          kind: 'character',
          count: 4,
          ahead: 1.2,
          aside: 0,
          around: 1.5708,
          faces: 'body',
          from: 'standing',
          asked: 'crowd',
        },
      ],
      within: 5,
    },
  ),
  row(
    'collisions',
    'config',
    'Chooses while it lives what its parts collide with, by the engine’s collision channels and their answers: set to ignore what a thrown crate is, the crate passes through it; set to stop it again, the crate strikes it.',
    { kind: 'setting', path: 'collision' },
    {
      params: {
        channel: option('prop', ENGINE_CHANNELS),
        response: option('ignore', RESPONSE_NAMES),
      },
      // A 2 kg box thrown from a table some steps before it, as `catchObject`'s.
      needs: crate(0.03, 0.1, 1.5, 0.4),
      stimulus: { kind: 'throw', speed: 2.5 },
      within: 3,
    },
  ),
  tuningRow(
    'bullets',
    'shot',
    'bullet',
    'Each bullet’s own reaction past its small push: the struck part and what hangs from it give and gather again over seconds, a bone jerks its muscles harder than flesh, it flinches from where the bullet came — guard up, trunk bent away, knees dipped —, and a burst adds up, each hit landing on a body already yielding, until its legs give.',
    {
      params: retuned('bullet', { give: 0.7, bone: 1.5, adds: 1, wear: 0.15, flinch: 1 }),
      tuning: ['shot', 'stagger', 'flinch'],
      // A pistol's bullet in the right forearm: some 4 N·s on an adult.
      stimulus: { kind: 'shot', role: 'lowerArm', side: 1, toward: 'back', speed: 0.06 },
      within: 3,
    },
  ),
  tuningRow(
    'bump',
    'reaction',
    'bump',
    'A body striking it is a hit by the share of the blow that body brings — a crate thrown at it, a car —, the part it meets giving and its feet catching it, each blow it answers told with that part and what struck it; a wall, a table or a crate it walks into never is: a page chooses which kinds of body count (struckBy) and how strongly it feels them.',
    {
      params: retuned('bump', { share: 1 }),
      tuning: ['stagger'],
      // A crate of a seventh of its weight thrown at its chest from a table some steps before it.
      needs: crate(0.15, 0.15, 1.5, 0.4),
      stimulus: { kind: 'throw', speed: 3 },
      events: ['struck'],
      within: 3,
    },
  ),
  row(
    'legSweep',
    'reaction',
    'A blow low across a leg it stands on, on its shin, takes its sole off its plant past what its friction holds — a person whose sole a kick sweeps —: its support gone from under it, it falls to that side, its hands going out — the same blow on its trunk only staggers it, and on ground that holds the sole it only stumbles.',
    { kind: 'call', method: 'hit' },
    {
      tuned: 'slip',
      params: {
        role: option('calf', RAGDOLL_ROLES),
        side: option(1, [-1, 1]),
        toward: option('left', RAGDOLL_WAYS),
        speed: push(0.65),
        ...retuned('slip', { sweep: 1 }),
      },
      tuning: ['slip', 'stagger', 'body'],
      reflexes: STAYS,
      events: ['lostBalance', 'fallen'],
      ends: 'fallen',
      within: 3,
    },
  ),
  acted(
    'swim',
    'force',
    'swim',
    'Swims in the world’s water deeper than it stands, afloat in it, a head-up breaststroke along its way — its arms pulling back and its legs kicking, the water’s drag on its own limbs carrying it, its head up to breathe —, some body lengths where the same body afloat and asked nothing floats in place; one that never learnt, or too weak or worn out, pushes nothing on: it struggles where the water leaves it, and in water it is heavier than it sinks, where a trained swimmer’s strokes hold it up.',
    {
      tuned: 'swim',
      params: { ...way('front'), ...retuned('swim', { skill: 1 }) },
      tuning: ['swim', 'weightless'],
      // The water it swims in, over its head, as `buoyancy`'s.
      needs: [{ kind: 'floor' }, { kind: 'water', up: 1.2, lift: 1.03 }],
      ends: 'floating',
      within: 15,
    },
  ),
  acted(
    'mud',
    'balance',
    'afloat',
    'Walks into mud as deep as its shins, with no clip — the world’s water a medium that yields: its feet sink into it and are held there —, each step slow and lifted high out of it, leaning into what holds its legs, its arms out for its balance: its feet rise higher than the same walk’s through the same mud unwading, and held past what its legs pull, it stays there.',
    {
      tuned: 'water',
      // The walk, a stagger walk at its own gait's numbers, along the row's way.
      with: [{ act: 'staggerWalk', takes: ['toward'] }],
      params: { ...way('front'), ...retuned('water', { wade: 0.15 }) },
      tuning: ['water', 'gait', 'step', 'slip'],
      // Soft mud: as dense as it is, its yield and suction what a boot pulled out of it feels.
      needs: [
        { kind: 'floor' },
        { kind: 'mud', height: 0.18, ahead: 0.3, density: 1700, yield: 4000, suction: 8000 },
      ],
      within: 6,
    },
  ),
  acted(
    'trampoline',
    'fall',
    'bounce',
    'Dropped onto a trampoline, bounces on it as trained as its landing — upright, its arms out, its feet under it, its legs driving the bed down at the bottom to rise as high as asked —, where an untrained body flops over at its first bounce; a landing missed, it falls as any fall does.',
    {
      value: { param: 'height' },
      tuned: 'roll',
      params: { ...SHARE, ...TRAINED },
      tuning: ['bounce', 'roll', 'fall'],
      from: 'falling',
      // Let go a third of its height over a bed a third of its height over the ground.
      needs: [
        { kind: 'floor' },
        { kind: 'drop', height: 0.6 },
        { kind: 'trampoline', height: 0.3, give: 0.08, bounce: 0.9 },
      ],
      ends: 'acting',
      within: 6,
    },
  ),
  acted(
    'seatBelt',
    'attach',
    'belt',
    'Strapped into the seat it rides in by a lap and a shoulder belt: its car stopped dead by a wall, its straps take up their slack and stretch, holding its pelvis and chest in the seat while its head and arms whip forward as far as its neck and joints let them — relaxed or braced as it rides —, where the same body unstrapped is thrown on over the dashboard; past their strength they pay out.',
    {
      object: true,
      tuned: 'belt',
      params: { ...SHARE, ...RAGDOLL_TUNING.belt },
      tuning: ['belt', 'ride'],
      from: 'riding',
      needs: CRASH,
      ends: 'seated',
      within: 8,
    },
  ),
  acted(
    'ejected',
    'fall',
    'ride',
    'Riding unstrapped in a car stopped dead by a wall, goes on as it moved — no push of its own —: its knees strike the dashboard, its trunk pitches over it and it is thrown out of its seat over the front, flies and comes down beyond, its fall’s own reflexes taking it as it leaves its seat — its hands out, its head guarded, a roll if trained.',
    {
      object: true,
      value: { param: 'braced' },
      tuned: 'ride',
      params: { ...SHARE, ...RAGDOLL_TUNING.ride },
      tuning: ['ride', 'fall', 'roll'],
      from: 'riding',
      needs: CRASH,
      reflexes: STAYS,
      events: ['fallen'],
      ends: 'fallen',
      within: 9,
    },
  ),
  tuningRow(
    'breakable',
    'reaction',
    'tear',
    'Struck past what a person’s flesh stands — some 2 MPa over its wrist, several kilonewtons —, a limb is torn off for good: a crash’s blow on its hand, as a car’s bumper meets it, tears it from its wrist — a body of its own that flies off and falls, told by its part —, and the body flung by the blow goes on without it, a hand less, where the same blow on flesh that never tears leaves it whole.',
    {
      params: retuned('tear', { strength: 2 }),
      tuning: ['fracture'],
      // A crash's blow across its open hand from before it — the whole body's mass at 12 legs a
      // second, on its hand alone —: its wrist drags the body after it, past what it stands.
      stimulus: { kind: 'hit', role: 'hand', side: 1, toward: 'back', speed: 12 },
      events: ['torn'],
      ends: 'torn',
      within: 1,
    },
  ),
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
