/**
 * What a ragdoll may be and be asked: the roles and sides of its parts, the bounds of each field of
 * an asset (`ragdollAsset.ts`), which `checkRagdollAsset` refuses past, and the controls a ragdoll
 * starts with — one table the runtime reads and `RAGDOLL_SCHEMA` (`../../llm/ragdollSchema.ts`)
 * publishes.
 */
import type { RagdollAsset, RagdollPart, RagdollRole } from './ragdollAsset.ts'
import { RAGDOLL_ROLE } from './ragdollLayout.ts'
import { hypot4 } from '../../../../math/src/float/hypot.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'

/** Every role a part may have, `'other'` last, in the order the module numbers them. */
export const RAGDOLL_ROLES = Object.keys(RAGDOLL_ROLE) as readonly RagdollRole[]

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
  /** A hit makes the part struck and those hanging from it yield, the balance stepping to catch
   *  the push. */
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

/** Seconds a ragdoll at rest waits before it gets up, by `1 - getUp` of it: none at 1. */
export const GET_UP_WAIT = 2

/** The bounds of a part's and a joint's numbers, as `checkRagdollAsset` holds them. */
export const RAGDOLL_PART_BOUNDS = {
  radius: { exclusiveMinimum: 0 },
  halfHeight: { minimum: 0 },
  mass: { exclusiveMinimum: 0 },
  normalHalfCone: { minimum: 0, maximum: Math.PI },
  planeHalfCone: { minimum: 0, maximum: Math.PI },
  twistMin: { minimum: -Math.PI, maximum: Math.PI },
  twistMax: { minimum: -Math.PI, maximum: Math.PI },
} as const

/** How far from 1 a unit vector or quaternion may be, and from 0 the dot of two normal axes. */
const UNIT = 1e-3

const finite = (values: readonly number[]) => values.every(Number.isFinite)
/** The length of a vector or a quaternion. */
const length = (v: readonly number[]) =>
  v.length === 4 ? hypot4(v[0], v[1], v[2], v[3]) : length3(v[0], v[1], v[2])

/** Why `part`, the `index`-th of an asset for a skeleton that has the bones `hasBone` says, stands
 *  nowhere: its
 *  bone, its parent, its role, its side; `null` when it stands. */
function placeFault(part: RagdollPart, index: number, hasBone: (rank: number) => boolean) {
  if (!Number.isInteger(part.bone) || !hasBone(part.bone))
    return `bone ${part.bone} is none of its skeleton's`
  if (index === 0 && part.parent !== -1) return 'the first part is the root: its parent is -1'
  if (index > 0 && !(Number.isInteger(part.parent) && part.parent >= 0 && part.parent < index))
    return 'its parent is the rank of a part before it'
  if (!RAGDOLL_ROLES.includes(part.role))
    return `role ${String(part.role)} is none of ${RAGDOLL_ROLES.join(', ')}`
  return part.side === -1 || part.side === 0 || part.side === 1 ? null : 'its side is -1, 0 or 1'
}

/** The first of `part`'s bounded numbers out of its bounds (`RAGDOLL_PART_BOUNDS`), or `null`. */
function boundFault({ radius, halfHeight, mass, joint }: RagdollPart) {
  const { normalHalfCone, planeHalfCone, twistMin, twistMax } = joint
  const values = { radius, halfHeight, mass, normalHalfCone, planeHalfCone, twistMin, twistMax }
  for (const [name, value] of Object.entries(values)) {
    const bound: { minimum?: number; maximum?: number; exclusiveMinimum?: number } =
      RAGDOLL_PART_BOUNDS[name as keyof typeof values]
    const low =
      value > (bound.exclusiveMinimum ?? -Infinity) && value >= (bound.minimum ?? -Infinity)
    if (!Number.isFinite(value) || !low || value > (bound.maximum ?? Infinity))
      return `${name} ${value} is out of its bounds`
  }
  return twistMin > twistMax ? 'twistMin is above twistMax' : null
}

/** Why `part`'s frames are none: a non-finite number, a rotation or an axis not of unit length,
 *  a plane axis not normal to the twist axis; `null` when they are frames. */
function frameFault({ center, rotation, joint }: RagdollPart) {
  const { position, twistAxis: t, planeAxis: p } = joint
  if (!finite([...center, ...rotation, ...position, ...t, ...p])) return 'a non-finite number'
  if (Math.abs(length(rotation) - 1) > UNIT) return 'its rotation is a unit quaternion'
  if (Math.abs(length(t) - 1) > UNIT || Math.abs(length(p) - 1) > UNIT)
    return 'its joint axes are unit vectors'
  return Math.abs(t[0] * p[0] + t[1] * p[1] + t[2] * p[2]) > UNIT
    ? 'its joint planeAxis is normal to twistAxis'
    : null
}

/** Throws `RangeError` on an asset no ragdoll can be made of, for a skeleton that has the bones
 *  `hasBone` says, by rank:
 *  no part, a part out of order, a bone the skeleton lacks or two parts on one bone, a field out of
 *  its bounds (`RAGDOLL_PART_BOUNDS`). */
export function checkRagdollAsset(asset: RagdollAsset, hasBone: (rank: number) => boolean) {
  if (!asset.parts.length) throw new RangeError('A ragdoll: one part or more.')
  const seen = new Set<number>()
  asset.parts.forEach((part, index) => {
    const fault =
      placeFault(part, index, hasBone) ??
      boundFault(part) ??
      frameFault(part) ??
      (seen.has(part.bone) ? 'another part moves its bone' : null)
    if (fault) throw new RangeError(`A ragdoll's part ${index}: ${fault}.`)
    seen.add(part.bone)
  })
}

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
