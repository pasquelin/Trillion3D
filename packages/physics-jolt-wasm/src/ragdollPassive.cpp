// What a ragdoll has apart from its drive (`ragdoll.h`), whatever its mode while it is simulated:
// each part's damping, the whole body's tumble damped past a spin
// (a somersault's or a cartwheel's), and its joints' soft limits: a
// spring that turns a joint back as it nears a
// limit, the limit itself still Jolt's, hard.
#include "ragdoll.h"
#include "ragdollShared.h"
#include "words.h"

#include <Jolt/Geometry/Ellipse.h>
#include <Jolt/Physics/Body/BodyLock.h>

#include <algorithm>
#include <cmath>

using namespace JPH;

namespace trillion {

namespace {

/// The change of a joint's turning rate `rate`, rad/s toward its limit, that a spring of `omega`
/// rad/s and damping ratio `damping` gives it over `dt` when it stands `excess` radians into its
/// soft margin, `depth` of the way to its limit: integrated implicitly, stable at any stiffness
/// and step. The damping comes in with the depth, as the spring's push does: at the margin's edge
/// the joint feels nothing yet, where a damper there in full would strike it like a limit.
float softStep(float excess, float depth, float rate, float omega, float damping, float dt) {
  float c = 2 * damping * omega * depth, k = omega * omega;
  return -(k * excess + (c + k * dt) * rate) * dt / (1 + c * dt + k * dt * dt);
}

/// How much of the turn about the unit `axis` an angular impulse gives `body`, rad/s per N·m·s;
/// none for one the simulation does not move.
float turnsBy(const Body &body, Vec3 axis) {
  return body.IsDynamic() ? axis.Dot(body.GetInverseInertia().Multiply3x3(axis)) : 0.0f;
}

/// Turns the joint between `parent` and `child` back from its limit about the world `axis` (the
/// way that takes it further in): the spring's change of their relative turning rate, given to
/// each as an equal and opposite angular impulse.
void turnBack(Body &parent, Body &child, const RagdollPartState &part, Vec3 axis, float excess, float dt) {
  float give = turnsBy(child, axis) + turnsBy(parent, axis);
  if (give <= 0) return;
  float rate = (child.GetAngularVelocity() - parent.GetAngularVelocity()).Dot(axis);
  float omega = std::min(part.softOmega, 2 * JPH_PI * stiffestHz(dt));
  // It only ever turns the joint back: a limb leaving its limit faster than the spring asks is let go.
  float change = softStep(excess, std::min(1.0f, excess / part.softMargin), rate, omega, part.softDamping, dt);
  if (change >= 0) return;
  Vec3 impulse = axis * (change / give);
  if (child.IsDynamic()) child.AddAngularImpulse(impulse);
  if (parent.IsDynamic()) parent.AddAngularImpulse(-impulse);
}

/// The soft limit of `part`'s twist over a step: within `softMargin` of either end, about the
/// joint's own axis as the part carries it; none for a twist held locked.
void softTwist(Body &parent, Body &child, const RagdollPartState &part, Quat twist, float dt) {
  if (0.5f * (part.twistMax - part.twistMin) < LOCKED_ANGLE) return;
  float turned = 2 * std::atan2(twist.GetX(), twist.GetW());
  if (turned > JPH_PI) turned -= 2 * JPH_PI;
  else if (turned < -JPH_PI) turned += 2 * JPH_PI;
  // The joint's own axis in the world, read once it is within its margin.
  auto along = [&] { return child.GetRotation() * part.constraint->GetConstraintToBody2() * Vec3::sAxisX(); };
  if (float over = turned - (part.twistMax - part.softMargin); over > 0) turnBack(parent, child, part, along(), over, dt);
  else if (float under = part.twistMin + part.softMargin - turned; under > 0) turnBack(parent, child, part, -along(), under, dt);
}

/// The soft limit of `part`'s swing over a step: within `softMargin` of its cone's edge, turned
/// back across the edge there. The cone is Jolt's own (`swingMost`): an ellipse of the swing's half
/// sines, one half cone about the joint's normal axis (y), the other about its plane axis (z). A
/// hinge — one cone locked — is soft about its free axis alone: what its locked one gives under
/// load is the solver's to take back, no bend near a limit.
void softSwing(Body &parent, Body &child, const RagdollPartState &part, Quat swing, float dt) {
  bool hingeZ = part.aboutNormal < LOCKED_ANGLE, hingeY = part.aboutPlane < LOCKED_ANGLE;
  if (hingeZ && hingeY) return;
  Vec3 tilt(0, swing.GetY(), swing.GetZ());
  float sine = tilt.Length();
  if (sine < 1e-5f) return;
  float angle = 2 * std::atan2(sine, swing.GetW());
  tilt /= sine;
  // The joint's frame in the world, read once it is within its margin.
  auto toWorld = [&](Vec3 axis) { return parent.GetRotation() * part.constraint->GetConstraintToBody1() * axis; };
  float limit = swingMost(part, tilt.GetY(), tilt.GetZ());
  if (hingeZ || hingeY) {
    // A hinge's edge stands square to its free axis: the way out across it is that axis, the way
    // the swing turns about it, and how near the edge stands is read that way, as an ellipse's
    // along its normal. A swing whose share of that axis is within its free cone's half sine never
    // meets the edge (`swingMost`'s half turn): nothing near it.
    if (limit >= JPH_PI) return;
    float share = hingeZ ? tilt.GetZ() : tilt.GetY();
    Vec3 axis = (hingeZ ? Vec3::sAxisZ() : Vec3::sAxisY()) * (share < 0 ? -1.0f : 1.0f);
    if (float over = part.softMargin - (limit - angle) * std::abs(share); over > 0) turnBack(parent, child, part, toWorld(axis), over, dt);
    return;
  }
  // The way out across the edge where the swing's own way meets it — the ellipse's normal there
  // (`Ellipse::GetNormal`) —, and how near the edge stands that way: a swing along a long cone's
  // side is as near its edge as the short cone is narrow.
  Float2 normal = Ellipse(part.sineNormal, part.sinePlane).GetNormal(Float2(tilt.GetY(), tilt.GetZ()));
  Vec3 out = Vec3(0, normal.x, normal.y).Normalized();
  if (float over = part.softMargin - (limit - angle) * out.Dot(tilt); over > 0) turnBack(parent, child, part, toWorld(out), over, dt);
}

/// The soft limit of `part`'s joint over a step: its twist, then its swing.
void softLimit(Body &parent, Body &child, const RagdollPartState &part, float dt) {
  Quat swing, twist;
  part.constraint->GetRotationInConstraintSpace().GetSwingTwist(swing, twist);
  softTwist(parent, child, part, twist, dt);
  softSwing(parent, child, part, swing, dt);
}

/// Damps the whole body's spin about its centre of mass past `tumbleAbove`: each simulated part
/// loses its share of the turn, as one rigid body would.
void dampTumble(Rig &rig, float dt) {
  const Reflexes &r = rig.reflexes;
  Vec3 turning = bodySpin(rig);
  float spin = turning.Length(), over = spin - rig.tumbleAbove;
  if (over <= 0 || spin < 1e-4f) return;
  Vec3 less = turning * (-over / spin * (1 - std::exp(-rig.tumble * dt)));
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    // A part torn off turns as its own body: none of the body's spin.
    if (part.driveKinematic || part.torn) continue;
    bodies.AddLinearAndAngularVelocity(rig.ragdoll->GetBodyID(int(i)), less.Cross(part.nowCentre - r.own), less);
  }
}

}  // namespace

void setDamping(Rig &rig, const uint32_t *w) {
  float linear = std::max(f32(w), 0.0f), angular = std::max(f32(w + 1), 0.0f);
  rig.tumble = std::max(f32(w + 2), 0.0f);
  rig.tumbleAbove = std::max(f32(w + 3), 0.0f);
  if (linear == rig.linearDamping && angular == rig.angularDamping) return;
  rig.linearDamping = linear;
  rig.angularDamping = angular;
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  for (const BodyID &id : rig.ragdoll->GetBodyIDs()) {
    BodyLockWrite lock(locks, id);
    if (!lock.Succeeded()) continue;
    MotionProperties *motion = lock.GetBody().GetMotionPropertiesUnchecked();
    motion->SetLinearDamping(linear);
    motion->SetAngularDamping(angular);
  }
}

void applyPassive(Rig &rig, float dt) {
  if (rig.tumble > 0) {
    measureParts(rig);
    if (!rig.asleep) dampTumble(rig, dt);
  }
  if (!rig.soft) return;
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  for (size_t i = 1; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    // A broken joint's limits are open past where its soft limit would turn it back; a torn one is
    // gone.
    if (part.softMargin <= 0 || part.driveKinematic || part.broken || part.torn) continue;
    BodyLockWrite child(locks, rig.ragdoll->GetBodyID(int(i))), parent(locks, rig.ragdoll->GetBodyID(part.parent));
    if (!child.Succeeded() || !parent.Succeeded() || !child.GetBody().IsActive()) continue;
    softLimit(parent.GetBody(), child.GetBody(), part, dt);
  }
}

}  // namespace trillion
