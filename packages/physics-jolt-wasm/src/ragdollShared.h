// What the reflexes' phases share (`ragdollReflexes.h`): the world's up, the part of a vector
// across it, a two-bone limb's middle joint, and a part aimed or turned along a way.
#pragma once

#include "ragdoll.h"

#include <Jolt/Physics/PhysicsSystem.h>

#include <algorithm>
#include <cmath>

namespace trillion {

/// Up: against gravity, the world's y when there is none.
inline JPH::Vec3 upward() { return -world().system->GetGravity().NormalizedOr(JPH::Vec3(0, -1, 0)); }

/// The part of `v` across `up`.
inline JPH::Vec3 flat(JPH::Vec3 v, JPH::Vec3 up) { return v - v.Dot(up) * up; }

/// Smoothstep of `s` from 0 to 1.
inline float smooth(float s) {
  s = std::clamp(s, 0.0f, 1.0f);
  return s * s * (3 - 2 * s);
}

/// The middle joint (knee, elbow) of a two-bone limb from `root` reaching for `goal`, its bones `a`
/// and `b` long, bending toward `pole`: the law of cosines in the plane of the reach and the pole.
inline JPH::Vec3 middleJoint(JPH::Vec3 root, JPH::Vec3 goal, float a, float b, JPH::Vec3 pole) {
  JPH::Vec3 reach = goal - root;
  float span = reach.Length();
  JPH::Vec3 along = span > 1e-5f ? reach / span : JPH::Vec3(0, -1, 0);
  span = std::clamp(span, std::abs(a - b) + 1e-4f, a + b - 1e-4f);
  float cosine = std::clamp((a * a + span * span - b * b) / (2 * a * span), -1.0f, 1.0f);
  JPH::Vec3 side = pole - along * pole.Dot(along);
  side = side.IsNearZero(1e-8f) ? along.GetNormalizedPerpendicular() : side.Normalized();
  return root + a * (cosine * along + std::sqrt(1 - cosine * cosine) * side);
}

/// `turn` turned the least so that `part`'s axis, from its joint to its tip, points along `way`.
inline JPH::Quat pointed(const RagdollPartState &part, JPH::Quat turn, JPH::Vec3 way) {
  JPH::Vec3 axis = turn * (part.tip - part.joint);
  if (axis.IsNearZero(1e-10f) || way.IsNearZero(1e-10f)) return turn;
  return (JPH::Quat::sFromTo(axis.Normalized(), way.Normalized()) * turn).Normalized();
}

/// Aims `part` turned `turn` with its joint at `joint`.
inline void aimAt(RagdollPartState &part, JPH::Vec3 joint, JPH::Quat turn) {
  part.aimTurn = turn;
  part.aim = joint - turn * part.joint;
}

/// A part's point `local` (its own frame) where it stands now.
inline JPH::Vec3 nowAt(const RagdollPartState &part, JPH::Vec3 local) { return part.now + part.nowTurn * local; }
/// A part's point `local` where the animation holds it this step.
inline JPH::Vec3 clipAt(const RagdollPartState &part, JPH::Vec3 local) { return part.at + part.atTurn * local; }
/// A part's point `local` where the reflexes aim it.
inline JPH::Vec3 aimedAt(const RagdollPartState &part, JPH::Vec3 local) { return part.aim + part.aimTurn * local; }

/// Sets each simulated part's motor toward its aim in its parent's aim (the reflexes' pose).
inline void turnToAims(Rig &rig) {
  for (RagdollPartState &part : rig.parts)
    if (part.parent >= 0) part.local = (rig.parts[part.parent].aimTurn.Conjugated() * part.aimTurn).Normalized();
}

}  // namespace trillion
