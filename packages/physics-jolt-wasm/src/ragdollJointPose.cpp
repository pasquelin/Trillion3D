// A part's pose asked by the page over what drives it (RAGDOLL_JOINT_POSE,
// `RagdollPartControl.pose`): a turn of the part about its own joint's axes, which its targets
// carry. Its one place is the animation: each part's target (`RagdollPartState::to`) is the page's
// turned at each posed joint and carried by the parts above it (`poseJoints`), so whatever drives
// the body takes the posed body for its animation — its muscles and its holds; the balance holding
// the posed body's weight over its feet, each part it takes from the animation posed (its trunk,
// head and arms, a leg off the ground), a leg that carries the body yielding its pose to its plant
// (`ragdollReflexes.h` law 1); an act bending it further. Its joint's limits hold it: what a pose
// turns a joint by is held within the joint's own range (Jolt's `ClampSwingTwist`), never a knee bent
// backward — taken from the animation's turn held there, so a joint the animation itself holds past
// its range takes its pose from there, as continuous as the pose is. A pose asked anew is turned to
// at `pose.speed` at most, as a limb moves, never thrown: its target moves at that speed, and what
// follows it with it. A part the animation moves — an animated ragdoll's, a blend of 0 — takes none:
// it stays on the animation, as it is drawn, and turns to its pose anew once given back. A ragdoll
// asked none holds none of this and runs none of it (`Rig::poses` empty); one whose poses are all
// let go of and turned back drops them. Word layout:
// `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "ragdoll.h"
#include "words.h"

#include <algorithm>
#include <cmath>

using namespace JPH;

namespace trillion {

namespace {

/// The turn of the three angles at `w` — about a joint's plane axis, about its normal
/// (`twistAxis × planeAxis`), about its twist axis, radians — in the joint's constraint space,
/// where Jolt's x is the twist axis, its y `planeAxis × twistAxis` and its z the plane axis: one
/// swing, then the twist (`swing · twist`). A number not finite turns nothing.
Quat turnOf(const uint32_t *w) {
  float turn[3];
  for (int i = 0; i < 3; ++i) turn[i] = std::isfinite(f32(w + i)) ? f32(w + i) : 0.0f;
  Vec3 swing(0, -turn[1], turn[0]);
  float angle = swing.Length();
  Quat swung = angle > 0 ? Quat::sRotation(swing / angle, angle) : Quat::sIdentity();
  return turn[2] != 0 ? (swung * Quat::sRotation(Vec3::sAxisX(), turn[2])).Normalized() : swung;
}

/// `turn`, a joint's in its constraint space, held within `limits` as Jolt holds the joint: its
/// swing within its cone, its twist within its range.
Quat held(const SwingTwistConstraintPart &limits, Quat turn) {
  Quat swing, twist;
  turn.GetSwingTwist(swing, twist);
  uint clamped = 0;
  limits.ClampSwingTwist(swing, twist, clamped);
  return swing * twist;
}

/// `turn`, `part`'s on its parent part, turned by `pose` about its joint's own axes — on the part's
/// side of the joint —, what the pose adds held within the joint's limits (`JointPose::limits`):
/// the turn held within them, posed, from the turn held within them alone — none with no pose, so
/// a joint the animation holds past its range is turned on from there.
Quat posedTurn(const RagdollPartState &part, const SwingTwistConstraintPart &limits, Quat turn, Quat pose) {
  Quat onPart = part.constraint->GetConstraintToBody2();
  Quat posed = (turn * onPart * pose * onPart.Conjugated()).Normalized();
  return (turn * withinLimits(part, limits, turn).Conjugated() * withinLimits(part, limits, posed)).Normalized();
}

/// Whether the page asks `pose` of its part: a turn, not none.
bool asks(const JointPose &pose) { return pose.asked != Quat::sIdentity(); }

/// Keeps the targets `rig`'s parts hold (`to`) as the page's.
void keepTargets(Rig &rig) {
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    rig.poses[i].to = rig.parts[i].to;
    rig.poses[i].toTurn = rig.parts[i].toTurn;
  }
}

/// Lets go of `rig`'s poses, each let go of and turned back: its parts' targets the page's again.
void dropJointPoses(Rig &rig) {
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    rig.parts[i].to = rig.poses[i].to;
    rig.parts[i].toTurn = rig.poses[i].toTurn;
  }
  rig.poses = {};
  rig.posing = false;
  rig.left = std::max(rig.left, 1u);
}

/// Puts each part's target (`to`) where the page's holds it turned by its pose and its parents', a
/// part the animation moves on the page's; the steps reach them.
void poseJoints(Rig &rig) {
  bool animated = rig.mode == RAGDOLL_ANIMATED;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    JointPose &pose = rig.poses[i];
    // Carried off the page's target by its own pose or by a part above it; the root and a part the
    // animation moves never are.
    bool posed = pose.now != Quat::sIdentity();
    pose.carried = part.parent >= 0 && !animated && !part.kinematic && (rig.poses[size_t(part.parent)].carried || posed);
    if (!pose.carried) {
      part.to = pose.to;
      part.toTurn = pose.toTurn;
      continue;
    }
    const RagdollPartState &parent = rig.parts[size_t(part.parent)];
    const JointPose &above = rig.poses[size_t(part.parent)];
    // Its turn and its joint on its parent as the page holds them, carried by its parent as posed.
    Quat into = above.toTurn.Conjugated(), turn = into * pose.toTurn;
    Vec3 joint = into * (pose.to + pose.toTurn * part.joint - above.to);
    if (posed) turn = posedTurn(part, pose.limits, turn, pose.now);
    part.toTurn = (parent.toTurn * turn).Normalized();
    part.to = parent.to + parent.toTurn * joint - part.toTurn * part.joint;
  }
  // Its targets moved: the steps reach them.
  rig.left = std::max(rig.left, 1u);
}

}  // namespace

void limitsOf(const RagdollPartState &part, SwingTwistConstraintPart &limits) {
  limits.SetLimits(part.twistMin, part.twistMax, -part.aboutNormal, part.aboutNormal, -part.aboutPlane, part.aboutPlane);
}

Quat withinLimits(const RagdollPartState &part, const SwingTwistConstraintPart &limits, Quat turn) {
  Quat onParent = part.constraint->GetConstraintToBody1(), onPart = part.constraint->GetConstraintToBody2();
  Quat joint = (onParent.Conjugated() * turn * onPart).Normalized();
  return (onParent * held(limits, joint) * onPart.Conjugated()).Normalized();
}

bool setJointPose(Rig &rig, const uint32_t *w) {
  uint32_t k = w[2];
  if (k >= rig.parts.size()) return false;
  Quat asked = turnOf(w + 3);
  // The root has no joint to turn, and a ragdoll holding no pose has none to let go of.
  if (rig.parts[k].parent < 0 || (rig.poses.empty() && asked == Quat::sIdentity())) return true;
  if (rig.poses.empty()) {
    rig.poses.resize(rig.parts.size());
    keepTargets(rig);
  }
  JointPose &pose = rig.poses[k];
  pose.asked = asked;
  limitsOf(rig.parts[k], pose.limits);
  // Turned to from where it stands at the next steps (`easeJointPoses`); none asked nor turning,
  // the ragdoll holds none.
  rig.posing = rig.posing || pose.now != asked;
  if (!rig.posing && std::none_of(rig.poses.begin(), rig.poses.end(), asks)) dropJointPoses(rig);
  return true;
}

void takeJointPoseTargets(Rig &rig) {
  keepTargets(rig);
  poseJoints(rig);
}

void restartJointPose(Rig &rig, size_t i) {
  JointPose &pose = rig.poses[i];
  pose.now = Quat::sIdentity();
  // Turned to from there at the next steps (`easeJointPoses`), its target with it.
  rig.posing = rig.posing || pose.asked != Quat::sIdentity();
}

void easeJointPoses(Rig &rig, float dt) {
  // Taken by the animation, no part takes its pose: each is where it is asked at once.
  bool animated = rig.mode == RAGDOLL_ANIMATED;
  float most = rig.tuned[TUNE_POSE_SPEED] * dt;
  bool turning = false, asked = false;
  for (JointPose &pose : rig.poses) {
    asked = asked || asks(pose);
    if (pose.now == pose.asked) continue;
    float angle = 2 * std::acos(std::min(1.0f, std::abs(pose.now.Dot(pose.asked))));
    pose.now = animated || angle <= most ? pose.asked : pose.now.SLERP(pose.asked, most / angle);
    turning = turning || pose.now != pose.asked;
  }
  rig.posing = turning;
  if (!asked && !turning) return dropJointPoses(rig);
  poseJoints(rig);
}

}  // namespace trillion
