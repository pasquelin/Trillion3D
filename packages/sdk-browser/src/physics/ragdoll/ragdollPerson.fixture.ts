/**
 * A person's joints on the T-posed humanoid of `ragdollHumanoid.fixture.ts`, whose 45° cones and
 * ±0.4 rad twists turn no head 60° aside, hang no arm, raise none forward to the eyes and bend no
 * elbow or knee as a person's does. Radians, by role, the right side's; a role `mirrored` turns the other
 * way on the left.
 */
import type {
  RagdollAsset,
  RagdollJoint,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'

type Range = Partial<RagdollJoint> & { mirrored?: boolean }

const PERSON: Partial<Record<RagdollRole, Range>> = {
  head: { twistMin: -1.3, twistMax: 1.3 },
  /** The shoulder the asset compiler fits to a T-posed arm (`anatomy.rs` `SHOULDER`, AAOS: flexion
   *  180°, extension 50°, abduction 180°, adduction 45°, internal rotation 70°, external 90°): a
   *  cone of 117° every way about the arm raised 70° from hanging in a plane 40° forward of its
   *  side — the T turned 40° forward and 20° down —, holding it overhead, forward, out, hanging
   *  and drawn back 50°, never straight back; the arm turned 70° in and 90° out about itself, out
   *  the right's way. */
  upperArm: {
    planeHalfCone: 2.042,
    planeCentre: 0.6981,
    normalHalfCone: 2.042,
    normalCentre: -0.3491,
    twistMin: -1.0936,
    twistMax: 1.699,
    mirrored: true,
  },
  /** The elbow bending from straight to 137°, the forearm turning the hand over 80° each way
   *  (AAOS: pronation 80°, supination 80°). */
  lowerArm: { planeHalfCone: 1.2, planeCentre: 1.2, twistMin: -1.4, twistMax: 1.4, mirrored: true },
  thigh: { planeHalfCone: 1.15, planeCentre: 0.85, normalHalfCone: 0.6 },
  calf: { planeHalfCone: 1.2, planeCentre: -1.2 },
}

/** A mirrored role's `range` on the left, the right's seen in a mirror: its cone's middle turned
 *  the other way about its plane axis, its twist range turned about. A mirrored role names both. */
const leftOf = ({ planeCentre = 0, twistMin = 0, twistMax = 0, ...range }: Range): Range => ({
  ...range,
  planeCentre: -planeCentre,
  twistMin: -twistMax,
  twistMax: -twistMin,
})

/** `asset` with a person's joint ranges (`PERSON`). */
export function personJoints(asset: RagdollAsset): RagdollAsset {
  return {
    parts: asset.parts.map((part) => {
      const { mirrored, ...range } = PERSON[part.role as RagdollRole] ?? {}
      const joint = mirrored && part.side < 0 ? leftOf(range) : range
      return { ...part, joint: { ...part.joint, ...joint } }
    }),
  }
}
