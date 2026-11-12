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

/// Steps a ragdoll's drive was applied since the module started (`jolt_drive_visits`): at rest
/// and asked nothing, it is driven no more.
uint32_t driveVisits = 0;

namespace {

/// A hold of 1 springs a part back toward its target at this frequency, Hz, critically damped,
/// and carries its whole weight: a held part does not sag, and a hit of 5 m/s moves it some 10 cm.
constexpr float HOLD_HZ = 3.0f;

/// Turns the motors of the joint of `part` (the constraint `joint`) toward its drive: a muscle of
/// strength 1 a spring of `hertz`, its damping ratio `damping` (`RAGDOLL_TUNING`'s `muscle`), its
/// torque at most `MUSCLE_LOADS` of its load.
void driveJoint(SwingTwistConstraint &joint, const RagdollPartState &part, float hertz, float damping, float dt) {
  if (part.driveMuscle <= 0 || part.driveKinematic) {
    joint.SetSwingMotorState(EMotorState::Off);
    joint.SetTwistMotorState(EMotorState::Off);
    return;
  }
  // A spring stays below a quarter of the step's rate: stiffer, it would only ring.
  hertz = std::min(hertz * part.driveMuscle, 0.25f / dt);
  float torque = part.driveMuscle * MUSCLE_LOADS * part.load;
  for (MotorSettings *motor : {&joint.GetSwingMotorSettings(), &joint.GetTwistMotorSettings()}) {
    motor->mSpringSettings = SpringSettings(ESpringMode::FrequencyAndDamping, hertz, damping);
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

/// A part's target in the world over a step: where it stands at the step's end and stood at its
/// start.
struct Target {
  Vec3 at, before;
  Quat atTurn, beforeTurn;
};

/// Holds `body` toward `target` over a step of `dt`: a spring on its centre of mass and on its
/// turn, its stiffness `hold`, the target's own motion followed; the gravity of the step taken off
/// by `carry`, the share of its weight held.
void holdBody(Body &body, const Target &target, float hold, float carry, float dt, Vec3 gravity) {
  float omega = 2 * JPH_PI * HOLD_HZ * hold;
  Vec3 centre = body.GetShape()->GetCenterOfMass();
  Vec3 to = target.at + target.atTurn * centre, before = target.before + target.beforeTurn * centre;
  Vec3 error = to - Vec3(body.GetCenterOfMassPosition()), follow = (to - before) / dt;
  Vec3 turn = (target.atTurn * body.GetRotation().Conjugated()).Normalized().GetAngularVelocity(1.0f);
  Vec3 spin = (target.atTurn * target.beforeTurn.Conjugated()).Normalized().GetAngularVelocity(dt);
  Vec3 v = body.GetLinearVelocity(), w = body.GetAngularVelocity();
  body.SetLinearVelocityClamped(v + springStep(error, v, follow, omega, dt) - carry * gravity * dt);
  body.SetAngularVelocityClamped(w + springStep(turn, w, spin, omega, dt));
}

/// Holds each weapon an arm aims as one body with the part a joint the page made holds it to
/// (`Weapon`, `Rig::carried`): toward where that part's aim carries it, as it stands from the part
/// now, as stiffly as the part is held, its weight borne as the part's own. A hand held alone would
/// swing a weapon many times its turning weight about the wrist rather than turn it. A weapon both
/// hands aim is held once: by the right hand, by the left where the right's end is not held — its
/// hold 0, or moved kinematic.
void holdWeapons(const Rig &rig, float dt, Vec3 gravity) {
  const Targets &t = rig.reflexes.targets;
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  // The end of arm `s` that holds its weapon: aiming it, held, not kinematic; else none.
  auto holder = [&](int s) -> const RagdollPartState * {
    if (!(t.aims & handBit(s)) || t.weapons[s].body.IsInvalid()) return nullptr;
    const Arm &arm = rig.reflexes.arms[s];
    const RagdollPartState &end = rig.parts[arm.hand >= 0 ? arm.hand : arm.lower];
    return end.driveHold > 0 && !end.driveKinematic ? &end : nullptr;
  };
  for (int s = 0; s < 2; ++s) {
    const Weapon &weapon = t.weapons[s];
    const RagdollPartState *end = holder(s);
    if (!end || (s == 0 && t.weapons[1].body == weapon.body && holder(1))) continue;
    const RagdollPartState &part = *end;
    BodyLockWrite lock(locks, weapon.body);
    if (!lock.Succeeded()) continue;
    Body &body = lock.GetBody();
    auto jointed = [&](const Carried &carried) { return carried.body == weapon.body; };
    if (!body.IsDynamic() || !body.IsActive()) continue;
    if (std::none_of(rig.carried.begin(), rig.carried.end(), jointed)) continue;
    Quat into = part.nowTurn.Conjugated(), turn = (into * body.GetRotation()).Normalized();
    Vec3 on = into * (Vec3(body.GetPosition()) - part.now);
    Target target{part.aim + part.aimTurn * on, part.aimBefore + part.aimBeforeTurn * on,
                  (part.aimTurn * turn).Normalized(), (part.aimBeforeTurn * turn).Normalized()};
    holdBody(body, target, part.driveHold, part.carry, dt, gravity * body.GetMotionProperties()->GetGravityFactor());
  }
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
  ++driveVisits;
  World &w = world();
  BodyInterface &bodies = w.system->GetBodyInterfaceNoLock();
  const BodyLockInterfaceNoLock &locks = w.system->GetBodyLockInterfaceNoLock();
  Vec3 gravity = w.system->GetGravity();
  // What its holds carry is the share of its weight an act leaves it (`Acts::weigh`).
  if (rig.reflexes.acts.live) gravity *= rig.reflexes.acts.weigh;
  float hertz = rig.tuned[TUNE_MUSCLE_FREQUENCY], damping = rig.tuned[TUNE_MUSCLE_DAMPING];
  // Balancing with no sole down, nothing pushes it: what its holds give its parts together is
  // counted, and taken back from them all (`Reflexes::aloft`) — a part the animation moves holds
  // the body to it, and nothing is taken back.
  auto moved = [](const RagdollPartState &part) { return part.driveKinematic; };
  bool aloft = rig.aimed && rig.reflexes.aloft && std::none_of(rig.parts.begin(), rig.parts.end(), moved);
  Vec3 given = Vec3::sZero();
  float held = 0;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    BodyID id = rig.ragdoll->GetBodyID(int(i));
    EMotionType type = part.driveKinematic ? EMotionType::Kinematic : EMotionType::Dynamic;
    if (part.motion != type) bodies.SetMotionType(id, part.motion = type, EActivation::Activate);
    if (part.constraint) driveJoint(*part.constraint, part, hertz, damping, dt);
    if (part.driveKinematic) {
      // Aimed, it moves with the reflexes' pose; else with the animation's, while it moves.
      if (rig.aimed) bodies.MoveKinematic(id, RVec3(part.aim), part.aimTurn, dt);
      else if (rig.moving) bodies.MoveKinematic(id, RVec3(part.at), part.atTurn, dt);
      continue;
    }
    // A target on its way wakes a driven part; one standing still lets it sleep where it holds.
    if (rig.moving && (part.driveMuscle > 0 || part.driveHold > 0)) bodies.ActivateBody(id);
    if (part.driveHold <= 0) continue;
    BodyLockWrite lock(locks, id);
    if (!lock.Succeeded() || !lock.GetBody().IsActive()) continue;
    // The reflexes' aim, else the animation's target, the hold carrying its share of the weight.
    Vec3 was = aloft ? lock.GetBody().GetLinearVelocity() : Vec3::sZero();
    if (rig.aimed)
      holdBody(lock.GetBody(), {part.aim, part.aimBefore, part.aimTurn, part.aimBeforeTurn}, part.driveHold, part.carry, dt, gravity);
    else
      holdBody(lock.GetBody(), {part.at, part.before, part.atTurn, part.beforeTurn}, part.driveHold, part.driveHold, dt, gravity);
    if (!aloft) continue;
    given += (lock.GetBody().GetLinearVelocity() - was) * part.mass;
    held += part.mass;
  }
  for (size_t i = 0; held > 0 && i < rig.parts.size(); ++i) {
    if (rig.parts[i].driveHold <= 0) continue;
    BodyLockWrite lock(locks, rig.ragdoll->GetBodyID(int(i)));
    if (lock.Succeeded() && lock.GetBody().IsActive()) lock.GetBody().SetLinearVelocity(lock.GetBody().GetLinearVelocity() - given / held);
  }
  if (rig.aimed && rig.reflexes.targets.aims) holdWeapons(rig, dt, gravity);
  rig.redrive = false;
  if (rig.moving) --rig.moving;
}

}  // namespace trillion

extern "C" uint32_t jolt_drive_visits() { return trillion::driveVisits; }
