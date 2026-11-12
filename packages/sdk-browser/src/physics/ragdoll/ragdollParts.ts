/**
 * A ragdoll's parts as the page holds them (`RagdollPartControl`): each part's asks — its strength
 * and blend, its ragdoll's by index — and its frame now. An asset swapped (`Ragdoll.setAsset`)
 * makes them again, each part moving a bone a part of the last asset moved keeping that part's
 * asks and frame — the very part, when its bone keeps its rank —, as Unreal keeps a body's physical
 * animation and pose by its bone's name when its physics asset changes; a part on a bone none moved
 * starts with the defaults, framed by none.
 */
import type {
  RagdollAsset,
  RagdollPart,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  boundedControl,
  RAGDOLL_CONTROLS,
  type RagdollMode,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { RagdollPartControl } from './ragdollTypes.ts'

/** What a part reads of its ragdoll: its asks by index, the call that sends them, its parts' engine
 *  ids while it is made (`null` otherwise), its parts whose joint is broken, a bit a part, its
 *  mode, and its parts now, by rank. */
export interface PartOwner {
  readonly _strengths: Float32Array
  readonly _blends: Float32Array
  readonly _engines: readonly number[] | null
  readonly _broken: number
  readonly mode: RagdollMode
  readonly parts: readonly { readonly bone: number }[]
  _asked(): void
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
  /** Its rank of `asks` set to `value`: asked of its ragdoll when the float it holds changed. */
  #ask(asks: Float32Array, value: number) {
    const k = this._rank(),
      was = asks[k]
    asks[k] = value
    if (asks[k] !== was) this.owner._asked()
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
  // `'animated'`: none, at once, as its ragdoll's `is('broken')` reads.
  get broken() {
    const { _broken: broken, mode } = this.owner
    return (
      mode !== 'animated' && this.#held() && this.index < 32 && ((broken >>> this.index) & 1) === 1
    )
  }
  /** Its body's engine id while its ragdoll is made, else -1 — a part gone with an asset swapped
   *  too: a joint on it holds no body. */
  get _engine() {
    return this.#held() ? (this.owner._engines?.[this.index] ?? -1) : -1
  }
}

/** The parts of `asset` for `owner`, and each one's asks: those of the part of `before` that moved
 *  its bone — its strength, blend and frame; that part itself when its bone keeps its rank —, else
 *  the defaults. */
export function partsOf(
  owner: PartOwner,
  asset: RagdollAsset,
  before: readonly PartControl[] = [],
) {
  const count = asset.parts.length
  const strengths = new Float32Array(count).fill(RAGDOLL_CONTROLS.partStrength.default)
  const blends = new Float32Array(count).fill(RAGDOLL_CONTROLS.blend.default)
  const byBone = new Map(before.map((part) => [part.bone, part]))
  const parts = asset.parts.map((part, index) => {
    const was = byBone.get(part.bone)
    if (!was) return new PartControl(owner, index, part)
    strengths[index] = was.strength
    blends[index] = was.blend
    // Its bone at its rank still: the part the page holds goes on, framed and asked as this one.
    if (was.index === index) return was._takes(part)
    const control = new PartControl(owner, index, part)
    control.position.copy(was.position)
    control.quaternion.copy(was.quaternion)
    control._framed = was._framed
    return control
  })
  return { parts, strengths, blends }
}
