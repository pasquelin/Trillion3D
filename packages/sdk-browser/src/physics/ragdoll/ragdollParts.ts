/**
 * A ragdoll's parts as the page holds them (`RagdollPartControl`): each part's asks — its strength,
 * blend and pose, its ragdoll's by index — and its frame now. An asset swapped (`Ragdoll.setAsset`)
 * makes them again, each part moving a bone a part of the last asset moved keeping that part's
 * asks and frame — the very part, when its bone keeps its rank —, as Unreal keeps a body's physical
 * animation and pose by its bone's name when its physics asset changes; a part on a bone none moved
 * starts with the defaults, framed by none.
 */
import {
  filterKey,
  resolveCollision,
  type CollisionOptions,
  type ResolvedCollision,
} from '../../../../sdk-core/src/physics/collisionChannels.ts'
import type {
  RagdollAsset,
  RagdollPart,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import {
  boundedControl,
  RAGDOLL_CONTROLS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { RagdollJointPose, RagdollPartControl } from './ragdollTypes.ts'

/** A pose's turns, in the order its ragdoll holds them (`PartOwner._poses`) and the module reads
 *  them (RAGDOLL_JOINT_POSE). */
const TURNS = ['plane', 'normal', 'twist'] as const
/** The floats a part's pose holds. */
export const POSE_TURNS = TURNS.length

/** What a part reads of its ragdoll: its asks by index — its poses, `POSE_TURNS` floats a part,
 *  none until one is asked —, the calls that send them, its parts' engine ids while it is made
 *  (`null` otherwise), its parts whose joint is broken and its parts torn off, a bit a part, and its
 *  parts now, by rank. */
export interface PartOwner {
  readonly _strengths: Float32Array
  readonly _blends: Float32Array
  _poses: Float32Array | null
  readonly _engines: readonly number[] | null
  readonly _broken: number
  readonly _torn: number
  readonly parts: readonly { readonly bone: number }[]
  _asked(): void
  _posed(): void
  _collided(): void
}

/** The status bits that last for a rig's life whatever its mode: a part torn off, a joint broken
 *  until the tuning makes it whole. */
export const LASTING = RAGDOLL_STATUS.torn | RAGDOLL_STATUS.broken

/** Whether part `k`'s bit is set in `bits`, a bit a part by rank as the simulation tells them
 *  (broken, torn): its first 32 parts. */
export const bitAt = (bits: number, k: number) => k < 32 && ((bits >>> k) & 1) === 1

/** What `options` resolve to for a ragdoll's body (`resolveCollision` over the `Ragdoll` profile)
 *  and the key of the filter that makes (`filterKey`): an `EngineError`, nothing made, for one that
 *  does not resolve. */
export function resolvedOf(options: CollisionOptions) {
  const resolved = resolveCollision(options, 'Ragdoll')
  return { resolved, filter: filterKey(resolved, false) }
}

/** Whether `poses` holds a pose at `at`: one of its turns other than 0. */
const posedAt = (poses: Float32Array, at: number) =>
  poses[at] !== 0 || poses[at + 1] !== 0 || poses[at + 2] !== 0

/** `asks[at]` set to `value`: whether the float it holds changed. */
function put(asks: Float32Array, at: number, value: number) {
  const was = asks[at]
  asks[at] = value
  return asks[at] !== was
}

/** A part as the page holds it: its asks are its ragdoll's, read by index. */
export class PartControl implements RagdollPartControl {
  readonly position = new Vector3()
  readonly quaternion = new Quaternion()
  readonly bone: number
  role: RagdollRole
  side: -1 | 0 | 1
  readonly index: number
  /** Whether `position` and `quaternion` are where a body of its stood: a part on a bone the
   *  ragdoll's last asset gave no part has no frame until it is shown. */
  _framed = false
  /** What its body collides with over its ragdoll's (`collision`), what that resolves to — the one
   *  object a frame's writer finds its filter by —, and the key of that filter (`filterKey`; none:
   *  its ragdoll's). */
  _collision: CollisionOptions | null = null
  _resolved: ResolvedCollision | null = null
  #filter: string | null = null
  private readonly owner: PartOwner
  /** A part of an asset its check took (`checkRagdollAsset`): its role one of the roles, its side
   *  one of the three. */
  constructor(owner: PartOwner, index: number, part: RagdollPart) {
    this.owner = owner
    this.index = index
    this.bone = part.bone
    this.role = part.role as RagdollRole
    this.side = part.side as -1 | 0 | 1
  }
  /** Takes `part`'s role and side: its bone's part at its rank in an asset swapped in, which it
   *  goes on as. */
  _takes(part: RagdollPart) {
    this.role = part.role as RagdollRole
    this.side = part.side as -1 | 0 | 1
    return this
  }
  get strength() {
    return this.owner._strengths[this._rank()]
  }
  set strength(value: number) {
    this.#ask(this.owner._strengths, boundedControl('partStrength', value))
  }
  get blend() {
    return this.owner._blends[this._rank()]
  }
  set blend(value: number) {
    this.#ask(this.owner._blends, boundedControl('blend', value))
  }
  get pose(): RagdollJointPose | null {
    const poses = this.owner._poses,
      at = this._rank() * POSE_TURNS
    if (!poses || !posedAt(poses, at)) return null
    return { plane: poses[at], normal: poses[at + 1], twist: poses[at + 2] }
  }
  set pose(pose: RagdollJointPose | null) {
    const k = this._rank()
    if (k === 0) throw new RangeError("A ragdoll's root part has no joint to pose.")
    for (const key in pose)
      if (!(TURNS as readonly string[]).includes(key))
        throw new RangeError(`A ragdoll part's pose turns ${TURNS.join(', ')}, not '${key}'.`)
    // Each turn checked before any is kept: a pose refused leaves the one held.
    const plane = boundedControl('pose', pose?.plane ?? 0),
      normal = boundedControl('pose', pose?.normal ?? 0),
      twist = boundedControl('pose', pose?.twist ?? 0)
    const { owner } = this
    // None asked of a ragdoll that holds none: nothing to keep.
    if (!owner._poses && !plane && !normal && !twist) return
    const poses = (owner._poses ??= new Float32Array(owner.parts.length * POSE_TURNS))
    const at = k * POSE_TURNS
    // Every turn written, whichever changed.
    const changed =
      +put(poses, at, plane) | +put(poses, at + 1, normal) | +put(poses, at + 2, twist)
    if (changed) owner._posed()
  }
  get collision() {
    return this._collision
  }
  set collision(options: CollisionOptions | null) {
    this._rank()
    if (options === this._collision) return
    // Refused before it is kept: one that does not resolve leaves the one held.
    const own = options && resolvedOf(options)
    this._collision = options
    this._resolved = own && own.resolved
    // The same filter as it held: nothing the module holds changes.
    if ((own && own.filter) === this.#filter) return
    this.#filter = own && own.filter
    this.owner._collided()
  }
  /** Its rank of `asks` set to `value`: asked of its ragdoll when the float it holds changed. */
  #ask(asks: Float32Array, value: number) {
    if (put(asks, this._rank(), value)) this.owner._asked()
  }
  /** Whether its rank still holds its bone's part: an asset swapped since (`setAsset`) may have put
   *  another bone's there, or none. */
  #held() {
    return this.owner.parts[this.index]?.bone === this.bone
  }
  /** Its rank, while it holds its bone's part; else a `RangeError`, never another part's. */
  _rank() {
    if (!this.#held())
      throw new RangeError(
        `A ragdoll's part ${this.index} on bone ${this.bone} is gone: its asset was swapped (setAsset); take the part again (ragdoll.part).`,
      )
    return this.index
  }
  get broken() {
    return this.#held() && bitAt(this.owner._broken, this.index)
  }
  get torn() {
    return this.#held() && bitAt(this.owner._torn, this.index)
  }
  /** Its body's engine id while its ragdoll is made, else -1 — a part gone with an asset swapped
   *  too: a joint on it holds no body. */
  get _engine() {
    return this.#held() ? (this.owner._engines?.[this.index] ?? -1) : -1
  }
}

/** The parts of `asset` for `owner`, and each one's asks: those of the part of `before` that moved
 *  its bone — its strength, blend, pose and frame; that part itself when its bone keeps its rank
 *  —, else the defaults; no poses for an owner that never held one, and none for the root, which
 *  no joint holds. */
export function partsOf(
  owner: PartOwner,
  asset: RagdollAsset,
  before: readonly PartControl[] = [],
) {
  const count = asset.parts.length
  const strengths = new Float32Array(count).fill(RAGDOLL_CONTROLS.partStrength.default)
  const blends = new Float32Array(count).fill(RAGDOLL_CONTROLS.blend.default)
  const held = owner._poses
  const poses = held && new Float32Array(count * POSE_TURNS)
  const byBone = new Map(before.map((part) => [part.bone, part]))
  const parts = asset.parts.map((part, index) => {
    const was = byBone.get(part.bone)
    if (!was) return new PartControl(owner, index, part)
    strengths[index] = was.strength
    blends[index] = was.blend
    const from = was.index * POSE_TURNS
    if (held && poses && index > 0)
      poses.set(held.subarray(from, from + POSE_TURNS), index * POSE_TURNS)
    // Its bone at its rank still: the part the page holds goes on, framed and asked as this one.
    if (was.index === index) return was._takes(part)
    const control = new PartControl(owner, index, part)
    control.position.copy(was.position)
    control.quaternion.copy(was.quaternion)
    control._framed = was._framed
    control._collision = was._collision
    control._resolved = was._resolved
    return control
  })
  return { parts, strengths, blends, poses }
}
