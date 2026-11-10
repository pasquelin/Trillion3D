/**
 * What a ragdoll may be and be asked: the roles and sides of its parts, the bounds of each field of
 * an asset (`ragdollAsset.ts`), which `checkRagdollAsset` (`ragdollCheck.ts`) holds, and the
 * controls a ragdoll starts with — one table the runtime reads and `RAGDOLL_SCHEMA`
 * (`../../llm/ragdollSchema.ts`) publishes.
 */
import type { RagdollRole } from './ragdollAsset.ts'
import { RAGDOLL_ROLE } from './ragdollLayout.ts'

/** Every role a part may have, `'other'` last, in the order the module numbers them. */
export const RAGDOLL_ROLES = Object.keys(RAGDOLL_ROLE) as readonly RagdollRole[]
/** Whether `role` is one of `RAGDOLL_ROLES`: what a part's role, a string as a file holds it, must be. */
export const isRagdollRole = (role: string): role is RagdollRole =>
  (RAGDOLL_ROLES as readonly string[]).includes(role)

/** How a ragdoll moves (`Ragdoll.mode`): its parts follow the animation, kinematic, pushing what
 *  they meet; they are driven toward it, simulated, and react to hits; or they are a plain ragdoll.
 */
export type RagdollMode = 'animated' | 'active' | 'limp'
export const RAGDOLL_MODES: readonly RagdollMode[] = ['animated', 'active', 'limp']

/** A number's default and bounds. */
type Bounded = { readonly default: number; readonly minimum: number; readonly maximum: number }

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
  /** Falling, reaches the hands for the predicted impact, elbows soft. */
  brace: { default: 1, minimum: 0, maximum: 1 },
  /** Guards the head with the arms and drops the chin when it would strike first or is hit. */
  protectHead: { default: 1, minimum: 0, maximum: 1 },
  /** Lying, moves weakly about where it fell for up to three seconds, then relaxes. */
  writhe: { default: 0.5, minimum: 0, maximum: 1 },
  /** At rest after a fall of its own, gets up: sooner the stronger. */
  getUp: { default: 1, minimum: 0, maximum: 1 },
  /** A hit — `hit`, or a moving body striking a part — makes the part struck and those hanging
   *  from it yield, the balance stepping to catch the push. */
  stagger: { default: 1, minimum: 0, maximum: 1 },
} as const satisfies Record<string, Bounded>

/** A reflex's name (`RAGDOLL_REFLEXES`). */
export type RagdollReflexName = keyof typeof RAGDOLL_REFLEXES

/** What a ragdoll tells (`Ragdoll.on`): a step to catch its balance, its balance lost, a hand
 *  braced on the ground, its root fallen below half its standing height, every part at rest, and
 *  up again after a get-up. */
export const RAGDOLL_EVENTS = [
  'stumbled',
  'lostBalance',
  'braced',
  'fallen',
  'settled',
  'gotUp',
] as const

/** The colours a ragdoll's guides are drawn in by default (`helper.ragdoll`,
 *  `RagdollHelperColours`): the capsules orange, the joints' cones sky blue, the one selected in
 *  Unreal's editor selection blue, the one hovered in the yellow of a hovered handle. */
export const RAGDOLL_GUIDE_COLOURS = {
  capsule: '#ff8800',
  joint: '#00ccff',
  selected: '#18a0fb',
  hovered: '#ffff00',
} as const

/** Seconds a ragdoll at rest waits before it gets up, by `1 - getUp` of it: none at 1. */
export const GET_UP_WAIT = 2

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

/** `value` held to `bound`, a non-finite one or one past it refused by `name`. */
function within(name: string, { minimum, maximum }: Bounded, value: number) {
  if (!Number.isFinite(value) || value < minimum || value > maximum)
    throw new RangeError(
      `A ragdoll's ${name} is a number from ${minimum} to ${maximum}, not ${value}.`,
    )
  return value
}

/** `value` held to the bounds of control `name`, a non-finite one refused by name. */
export const boundedControl = (name: keyof typeof RAGDOLL_CONTROLS, value: number) =>
  within(name, RAGDOLL_CONTROLS[name], value)

/** `value` held to the bounds of reflex `name`, a non-finite one refused by name. */
export const boundedReflex = (name: RagdollReflexName, value: number) =>
  within(`${name} reflex`, RAGDOLL_REFLEXES[name], value)
