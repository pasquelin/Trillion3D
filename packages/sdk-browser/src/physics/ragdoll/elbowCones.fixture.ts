import type {
  RagdollAsset,
  RagdollSoftLimit,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { elbowTurn } from './ragdollBehaviourBody.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The humanoid with its right elbow's cones: `normal` about its normal axis — the forearm up or
 *  down at rest —, `plane` about its plane axis — forward or back, the world's `y` at rest —,
 *  radians; its soft limit `soft` when given. */
export const withElbowCones = (
  asset: RagdollAsset,
  normal: number,
  plane: number,
  soft?: RagdollSoftLimit,
): RagdollAsset => ({
  parts: asset.parts.map((part) =>
    part.role === 'lowerArm' && part.side === 1
      ? {
          ...part,
          joint: {
            ...part.joint,
            normalHalfCone: normal,
            planeHalfCone: plane,
            ...(soft && { soft }),
          },
        }
      : part,
  ),
})

/** `withElbowCones` as an edit of an asset. */
export const elbowCones =
  (normal: number, plane: number, soft?: RagdollSoftLimit) => (asset: RagdollAsset) =>
    withElbowCones(asset, normal, plane, soft)

/** How far the right forearm is turned from its upper arm now (`elbowTurn`), about the elbow's
 *  plane axis and about its normal axis, radians, signed: its rest axis, `x`, in the upper arm's
 *  frame. */
export function elbowTurns(ragdoll: Ragdoll) {
  const a = new Vector3(1, 0, 0).applyQuaternion(elbowTurn(ragdoll))
  return { aboutPlane: Math.atan2(-a.z, a.x), aboutNormal: Math.atan2(a.y, a.x) }
}
