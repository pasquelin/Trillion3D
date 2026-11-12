/**
 * THE CHECK OF A RAGDOLL'S ASSET, as the Physics Asset editor validates one: every problem of every
 * part — its bone, its place in the tree, its role and side, each bounded number past its bound
 * (`RAGDOLL_PART_BOUNDS`, which `RAGDOLL_SCHEMA` publishes), its frames — named by the part's rank
 * and the field at fault, the check going on past each one, so a form shows them all at once. The
 * runtime refuses an asset by the first (`assertRagdollAsset`): one rule for the editor, the
 * tables' reader and the ragdoll's making. Pure, O(parts): nothing here runs per frame.
 */
import { hypot4 } from '../../../../math/src/float/hypot.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import type { RagdollAsset, RagdollJoint, RagdollPart } from './ragdollAsset.ts'
import {
  isRagdollRole,
  RAGDOLL_CENTRE_BOUNDS,
  RAGDOLL_PART_BOUNDS,
  RAGDOLL_ROLES,
  RAGDOLL_SOFT_BOUNDS,
} from './ragdollSpec.ts'
import { tuningEntries } from './ragdollTuning.ts'

/** A problem `checkRagdollAsset` finds in an asset. */
export interface RagdollProblem {
  /** The rank of the part at fault in `asset.parts`; -1 for the asset itself. */
  readonly part: number
  /** The field at fault — a joint's as `joint.<name>`; `parts` for the asset itself. */
  readonly field: string
  /** The engine's words: what the field holds, and what it should. */
  readonly message: string
}

/** How far from 1 a unit vector or quaternion may be, and from 0 the dot of two normal axes. */
const UNIT = 1e-3

/** A bound of `RAGDOLL_PART_BOUNDS`, read whole. */
type Bound = { minimum?: number; maximum?: number; exclusiveMinimum?: number }
/** The bounds of a part's numbers and of a soft limit's, by name, read once. */
const PART_BOUNDS = Object.entries(RAGDOLL_PART_BOUNDS) as [string, Bound][]
const SOFT_BOUNDS = Object.entries(RAGDOLL_SOFT_BOUNDS) as [string, Bound][]

/** `bound` in words. */
function boundText({ minimum, maximum, exclusiveMinimum }: Bound) {
  if (exclusiveMinimum !== undefined)
    return `above ${exclusiveMinimum}${maximum === undefined ? '' : `, up to ${maximum}`}`
  return maximum === undefined ? `${minimum} or more` : `from ${minimum} to ${maximum}`
}

/** Whether `value` is a finite number within `bound`. */
function withinBound(value: number, bound: Bound) {
  const low = value > (bound.exclusiveMinimum ?? -Infinity) && value >= (bound.minimum ?? -Infinity)
  return Number.isFinite(value) && low && value <= (bound.maximum ?? Infinity)
}

/** Whether `value` is `n` finite numbers. */
function finiteVector(value: unknown, n: number): value is readonly number[] {
  const v = value as ArrayLike<unknown> | null | undefined
  if (!v || typeof v !== 'object' || v.length !== n) return false
  for (let i = 0; i < n; i++) if (!Number.isFinite(v[i])) return false
  return true
}

/** The length of a vector or a quaternion. */
const lengthOf = (v: readonly number[]) =>
  v.length === 4 ? hypot4(v[0], v[1], v[2], v[3]) : length3(v[0], v[1], v[2])

/** The problems of one part, told to `found` as `(field, message)`. */
type Found = (field: string, message: string) => void

/** Part `index`'s bone, parent, role and side, for a skeleton that has the bones `hasBone` says;
 *  `seen` holds the bones of the parts before it. */
function placeProblems(
  part: RagdollPart,
  index: number,
  { hasBone, seen }: { hasBone: (rank: number) => boolean; seen: Set<number> },
  found: Found,
) {
  const { bone, boneName, parent, role, side } = part
  if (!Number.isInteger(bone) || bone < 0 || !hasBone(bone))
    found('bone', `bone ${bone} is none of its skeleton's`)
  else if (seen.has(bone)) found('bone', `another part moves bone ${bone}: one part a bone`)
  if (boneName !== undefined && (typeof boneName !== 'string' || !boneName))
    found('boneName', `boneName ${String(boneName)} is not a bone's name`)
  if (index === 0 && parent !== -1) found('parent', 'the first part is the root: its parent is -1')
  if (index > 0 && !(Number.isInteger(parent) && parent >= 0 && parent < index))
    found('parent', `parent ${parent} is not the rank of a part before it`)
  if (!isRagdollRole(role))
    found('role', `role ${String(role)} is none of ${RAGDOLL_ROLES.join(', ')}`)
  if (side !== -1 && side !== 0 && side !== 1) found('side', `side ${side} is not -1, 0 or 1`)
}

/** The bounded numbers a joint holds; the others are the part's own. */
const JOINT_BOUNDED: ReadonlySet<string> = new Set([
  'normalHalfCone',
  'planeHalfCone',
  'twistMin',
  'twistMax',
])

/** Each of the part's bounded numbers (`RAGDOLL_PART_BOUNDS`) out of its bound, and a twist range
 *  that closes on itself. */
function boundProblems(part: RagdollPart, found: Found) {
  const joint: Partial<RagdollJoint> = part.joint ?? {}
  for (const [name, bound] of PART_BOUNDS) {
    const inJoint = JOINT_BOUNDED.has(name)
    const value = ((inJoint ? joint : part) as Record<string, unknown>)[name] as number
    if (withinBound(value, bound)) continue
    found(inJoint ? `joint.${name}` : name, `${name} ${value} is not ${boundText(bound)}`)
  }
  const { twistMin = 0, twistMax = 0 } = joint
  if (twistMin > twistMax)
    found('joint.twistMax', `twistMax ${twistMax} is below twistMin ${twistMin}`)
}

/** The joint's soft limit, where it has one: each of its numbers out of its bound
 *  (`RAGDOLL_SOFT_BOUNDS`). */
function softProblems(part: RagdollPart, found: Found) {
  const soft: unknown = part.joint?.soft
  if (soft === undefined) return
  if (!soft || typeof soft !== 'object')
    return found('joint.soft', 'its soft limit is not a margin, a frequency and a damping')
  for (const [name, bound] of SOFT_BOUNDS) {
    const value = (soft as Record<string, unknown>)[name] as number
    if (!withinBound(value, bound))
      found(`joint.soft.${name}`, `soft ${name} ${value} is not ${boundText(bound)}`)
  }
}

/** Each half cone its middle turns: `planeCentre` turns about the plane axis, as `planeHalfCone`
 *  swings, `normalCentre` about the normal axis, as `normalHalfCone`. */
const CENTRED = { planeCentre: 'planeHalfCone', normalCentre: 'normalHalfCone' } as const
/** The bounds of a cone's middle's turns, by name, read once. */
const CENTRE_BOUNDS = Object.entries(RAGDOLL_CENTRE_BOUNDS) as [keyof typeof CENTRED, Bound][]

/** The middle of the joint's swing cone, where given: each turn within its bound
 *  (`RAGDOLL_CENTRE_BOUNDS`), and the cone it centres — of a half cone within its own bound —
 *  within a half turn of the rest pose. */
function centreProblems(part: RagdollPart, found: Found) {
  const joint: Partial<RagdollJoint> = part.joint ?? {}
  for (const [name, bound] of CENTRE_BOUNDS) {
    const value = joint[name]
    if (value === undefined) continue
    if (!withinBound(value, bound)) {
      found(`joint.${name}`, `${name} ${value} is not ${boundText(bound)}`)
      continue
    }
    // A half cone out of its own bound is told by its own name.
    const half = joint[CENTRED[name]] ?? 0
    if (withinBound(half, RAGDOLL_PART_BOUNDS[CENTRED[name]]) && Math.abs(value) + half > Math.PI)
      found(`joint.${name}`, `${name} ${value} turns its cone of ${half} past a half turn`)
  }
}

/** The part's frames: its capsule's centre and turn, its joint's place and axes. */
function frameProblems({ center, rotation, joint }: RagdollPart, found: Found) {
  if (!finiteVector(center, 3)) found('center', 'its centre is not three finite numbers')
  if (!finiteVector(rotation, 4)) found('rotation', 'its rotation is not four finite numbers')
  else if (Math.abs(lengthOf(rotation) - 1) > UNIT)
    found('rotation', 'its rotation is not a unit quaternion')
  const { position, twistAxis: t, planeAxis: p } = joint ?? ({} as Partial<RagdollJoint>)
  if (!finiteVector(position, 3)) found('joint.position', 'its place is not three finite numbers')
  const unit = (axis: unknown): axis is readonly number[] =>
    finiteVector(axis, 3) && Math.abs(lengthOf(axis) - 1) <= UNIT
  if (!unit(t)) found('joint.twistAxis', 'twistAxis is not a unit vector')
  if (!unit(p)) found('joint.planeAxis', 'planeAxis is not a unit vector')
  else if (unit(t) && Math.abs(t[0] * p[0] + t[1] * p[1] + t[2] * p[2]) > UNIT)
    found('joint.planeAxis', 'planeAxis is not normal to twistAxis')
}

/**
 * Every problem of `asset`, by part, in the order of its parts and of their fields: no part; a part
 * out of order, or whose parent is not a part before it; a bone its skeleton lacks (`hasBone`, by
 * rank; any rank from 0 when left out), or two parts on one bone; a role or a side none of the
 * contract's; a number out of its bound (`RAGDOLL_PART_BOUNDS`, a soft limit's
 * `RAGDOLL_SOFT_BOUNDS`, a cone's middle's `RAGDOLL_CENTRE_BOUNDS`), a cone its middle turns past a
 * half turn; a capsule's turn or a joint's axis not of unit length, a plane axis not normal to the
 * twist axis; then its tuning's (`checkRagdollTuning`). Empty for an asset a ragdoll is made of;
 * nothing is thrown, whatever the asset holds.
 * @param asset - The asset to check.
 * @param hasBone - Whether the skeleton it is made for has a bone of a rank.
 * @returns The problems, `{ part, field, message }` each.
 */
export function checkRagdollAsset(
  asset: RagdollAsset,
  hasBone: (rank: number) => boolean = () => true,
): RagdollProblem[] {
  const problems: RagdollProblem[] = []
  const parts = (asset as { parts?: unknown } | null)?.parts
  if (!Array.isArray(parts) || !parts.length)
    return [{ part: -1, field: 'parts', message: 'a ragdoll is one part or more' }]
  const seen = new Set<number>()
  parts.forEach((part: RagdollPart, index) => {
    const found: Found = (field, message) => problems.push({ part: index, field, message })
    if (!part || typeof part !== 'object') return found('part', 'it is not a part')
    placeProblems(part, index, { hasBone, seen }, found)
    boundProblems(part, found)
    centreProblems(part, found)
    softProblems(part, found)
    frameProblems(part, found)
    seen.add(part.bone)
  })
  const { tuning } = asset as { tuning?: unknown }
  if (tuning !== undefined) for (const problem of checkRagdollTuning(tuning)) problems.push(problem)
  return problems
}

/**
 * Every problem of a ragdoll's `tuning` (`RagdollAsset.tuning`, `Ragdoll.tuning`), the asset's own
 * (`part` -1), each named by its field, `tuning.<group>.<name>`: a group or a name the table lacks
 * (`RAGDOLL_TUNING`), a value that is no number or past its bounds. Empty for a tuning a ragdoll
 * takes; nothing is thrown, whatever it holds.
 */
export function checkRagdollTuning(tuning: unknown): RagdollProblem[] {
  const problems: RagdollProblem[] = []
  const found: Found = (field, message) => problems.push({ part: -1, field, message })
  if (!tuning || typeof tuning !== 'object') {
    found('tuning', 'its tuning is not values by behaviour')
    return problems
  }
  for (const { group, name, value, spec } of tuningEntries(tuning)) {
    const field = `tuning.${group}.${name}`
    if (name === null)
      found(`tuning.${group}`, `${group} is no behaviour of the tuning's, its values by name`)
    else if (!spec) found(field, `${group} holds no value ${name}`)
    else if (typeof value !== 'number' || !withinBound(value, spec))
      found(field, `${group}.${name} ${value} is not ${boundText(spec)}`)
  }
  return problems
}

/** Throws `RangeError` naming the first of an asset's `problems`, the runtime's refusal of it; none,
 *  nothing. */
export function refuseRagdollProblems([first]: readonly RagdollProblem[]) {
  if (!first) return
  if (first.part < 0) throw new RangeError(`A ragdoll: ${first.message}.`)
  throw new RangeError(`A ragdoll's part ${first.part}: ${first.message}.`)
}

/** Throws `RangeError` on an asset no ragdoll can be made of, for a skeleton that has the bones
 *  `hasBone` says, naming its first problem (`checkRagdollAsset`). */
export const assertRagdollAsset = (asset: RagdollAsset, hasBone: (rank: number) => boolean) =>
  refuseRagdollProblems(checkRagdollAsset(asset, hasBone))
