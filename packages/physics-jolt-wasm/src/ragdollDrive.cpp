// The ragdolls' drive, before each step (`ragdoll.h`): the controller sets what drives each part, then
// it is applied. A kinematic part is moved onto its target over the step, as Jolt's
// `Ragdoll::DriveToPoseUsingKinematics` moves one; a simulated part is turned toward its target in
// its parent's frame by its joint's motors, as `DriveToPoseUsingMotors` drives one — each the
// strength of its muscle, a share of what its subtree weighs —, and held toward its target in the
// world by its velocities (the world-space drive of Unreal's physical animation, its
// `bIsLocalSimulation` off): a hit moves it, the hold brings it back.
#include "ragdoll.h"

#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Constraints/SwingTwistConstraint.h>

#include <algorithm>
#include <cmath>

using namespace JPH;

namespace trillion {

namespace {

/// A muscle of strength 1: its motor's spring, Hz, critically damped; and the torque it gives at
/// most, in multiples of its load (`RagdollPartState::load`): it holds its limb out against three
/// times its weight.
constexpr float MUSCLE_HZ = 4.0f, MUSCLE_LOADS = 3.0f;
/// A hold of 1 springs a part back toward its target at this frequency, Hz, critically damped,
/// and carries its whole weight: a held part does not sag, and a hit of 5 m/s moves it some 10 cm.
constexpr float HOLD_HZ = 3.0f;

/// Turns the motors of the joint of `part` (the constraint `joint`) toward its drive.
void driveJoint(SwingTwistConstraint &joint, const RagdollPartState &part, float dt) {
  if (part.driveMuscle <= 0 || part.driveKinematic) {
    joint.SetSwingMotorState(EMotorState::Off);
    joint.SetTwistMotorState(EMotorState::Off);
    return;
  }
  // A spring stays below a quarter of the step's rate: stiffer, it would only ring.
  float hertz = std::min(MUSCLE_HZ * part.driveMuscle, 0.25f / dt);
  float torque = part.driveMuscle * MUSCLE_LOADS * part.load;
  for (MotorSettings *motor : {&joint.GetSwingMotorSettings(), &joint.GetTwistMotorSettings()}) {
    motor->mSpringSettings = SpringSettings(ESpringMode::FrequencyAndDamping, hertz, 1.0f);
    motor->SetTorqueLimit(torque);
  }
  joint.SetSwingMotorState(EMotorState::Position);
  joint.SetTwistMotorState(EMotorState::Position);
  joint.SetTargetOrientationBS(part.local);
}

/// The change of a velocity `v` over a step of `dt` that a spring of `omega` rad/s, critically
/// damped, toward an error `error` moving at `follow` gives it: integrated implicitly, stable at any
/// stiffness and step.
Vec3 springStep(Vec3 error, Vec3 v, Vec3 follow, float omega, float dt) {
  float damping = 2 * omega;
  return (omega * omega * error - damping * (v - follow)) * dt / (1 + damping * dt + omega * omega * dt * dt);
}

/// Holds `body` toward `part`'s target over a step of `dt`: a spring on its centre of mass and on
/// its turn, its stiffness the part's hold, the target's own motion followed; the gravity of the
/// step taken off in proportion.
void holdBody(Body &body, const RagdollPartState &part, float dt, Vec3 gravity) {
  float omega = 2 * JPH_PI * HOLD_HZ * part.driveHold;
  Vec3 centre = body.GetShape()->GetCenterOfMass();
  Vec3 target = part.at + part.atTurn * centre, before = part.before + part.beforeTurn * centre;
  Vec3 error = target - Vec3(body.GetCenterOfMassPosition()), follow = (target - before) / dt;
  Vec3 turn = (part.atTurn * body.GetRotation().Conjugated()).Normalized().GetAngularVelocity(1.0f);
  Vec3 spin = (part.atTurn * part.beforeTurn.Conjugated()).Normalized().GetAngularVelocity(dt);
  Vec3 v = body.GetLinearVelocity(), w = body.GetAngularVelocity();
  body.SetLinearVelocityClamped(v + springStep(error, v, follow, omega, dt) - part.driveHold * gravity * dt);
  body.SetAngularVelocityClamped(w + springStep(turn, w, spin, omega, dt));
}

}  // namespace

void stepTargets(Rig &rig) {
  for (RagdollPartState &part : rig.parts) {
    part.before = part.at;
    part.beforeTurn = part.atTurn;
  }
  if (!rig.left) return;
  float share = 1.0f / float(rig.left--);
  for (RagdollPartState &part : rig.parts) {
    part.at += (part.to - part.at) * share;
    part.atTurn = part.atTurn.SLERP(part.toTurn, share).Normalized();
  }
  // The step that reaches the targets, then the one that stops a kinematic part on them.
  rig.moving = 2;
}

void followPose(Rig &rig, float) {
  bool limp = rig.mode == RAGDOLL_LIMP, animated = rig.mode == RAGDOLL_ANIMATED;
  for (RagdollPartState &part : rig.parts) {
    part.driveKinematic = animated || (!limp && part.kinematic);
    part.driveMuscle = limp ? 0.0f : part.muscle;
    part.driveHold = limp ? 0.0f : part.hold;
    if (part.parent >= 0) part.local = (rig.parts[part.parent].atTurn.Conjugated() * part.atTurn).Normalized();
  }
}

void applyDrive(Rig &rig, float dt) {
  World &w = world();
  BodyInterface &bodies = w.system->GetBodyInterfaceNoLock();
  const BodyLockInterfaceNoLock &locks = w.system->GetBodyLockInterfaceNoLock();
  Vec3 gravity = w.system->GetGravity();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    BodyID id = rig.ragdoll->GetBodyID(int(i));
    EMotionType type = part.driveKinematic ? EMotionType::Kinematic : EMotionType::Dynamic;
    if (bodies.GetMotionType(id) != type) bodies.SetMotionType(id, type, EActivation::Activate);
    int joint = rig.settings->GetConstraintIndexForBodyIndex(int(i));
    if (joint >= 0) driveJoint(*static_cast<SwingTwistConstraint *>(rig.ragdoll->GetConstraint(joint)), part, dt);
    if (part.driveKinematic) {
      if (rig.moving) bodies.MoveKinematic(id, RVec3(part.at), part.atTurn, dt);
      continue;
    }
    // A target on its way wakes a driven part; one standing still lets it sleep where it holds.
    if (rig.moving && (part.driveMuscle > 0 || part.driveHold > 0)) bodies.ActivateBody(id);
    if (part.driveHold <= 0) continue;
    BodyLockWrite lock(locks, id);
    if (lock.Succeeded() && lock.GetBody().IsActive()) holdBody(lock.GetBody(), part, dt, gravity);
  }
  rig.redrive = false;
  if (rig.moving) --rig.moving;
}

}  // namespace trillion
