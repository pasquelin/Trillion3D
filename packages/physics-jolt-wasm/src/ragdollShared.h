// What the reflexes' phases share (`ragdollReflexes.h`): the world's up, the part of a vector
// across it, a two-bone limb's middle joint, a part aimed or turned along a way, and a joint as its
// constraint reads it: its twist, and the turn about an axis that brings it to a given one.
#pragma once

#include "ragdoll.h"

#include <Jolt/Physics/PhysicsSystem.h>

#include <algorithm>
#include <cmath>

namespace trillion {

/// Up: against gravity, the world's y when there is none.
inline JPH::Vec3 upward() { return -world().system->GetGravity().NormalizedOr(JPH::Vec3(0, -1, 0)); }

/// The pull of gravity on `rig`, m/s²: the world's, by the share its acts leave it (`Acts::weigh`,
/// 1 with none) — what its balance's pendulum and the acts on its feet fall by.
inline float pullOn(const Rig &rig) { return world().system->GetGravity().Length() * rig.reflexes.acts.weigh; }
/// The gravity on `rig`, m/s²: the world's, by the share its acts leave it (`Acts::weigh`) — what
/// its holds carry of its parts' weight.
inline JPH::Vec3 gravityOn(const Rig &rig) { return world().system->GetGravity() * rig.reflexes.acts.weigh; }

/// The part of `v` across `up`.
inline JPH::Vec3 flat(JPH::Vec3 v, JPH::Vec3 up) { return v - v.Dot(up) * up; }

/// Whether `part` is one of the trunk's joints: a spine or its chest, under a parent, not torn off —
/// what shares a bend of the trunk (`Reflexes::trunkJoints`, `ragdollActs.h` `foldTrunk`).
inline bool trunkJoint(const RagdollPartState &part) {
  return part.parent >= 0 && (part.role == ROLE_SPINE || part.role == ROLE_CHEST) && !part.torn;
}

/// Whether `part` is one of the neck's joints: a neck or its head, under a parent, torn off or
/// not — those not torn off share a bend of the neck (`Reflexes::neckJoints`).
inline bool neckJoint(const RagdollPartState &part) {
  return part.parent >= 0 && (part.role == ROLE_NECK || part.role == ROLE_HEAD);
}

/// Whether `part` is a trunk's: the pelvis, a spine's, the chest.
inline bool ofTrunk(const RagdollPartState &part) {
  return part.role == ROLE_PELVIS || part.role == ROLE_SPINE || part.role == ROLE_CHEST;
}

/// Whether part `j` of `parts` is part `i` or hangs from it: its line of parents, which come before
/// each part, meets `i`.
inline bool hangsFrom(const std::vector<RagdollPartState> &parts, int j, int i) {
  while (j > i) j = parts[size_t(j)].parent;
  return j == i;
}

/// The mass of part `i` of `parts` and of every part hanging from it, kg, as the module simulates
/// them: what a blow on that part moves — a part torn off none of it.
inline float hangingMass(const std::vector<RagdollPartState> &parts, int i) {
  float mass = 0;
  for (int j = i; j < int(parts.size()); ++j)
    if (hangsFrom(parts, j, i)) mass += parts[size_t(j)].mass;
  return mass;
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

/// The angle of `twist`, a turn about a joint's twist axis (`GetSwingTwist`'s), radians, within a
/// half turn either way.
inline float twistAngle(JPH::Quat twist) {
  float turned = 2 * std::atan2(twist.GetX(), twist.GetW());
  if (turned > JPH::JPH_PI) turned -= 2 * JPH::JPH_PI;
  else if (turned < -JPH::JPH_PI) turned += 2 * JPH::JPH_PI;
  return turned;
}

/// The twist of `joint` — a part's turn on its parent as its joint's constraint reads it, from the
/// joint's frame on the parent to its frame on the part (`asJoint`) — about the joint's twist axis
/// (`twistAngle`).
inline float twistOf(JPH::Quat joint) {
  JPH::Quat swing, twist;
  joint.Normalized().GetSwingTwist(swing, twist);
  return twistAngle(twist);
}

/// The turn from the world into `part`'s joint's frame on its parent, its parent turned
/// `parentTurn` in the world: what reads a way there as its joint does (`asJoint`).
inline JPH::Quat intoJoint(const RagdollPartState &part, JPH::Quat parentTurn) {
  return (parentTurn * part.constraint->GetConstraintToBody1()).Conjugated();
}

/// `part` turned `turn` in the world as its joint's constraint reads it, `into` its joint's frame
/// on its parent (`intoJoint`): its turn from that frame to the joint's frame on the part.
inline JPH::Quat asJoint(const RagdollPartState &part, JPH::Quat into, JPH::Quat turn) {
  return into * turn * part.constraint->GetConstraintToBody2();
}

/// `part`'s twist on its parent as both stand now (`twistOf`), radians.
inline float twistNow(const Rig &rig, const RagdollPartState &part) {
  JPH::Quat parentTurn = rig.parts[size_t(part.parent)].nowTurn;
  return twistOf(asJoint(part, intoJoint(part, parentTurn), part.nowTurn));
}

/// `joint` turned ψ about `axis`, a unit vector in the joint's frame on the parent: its x and w are
/// each c·(their value at none) + s·(their rate), c and s the cosine and sine of ψ/2.
struct Swivel {
  float x, w, xRate, wRate;
};
inline Swivel swivelOf(JPH::Quat joint, JPH::Vec3 axis) {
  JPH::Vec3 v = joint.GetXYZ();
  float w = joint.GetW();
  return {v.GetX(), w, w * axis.GetX() + axis.Cross(v).GetX(), -axis.Dot(v)};
}

/// The turn about `axis` (`swivelOf`) that brings `joint` (`twistOf`) to twist `end` radians,
/// within a half turn either way: its twist, 2·atan2(x, w), is `end` where x·cos(end/2) =
/// w·sin(end/2) — one turn.
inline float swivelTo(JPH::Quat joint, JPH::Vec3 axis, float end) {
  Swivel j = swivelOf(joint, axis);
  float c = std::cos(0.5f * end), s = std::sin(0.5f * end);
  float half = std::atan2(s * j.w - c * j.x, c * j.xRate - s * j.wRate);
  return std::remainder(2 * half, 2 * JPH::JPH_PI);
}

/// Which way `joint`'s twist turns as it is turned about `axis` (`swivelOf`): positive as a turn
/// the positive way raises it, negative as it lowers it — the same all the way round, its x and w
/// going round an ellipse about none —, none for a turn that twists it nowhere.
inline float twistRate(JPH::Quat joint, JPH::Vec3 axis) {
  Swivel j = swivelOf(joint, axis);
  return j.w * j.xRate - j.x * j.wRate;
}

/// Aims `part` turned `turn` with its joint at `joint`.
inline void aimAt(RagdollPartState &part, JPH::Vec3 joint, JPH::Quat turn) {
  part.aimTurn = turn;
  part.aim = joint - turn * part.joint;
}

/// A part's point `local` (its own frame) where it stands now.
inline JPH::Vec3 nowAt(const RagdollPartState &part, JPH::Vec3 local) { return part.now + part.nowTurn * local; }
/// How fast the point `at` of `part` moves now: its centre's speed and its spin about that centre.
inline JPH::Vec3 speedAt(const RagdollPartState &part, JPH::Vec3 at) { return part.speed + part.spin.Cross(at - part.nowCentre); }
/// A part's point `local` where the animation holds it this step.
inline JPH::Vec3 clipAt(const RagdollPartState &part, JPH::Vec3 local) { return part.at + part.atTurn * local; }
/// A part's point `local` where the reflexes aim it, and where they aimed it at the step before.
inline JPH::Vec3 aimedAt(const RagdollPartState &part, JPH::Vec3 local) { return part.aim + part.aimTurn * local; }
inline JPH::Vec3 aimedBefore(const RagdollPartState &part, JPH::Vec3 local) {
  return part.aimBefore + part.aimBeforeTurn * local;
}

/// `part`'s motor target as the animation poses it on its parent (found): the pose follower's, what
/// a fold starts from, whatever the phase left there.
inline void rebase(const Rig &rig, RagdollPartState &part) {
  part.local = (rig.parts[part.parent].atTurn.Conjugated() * part.atTurn).Normalized();
}

/// Sets each simulated part's motor toward its aim in its parent's aim (the reflexes' pose).
inline void turnToAims(Rig &rig) {
  for (RagdollPartState &part : rig.parts)
    if (part.parent >= 0) part.local = (rig.parts[part.parent].aimTurn.Conjugated() * part.aimTurn).Normalized();
}

}  // namespace trillion
