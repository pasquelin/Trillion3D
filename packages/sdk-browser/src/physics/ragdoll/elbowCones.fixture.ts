import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'

/** The humanoid with its right elbow's cones `normal` and `plane`. */
export const withElbowCones = (
  asset: RagdollAsset,
  normal: number,
  plane: number,
): RagdollAsset => ({
  parts: asset.parts.map((part) =>
    part.role === 'lowerArm' && part.side === 1
      ? { ...part, joint: { ...part.joint, normalHalfCone: normal, planeHalfCone: plane } }
      : part,
  ),
})
