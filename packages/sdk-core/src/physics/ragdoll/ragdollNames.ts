/**
 * The closed lists of names a ragdoll's catalogue and acts name: the families, states, starts,
 * ways, calls and settings of its rows (`RAGDOLL_BEHAVIOURS`), the kinds of their triggers, needs
 * and stimuli, and the acts' names (`RAGDOLL_ACTS`). A few hundred bytes the package exports from
 * its main entry, apart from the tables that name them, which the LLM kit (`trillion3d/llm`) and
 * the ragdoll's catalogue (`ragdoll.catalogue()`) hand: importing a list loads no table.
 */
import { RAGDOLL_ACT } from './ragdollLayout.ts'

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

/** Every kind of thing done to the body for a row to show. */
export const RAGDOLL_STIMULI = ['none', 'shove', 'tip', 'hit', 'shot', 'throw'] as const

/** The names of the acts, in the module's order (`RAGDOLL_ACT`). */
export const RAGDOLL_ACT_NAMES = Object.keys(RAGDOLL_ACT) as readonly (keyof typeof RAGDOLL_ACT)[]
