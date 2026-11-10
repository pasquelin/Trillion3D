/**
 * A ragdoll's parts as the page holds them (`RagdollPartControl`): each part's asks — its strength
 * and blend, its ragdoll's by index — and its frame now. An asset swapped (`Ragdoll.setAsset`)
 * makes them again, each part moving a bone a part of the last asset moved keeping that part's
 * asks and frame, as Unreal keeps a body's physical animation and pose by its bone's name when its
 * physics asset changes; a part on a bone none moved starts with the defaults, framed by none.
 */
import type {
  RagdollAsset,
  RagdollPart,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  boundedControl,
  RAGDOLL_CONTROLS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { RagdollPartControl } from './ragdollTypes.ts'

/** What a part reads of its ragdoll: its asks by index, and the call that sends them. */
export interface PartOwner {
  readonly _strengths: Float32Array
  readonly _blends: Float32Array
  _asked(): void
}

/** A part as the page holds it: its asks are its ragdoll's, read by index. */
export class PartControl implements RagdollPartControl {
  readonly position = new Vector3()
  readonly quaternion = new Quaternion()
  readonly bone: number
  readonly role: RagdollRole
  readonly side: -1 | 0 | 1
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
  get strength() {
    return this.owner._strengths[this.index]
  }
  set strength(value: number) {
    this.owner._strengths[this.index] = boundedControl('partStrength', value)
    this.owner._asked()
  }
  get blend() {
    return this.owner._blends[this.index]
  }
  set blend(value: number) {
    this.owner._blends[this.index] = boundedControl('blend', value)
    this.owner._asked()
  }
}

/** The parts of `asset` for `owner`, and each one's asks: those of the part of `before` that moved
 *  its bone — its strength, blend and frame —, else the defaults. */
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
    const control = new PartControl(owner, index, part)
    const was = byBone.get(part.bone)
    if (was) {
      strengths[index] = was.strength
      blends[index] = was.blend
      control.position.copy(was.position)
      control.quaternion.copy(was.quaternion)
      control._framed = was._framed
    }
    return control
  })
  return { parts, strengths, blends }
}
