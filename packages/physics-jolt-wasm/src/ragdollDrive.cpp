// The ragdolls' drive, before each step (`ragdoll.h`): the controller sets what drives each part, then
// it is applied. A kinematic part is moved onto its target over the step, as Jolt's
// `Ragdoll::DriveToPoseUsingKinematics` moves one; a simulated part is turned toward its target in
// its parent's frame by its joint's motors, as `DriveToPoseUsingMotors` drives one — each the
// strength of its muscle, a share of what its subtree weighs —, and held toward its target in the
// world by its velocities: a hit moves it, the hold brings it back.
#include "ragdollArms.h"
#include "ragdollStep.h"

#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Constraints/SwingTwistConstraint.h>

#include <algorithm>
#include <cmath>
#include <optional>

using namespace JPH;

namespace trillion {

/// Steps a ragdoll's drive was applied since the module started (`jolt_drive_visits`): at rest
/// and asked nothing, it is driven no more.
uint32_t driveVisits = 0;

namespace {

/// The rate, Hz, of a spring on the joint of `part` of `rig` that gives `torque` at an error of
/// `muscle.give`, `share` of that stiffness, k = share · torque / give: √(k / I) / 2π, I what the
/// joint turns — its part's and its parent's largest moments of inertia in series (`turning`).
float bearingHz(const Rig &rig, const RagdollPartState &part, float torque, float share) {
  float parent = rig.parts[size_t(part.parent)].turning, turned = part.turning * parent / std::max(part.turning + parent, 1e-9f);
  float stiffness = share * torque / rig.tuned[TUNE_MUSCLE_GIVE];
  return turned > 0 ? std::sqrt(stiffness / turned) / (2 * JPH_PI) : 0.0f;
}

/// Turns the motors of the joint of `part` (the constraint `joint`) of `rig` toward its drive: a
/// muscle of strength 1 a spring of `muscle.frequency`, its damping ratio `muscle.damping` — one
/// that bears a load (`RagdollPartState::bearing`) stiffer, by that share, till it gives its whole
/// torque within `muscle.give` of its target (`bearingHz`): the rate of a spring is that of the
/// inertia it turns, and the light parts a limb pressing on the ground turns give the load it
/// bears long before its torque —, no stiffer than a step resolves (`stiffestHz`), its torque at
/// most `muscle.loads` of its load; slack — no muscle, or moved by the animation —, off
/// (`RagdollPartState::motors`).
void driveJoint(SwingTwistConstraint &joint, RagdollPartState &part, const Rig &rig, float dt) {
  part.motors = part.driveMuscle > 0 && !part.driveKinematic;
  if (!part.motors) {
    joint.SetSwingMotorState(EMotorState::Off);
    joint.SetTwistMotorState(EMotorState::Off);
    return;
  }
  // What its muscle gives ahead of the motor (`RagdollPartState::borne`) leaves the motor the rest.
  float torque = std::max(torqueAt(rig, part, part.driveMuscle) - part.borne, 0.0f);
  float hertz = rig.tuned[TUNE_MUSCLE_FREQUENCY] * part.driveMuscle, damping = rig.tuned[TUNE_MUSCLE_DAMPING];
  if (part.bearing > 0) hertz = std::max(hertz, bearingHz(rig, part, torque, part.bearing));
  hertz = std::min(hertz, stiffestHz(dt));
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
/// turn, critically damped, `hertz` at a `hold` of 1 (`muscle.hold`: a held part does not sag, and
/// a hit of 5 m/s moves it some 10 cm at 3 Hz), the target's own motion followed; the gravity of the
/// step taken off by `carry`, the share of its weight held. What the ground's push gives it over the
/// step, `pushed` m/s — a force the world integrates after it (`pushOffGround`) — is a speed it moves
/// at over the step all the same: its damping takes its share of it, as of any speed it moves at.
void holdBody(Body &body, const Target &target, float hertz, float hold, float carry, float dt, Vec3 gravity, Vec3 pushed) {
  float omega = 2 * JPH_PI * hertz * hold;
  Vec3 centre = body.GetShape()->GetCenterOfMass();
  Vec3 to = target.at + target.atTurn * centre, before = target.before + target.beforeTurn * centre;
  Vec3 error = to - Vec3(body.GetCenterOfMassPosition()), follow = (to - before) / dt;
  Vec3 turn = (target.atTurn * body.GetRotation().Conjugated()).Normalized().GetAngularVelocity(1.0f);
  Vec3 spin = (target.atTurn * target.beforeTurn.Conjugated()).Normalized().GetAngularVelocity(dt);
  Vec3 v = body.GetLinearVelocity(), w = body.GetAngularVelocity();
  body.SetLinearVelocityClamped(v + springStep(error, v + pushed, follow, omega, dt) - carry * gravity * dt);
  body.SetAngularVelocityClamped(w + springStep(turn, w, spin, omega, dt));
}

/// Holds each weapon an arm aims as one body with the part a joint the page made holds it to
/// (`Weapon`, `Rig::carried`): toward where that part's aim carries it, as it stands from the part
/// now, as stiffly as the part is held, its weight borne as the part's own. A hand held alone would
/// swing a weapon many times its turning weight about the wrist rather than turn it. A weapon both
/// hands aim is held once: by the right hand, by the left where the right's end is not held — its
/// hold 0, or moved kinematic. A weapon weighs as the world's `gravity` pulls it, whatever its body
/// is left of its own weight (`Acts::weigh`).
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
    holdBody(body, target, rig.tuned[TUNE_MUSCLE_HOLD], part.driveHold, part.carry, dt, gravity * body.GetMotionProperties()->GetGravityFactor(),
             Vec3::sZero());
  }
}

/// What the holds of a body in the air gave its parts at a step (`applyDrive`), about `origin` — its
/// centre of mass as the step began (`Reflexes::own`): near them all, no world coordinate summed
/// —: their momentum and angular momentum, their mass, its moment about the origin, and their
/// turning inertia there, kg·m².
struct Given {
  Vec3 origin, momentum = Vec3::sZero(), turning = Vec3::sZero(), moment = Vec3::sZero();
  Mat44 inertia = Mat44::sZero();
  float mass = 0;
};

/// Counts in `given` what a hold gave `body`, of `mass`, that moved at `was` and turned at `spun`
/// before it: its momentum, and its angular momentum — its centre's about the origin and its own.
void count(Given &given, const Body &body, float mass, Vec3 was, Vec3 spun) {
  Vec3 at = Vec3(body.GetCenterOfMassPosition()) - given.origin, pushed = (body.GetLinearVelocity() - was) * mass;
  // Its own turning inertia in the world, R·I·Rᵀ, R its principal axes as it stands now.
  const MotionProperties &motion = *body.GetMotionProperties();
  Mat44 axes = Mat44::sRotation(body.GetRotation() * motion.GetInertiaRotation());
  Mat44 own = axes.Multiply3x3(Mat44::sScale(motion.GetInverseInertiaDiagonal().Reciprocal())).Multiply3x3RightTransposed(axes);
  given.momentum += pushed;
  given.turning += at.Cross(pushed) + own.Multiply3x3(body.GetAngularVelocity() - spun);
  given.moment += at * mass;
  given.inertia += own + (Mat44::sScale(at.LengthSq()) - Mat44::sOuterProduct(at, at)) * mass;
  given.mass += mass;
}

/// Takes back from the parts of `rig` it counted — those held, awake — what `given` says the holds
/// gave them together: each part's velocity changed as one rigid body's moving and turning about
/// their centre would be, by the momentum they were given over their mass and the angular momentum
/// about their centre over their turning inertia there. They leave the body's momentum and its
/// angular momentum as the step found them, the shape the holds gave it kept: in the air its own
/// muscles move its limbs, never its whole.
void takeBack(Rig &rig, const Given &given) {
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  Vec3 centre = given.moment / given.mass, back = given.momentum / -given.mass;
  Vec3 turning = given.turning - centre.Cross(given.momentum);
  Mat44 about = given.inertia - (Mat44::sScale(centre.LengthSq()) - Mat44::sOuterProduct(centre, centre)) * given.mass, inverse;
  // A sum of bodies' inertias is never singular: what a degenerate one leaves is the turn untaken.
  Vec3 turn = inverse.SetInversed3x3(about) ? -inverse.Multiply3x3(turning) : Vec3::sZero();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    if (rig.parts[i].driveHold <= 0) continue;
    BodyLockWrite lock(locks, rig.ragdoll->GetBodyID(int(i)));
    if (!lock.Succeeded() || !lock.GetBody().IsActive()) continue;
    Body &body = lock.GetBody();
    Vec3 at = Vec3(body.GetCenterOfMassPosition()) - given.origin - centre;
    body.SetLinearVelocityClamped(body.GetLinearVelocity() + back + turn.Cross(at));
    body.SetAngularVelocityClamped(body.GetAngularVelocity() + turn);
  }
}

}  // namespace

void freeParts(Rig &rig, bool all) {
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  const Array<BodyID> &ids = rig.ragdoll->GetBodyIDs();
  EActivation wake = all ? EActivation::DontActivate : EActivation::Activate;
  for (size_t i = 0; i < rig.parts.size(); ++i)
    if ((rig.mode == RAGDOLL_LIMP || !rig.parts[i].kinematic) && rig.parts[i].motion != EMotionType::Dynamic)
      bodies.SetMotionType(ids[i], rig.parts[i].motion = EMotionType::Dynamic, wake);
  if (all) bodies.ActivateBodies(ids.data(), int(ids.size()));
}

void stepTargets(Rig &rig) {
  // Its targets still since the step before, each `before` stands on its `at` already.
  if (!rig.left && !rig.stepped) return;
  for (RagdollPartState &part : rig.parts) {
    part.before = part.at;
    part.beforeTurn = part.atTurn;
  }
  rig.stepped = rig.left != 0;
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
    // A part torn off is a free body (`ragdollTear.cpp`): never the animation's.
    part.driveKinematic = !part.torn && (animated || (!limp && part.kinematic));
    part.driveMuscle = limp ? 0.0f : part.muscle;
    part.driveHold = limp ? 0.0f : part.hold;
    // Animated, no motor of its runs: none reads its target.
    if (part.parent >= 0 && !animated) rebase(rig, part);
  }
}

void applyDrive(Rig &rig, float dt) {
  ++driveVisits;
  World &w = world();
  BodyInterface &bodies = w.system->GetBodyInterfaceNoLock();
  const BodyLockInterfaceNoLock &locks = w.system->GetBodyLockInterfaceNoLock();
  // What its holds carry — the share of its weight an act leaves it (`gravityOn`) — and how stiffly
  // (`muscle.hold`), and what the ground's push gives the parts it moves over the step, held to the
  // reflexes' aims (`Reflexes::pushed`), read at its first part held: a rig no hold drives reads none.
  Vec3 gravity = Vec3::sZero(), pushed = Vec3::sZero();
  float hertz = 0;
  bool weighed = false;
  // Balancing with no sole down, nothing pushes it nor turns it: what its holds give its parts
  // together — their momentum and their angular momentum — is counted, and taken back from them
  // all (`Reflexes::aloft`, `takeBack`) — a part the animation moves holds the body to it, and
  // nothing is taken back. Falling or lying, no part is held: nothing to take back.
  auto moved = [](const RagdollPartState &part) { return part.driveKinematic; };
  bool aloft = rig.aimed && rig.reflexes.aloft && std::none_of(rig.parts.begin(), rig.parts.end(), moved);
  std::optional<Given> given;
  if (aloft) given.emplace(Given{rig.reflexes.own});
  // Set on its ground (`RAGDOLL_GROUNDED`), the animation's pose is raised as one by what the
  // ground under its parts asks at this step over its clip's own (`groundPose`) — read while its
  // targets move, and while its ground may have changed since it was read (`idle`, `groundHolds`):
  // what bore it taken away, its targets still, it comes down —: its kinematic parts move there.
  // What it is raised by over the step (`put`) is a change of place, not a motion: its parts are
  // put up by it as they stand, and move over the step by the clip's own motion and their fall
  // alone. Moved, a kerb's rise in one step would be a speed of metres a second, throwing what lies
  // on them; put up into what lies on them, they leave it to the solver's position correction,
  // which pushes it out of them the shortest way at no speed.
  Vec3 raised = Vec3::sZero(), put = Vec3::sZero();
  if (rig.grounded) {
    const float was = rig.lift;
    groundPose(rig, dt);
    raised = upward() * rig.lift;
    put = upward() * std::max(rig.lift - was, 0.0f);
  }
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    BodyID id = rig.ragdoll->GetBodyID(int(i));
    EMotionType type = part.driveKinematic ? EMotionType::Kinematic : EMotionType::Dynamic;
    if (part.motion != type) bodies.SetMotionType(id, part.motion = type, EActivation::Activate);
    // A slack joint whose motors are off already is left as it is.
    bool slack = part.driveMuscle <= 0 || part.driveKinematic;
    if (part.constraint && (!slack || part.motors)) driveJoint(*part.constraint, part, rig, dt);
    part.borne = part.bearing = 0;
    if (part.driveKinematic) {
      // Aimed, it moves with the reflexes' pose; else with the animation's, while it moves — raised
      // onto its ground, set on it: put up first by what it rose, awake to meet what it is put into.
      if (rig.aimed) bodies.MoveKinematic(id, RVec3(part.aim), part.aimTurn, dt);
      else if (rig.moving) {
        if (put != Vec3::sZero()) bodies.SetPosition(id, bodies.GetPosition(id) + put, EActivation::Activate);
        bodies.MoveKinematic(id, RVec3(part.at + raised), part.atTurn, dt);
      }
      continue;
    }
    // A target on its way wakes a driven part; one standing still lets it sleep where it holds.
    if (rig.moving && (part.driveMuscle > 0 || part.driveHold > 0)) bodies.ActivateBody(id);
    if (part.driveHold <= 0) continue;
    BodyLockWrite lock(locks, id);
    if (!lock.Succeeded() || !lock.GetBody().IsActive()) continue;
    // The reflexes' aim, else the animation's target, the hold carrying its share of the weight.
    Body &body = lock.GetBody();
    if (!weighed) {
      gravity = gravityOn(rig);
      hertz = rig.tuned[TUNE_MUSCLE_HOLD];
      if (rig.aimed) pushed = rig.reflexes.pushed * dt;
      weighed = true;
    }
    Vec3 was = aloft ? body.GetLinearVelocity() : Vec3::sZero(), spun = aloft ? body.GetAngularVelocity() : Vec3::sZero();
    if (rig.aimed)
      holdBody(body, {part.aim, part.aimBefore, part.aimTurn, part.aimBeforeTurn}, hertz, part.driveHold, part.carry, dt, gravity,
               fixedPart(rig, int(i)) ? Vec3::sZero() : pushed);
    else
      holdBody(body, {part.at, part.before, part.atTurn, part.beforeTurn}, hertz, part.driveHold, part.driveHold, dt, gravity, Vec3::sZero());
    if (given) count(*given, body, part.mass, was, spun);
  }
  if (given && given->mass > 0) takeBack(rig, *given);
  if (rig.aimed && rig.reflexes.targets.aims) holdWeapons(rig, dt, w.system->GetGravity());
  rig.redrive = false;
  if (rig.moving) --rig.moving;
}

}  // namespace trillion

extern "C" uint32_t jolt_drive_visits() { return trillion::driveVisits; }
