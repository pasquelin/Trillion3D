// The ragdolls' drive, before each step (`ragdoll.h`): the controller sets what drives each part, then
// it is applied. A kinematic part is moved onto its target over the step, given the velocities that
// reach its target pose in `dt`; a simulated part is turned toward its target in its parent's frame
// by its joint's motors, a spring of `hertz` and damping ratio `damping` (`driveJoint`) — each the
// strength of its muscle, a share of what its subtree weighs —, and held toward its target in the
// world by its velocities: a hit moves it, the hold brings it back. Those holds stand for its
// muscles, which give a body no momentum of its own: on a body its balance keeps, what they give
// its parts together — across up on its feet — is taken back from all that is joined to it, held or
// not (`takeBack`), and what the ground's grip on a planted sole passes up its leg with it
// (`groundGrip`).
#include "ragdollArms.h"
#include "ragdollStep.h"

#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Constraints/SwingTwistConstraint.h>

#include <algorithm>
#include <cmath>
#include <optional>
#include <vector>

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

/// The turn the motor of `part`'s joint is driven toward over a step of `dt`, a spring of `hertz`
/// and damping ratio `damping` (`driveJoint`): its target (`RagdollPartState::local`). A planted
/// leg's, while a shot's spin turns its stance over its feet (`Shot::turned`), its rig aimed, led
/// along the turn its aims asked of its joint since the step before, at that pace, by
/// 2·damping/(2π·hertz) + dt of it: how far a spring stands behind a target moving at a pace — its
/// damping pulls the joint's turn toward rest, not toward that pace, over a step solved implicitly.
/// Led so, a joint turning with its aims is given nothing: a pelvis turned over planted legs turns
/// their hips and knees at its pace, and a motor braking that turn drags a leg round with it, its
/// sole turning on the ground.
Quat ledTarget(const Rig &rig, const RagdollPartState &part, float hertz, float damping, float dt) {
  const Reflexes &r = rig.reflexes;
  bool asked = rig.aimed && r.shot.turned != 0 && part.leg >= 0 && r.legs[size_t(part.leg)].planted;
  if (!asked || hertz <= 0 || dt <= 0) return part.local;
  const RagdollPartState &parent = rig.parts[size_t(part.parent)];
  Quat aimed = (parent.aimTurn.Conjugated() * part.aimTurn).Normalized();
  Quat before = (parent.aimBeforeTurn.Conjugated() * part.aimBeforeTurn).Normalized();
  // That turn the shorter way — a quaternion and its opposite turn alike —, none when its aims
  // stood still.
  Quat step = (aimed * before.Conjugated()).Normalized();
  float w = step.GetW();
  Vec3 half = w < 0 ? -step.GetXYZ() : step.GetXYZ();
  if (half.IsNearZero()) return part.local;
  float sine = half.Length(), angle = 2 * std::atan2(sine, std::abs(w));
  // The lag in steps: the one solved, and its spring's damping over its stiffness.
  float ahead = 1 + damping / (JPH_PI * hertz * dt);
  return (Quat::sRotation(half / sine, angle * ahead) * part.local).Normalized();
}

/// Turns the motors of the joint of `part` (the constraint `joint`) of `rig` toward its drive: a
/// muscle of strength 1 a spring of `muscle.frequency`, its damping ratio `muscle.damping` — one
/// that bears a load (`RagdollPartState::bearing`) stiffer, by that share, till it gives its whole
/// torque within `muscle.give` of its target (`bearingHz`): the rate of a spring is that of the
/// inertia it turns, and the light parts a limb pressing on the ground turns give the load it
/// bears long before its torque —, no stiffer than a step resolves (`stiffestHz`), its torque at
/// most `muscle.loads` of its load, its target `local` — a planted leg's led along a stance a
/// shot's spin turns (`ledTarget`); slack — no muscle, or moved by the animation —, off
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
  joint.SetTargetOrientationBS(ledTarget(rig, part, hertz, damping, dt));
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
/// at over the step all the same: its damping takes its share of it, as of any speed it moves at —
/// across up, on a body its balance keeps, given back with all the holds give it (`takeBack`).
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

/// What the holds of a body its balance keeps gave its parts at a step (`applyDrive`) — and the
/// weapons its hands hold, held as its parts are (`holdWeapons`) —, about `origin`, its centre of
/// mass as the step began (`Reflexes::own`): near them all, no world coordinate summed —: their
/// momentum, and the mass of all it is taken back from (`counted`, `countLetGo`); off the ground
/// (`turns`), their angular momentum too, the moment of that mass about the origin and its turning
/// inertia there, kg·m²; the weapons counted (`armed` of them); the legs whose sole stood held
/// where it stands through the world's step just run, a bit each (`heldThrough`, `groundGrip`).
struct Given {
  Vec3 origin, momentum = Vec3::sZero(), turning = Vec3::sZero(), moment = Vec3::sZero();
  Mat44 inertia = Mat44::sZero();
  float mass = 0;
  bool turns = false;
  BodyID weapons[2];
  int armed = 0;
  uint8_t gripped = 0;
};

/// Counts in `given` what a hold gave `body`, of `mass`, that moved at `was` and turned at `spun`
/// before it: its momentum, and off the ground its angular momentum — its centre's about the
/// origin and its own.
void count(Given &given, const Body &body, float mass, Vec3 was, Vec3 spun) {
  Vec3 pushed = (body.GetLinearVelocity() - was) * mass;
  given.momentum += pushed;
  given.mass += mass;
  if (!given.turns) return;
  Vec3 at = Vec3(body.GetCenterOfMassPosition()) - given.origin;
  // Its own turning inertia in the world, R·I·Rᵀ, R its principal axes as it stands now.
  const MotionProperties &motion = *body.GetMotionProperties();
  Mat44 axes = Mat44::sRotation(body.GetRotation() * motion.GetInertiaRotation());
  Mat44 own = axes.Multiply3x3(Mat44::sScale(motion.GetInverseInertiaDiagonal().Reciprocal())).Multiply3x3RightTransposed(axes);
  given.turning += at.Cross(pushed) + own.Multiply3x3(body.GetAngularVelocity() - spun);
  given.moment += at * mass;
  given.inertia += own + (Mat44::sScale(at.LengthSq()) - Mat44::sOuterProduct(at, at)) * mass;
}

/// Counts in `given` what a hold gave a sole `body` planted at this step (`groundGrip`), of `mass`,
/// that turned at `spun` before it, standing at `stands` — its planted ankle —: what it changed of
/// the velocity of the point it stands on is the ground's grip on it, the friction at a planted
/// sole, which stops a foot as it comes down; what it changed of its centre's past that, turning it
/// about that point, its leg's muscles — a footless leg's whole shin, turned about its ankle as its
/// knee goes. Its mass is not counted: none is given back to it, the ground holding it where it
/// stands (`takeBack`). Left out
/// whole, as the friction alone, a footless shin's turn about its ankle was a push no muscle gives:
/// its hold moved the body's centre with every move of its knee.
void turnedAbout(Given &given, const Body &body, float mass, Vec3 spun, Vec3 stands) {
  given.momentum += (body.GetAngularVelocity() - spun).Cross(Vec3(body.GetCenterOfMassPosition()) - stands) * mass;
}

/// Counts in `given` what the ground's grip on part `i` of `rig` — a planted sole of `mass`, that
/// turned at `spun` before its hold — gives the parts its joints hold it to. Held where it stands
/// through the world's step just run (`Given::gripped`, `heldThrough`): what reached those parts
/// from it over that step — each joint's point's impulse, its own joint's on its parent, its
/// children's on them — is that grip passed up its leg, given back with all its holds give
/// (`takeBack`); its hold's change of it is its grip on it alone. The ground gives the body its
/// push alone (`pushOffGround`), its soles' friction its bound (`gripGround`): given back whole,
/// none of that grip left to the body, it gets no more than its floor holds — on ice, a body
/// shoved at 1.3 m/s on both soles sped up along the shove, 1.163 to 1.195 m/s over eight steps,
/// as its push asked 3.1 N·s against it. Come down at this step, it is turned
/// about its ankle by its leg (`turnedAbout`), and what it carried down the ground stops. Its hold
/// carries its weight: no friction holds a planted sole over the world's step, its hold pulls it
/// back at each drive against what its leg dragged it by as the body moved over it, and that pull,
/// left to the body, worked against the ground's push. On both feet, a body shoved toward an edge
/// at 0.5 m/s got 0.054 m/s of the 0.085 m/s its push asked over eight steps — of the 2.1 N·s it
/// missed, its soles' holds gave them 1.35 its way over the last seven —, and on one foot, the step
/// after, all of it; one shoved at 0.88 m/s kept its speed eight steps while its push asked
/// 0.05 m/s off it, its soles' holds giving them 2.6 N·s its way over the last seven.
void groundGrip(Given &given, const Rig &rig, int i, const Body &body, float mass, Vec3 spun) {
  const RagdollPartState &sole = rig.parts[size_t(i)];
  if (!(given.gripped & (1u << sole.leg))) return turnedAbout(given, body, mass, spun, rig.reflexes.legs[size_t(sole.leg)].ankle);
  // A joint's point pushes its part (its second body) by its impulse, the part it hangs from back.
  auto joined = [](const RagdollPartState &part) { return !part.torn && part.constraint && part.constraint->GetEnabled(); };
  Vec3 passed = joined(sole) ? -sole.constraint->GetTotalLambdaPosition() : Vec3::sZero();
  for (const RagdollPartState &part : rig.parts)
    if (part.parent == i && joined(part)) passed += part.constraint->GetTotalLambdaPosition();
  given.momentum += passed;
}

/// Whether the take-back reaches part `i` of `rig` (`takeBack`), off the ground or not (`turns`):
/// every part still joined to its body, held by its hold or let go of by it — struck and yielding,
/// broken and hanging, it moves with the body its joints carry it with, none of its momentum the
/// holds' —, so that what is taken back leaves no part behind and pulls on no joint; not a part torn
/// off (`ragdollTear.cpp`), a body of its own, nor on its feet a planted sole, which the ground holds
/// where it stands (`turnedAbout`). Taken back from the held parts alone, a joint between one of them
/// and a part let go of carried all that the held were given back, the other none.
bool counted(const Rig &rig, int i, bool turns) { return !rig.parts[size_t(i)].torn && (turns || !fixedPart(rig, i)); }

/// Counts in `given` the parts of `rig` the take-back reaches (`counted`) that no hold holds, awake:
/// none of their momentum given — their mass, and off the ground their moment about the origin and
/// their turning inertia there (`count`).
void countLetGo(const Rig &rig, Given &given) {
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    if (part.driveHold > 0 || !counted(rig, int(i), given.turns)) continue;
    BodyLockRead lock(locks, rig.ragdoll->GetBodyID(int(i)));
    if (!lock.Succeeded() || !lock.GetBody().IsActive()) continue;
    const Body &body = lock.GetBody();
    count(given, body, part.mass, body.GetLinearVelocity(), body.GetAngularVelocity());
  }
}

/// Holds each weapon an arm aims as one body with the part a joint the page made holds it to
/// (`Weapon`, `Rig::carried`): toward where that part's aim carries it, as it stands from the part
/// now, as stiffly as the part is held, its weight borne as the part's own. A hand held alone would
/// swing a weapon many times its turning weight about the wrist rather than turn it. A weapon both
/// hands aim is held once: by the right hand, by the left where the right's end is not held — its
/// hold 0, or moved kinematic. A weapon weighs as the world's `gravity` pulls it, whatever its body
/// is left of its own weight (`Acts::weigh`). Its hold is a part's as the body's balance reads it:
/// what it gives the weapon is counted in `given` with the parts' (`takeBack`) — a weapon is held to
/// its hand, and what holds it pushes the body.
void holdWeapons(const Rig &rig, float dt, Vec3 gravity, Given *given) {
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
    Vec3 was = body.GetLinearVelocity(), spun = body.GetAngularVelocity();
    const MotionProperties &motion = *body.GetMotionProperties();
    holdBody(body, target, rig.tuned[TUNE_MUSCLE_HOLD], part.driveHold, part.carry, dt, gravity * motion.GetGravityFactor(), Vec3::sZero());
    if (!given) continue;
    count(*given, body, 1 / motion.GetInverseMass(), was, spun);
    given->weapons[given->armed++] = weapon.body;
  }
}

/// The bodies of the parts of the rig whose holds are taken back (`toTakeBack`), as the drive's loop
/// looked each one up (`applyDrive`), none where it looked up none: what is taken back is given
/// through them (`takeBack`) — the same bodies, none made or removed between —, none looked up a
/// second time. Its room kept from one drive to the next.
std::vector<Body *> &drivenBodies() {
  static std::vector<Body *> bodies;
  return bodies;
}

/// Takes back from every part of `rig` it reaches (`counted`) — held, or let go of and counted here
/// (`countLetGo`) —, awake, and the weapons its hands hold what `given` says the holds gave them
/// together, a planted sole's turn about where it stands with it (`turnedAbout`): each one's velocity
/// changed as one rigid body's moving — and off the ground turning about their centre — would be,
/// by the momentum they were given over their mass, and the angular momentum about their centre
/// over their turning inertia there; on its feet, by their momentum across up alone. They leave the
/// body's momentum as the step found them, the shape the holds gave it kept. Off the ground, its
/// angular momentum too: in the air its own muscles move its limbs, never its whole. On its feet,
/// along up the holds stand for its legs on the ground — they carry its weight and hold its height
/// —, which push on it and never pull: its stance never aims its pelvis lower than its hold brings
/// it down at its weight's pace (`roomUnder`), the law in what it asks. Taken back here too, what
/// its holds gave its trunk down was spread over every part, its thighs and calves with it, and
/// lifted its soles off the ground; lowered at once as far as its legs' reach asked, with neither,
/// a body shoved toward its front at 2.6 m/s was pulled down at near 4 g, its chest at 3.45 m/s
/// down 0.28 s after the shove, where a fall from rest reaches 2.8. And
/// the turn they hold its pose at is the ground's torque through its soles: across up the
/// ground gives it the pendulum's push alone (`pushOffGround`) and the grip that keeps a planted
/// sole where it stands — none of what that grip passes up its leg once it stands there
/// (`groundGrip`) —, and nothing else moves its centre but what strikes it — however unequal
/// its holds (the swinging leg's at `step.hold`, a part a hit yields), however far its arm is
/// driven by its joints alone. Held by springs in the world and left their pull, it was moved by
/// forces no body has: the holds stopped a third of every shove in the step it came — shoved
/// toward its front at a leg a second, a 1.8 m body's centre went from 0.89 m/s to 0.59 in one
/// step, where the ground's push takes 0.02 —; and a throw that let go of a 1.4 kg box carried the
/// body that threw it 0.7 m/s the other way in one step and 1.2 m/s within a tenth of a second,
/// three steps on and down.
void takeBack(Rig &rig, Given &given) {
  countLetGo(rig, given);
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  Vec3 centre = Vec3::sZero(), turn = Vec3::sZero(), back = flat(given.momentum, upward()) / -given.mass;
  if (given.turns) {
    centre = given.moment / given.mass;
    back = given.momentum / -given.mass;
    Vec3 turning = given.turning - centre.Cross(given.momentum);
    Mat44 about = given.inertia - (Mat44::sScale(centre.LengthSq()) - Mat44::sOuterProduct(centre, centre)) * given.mass, inverse;
    // A sum of bodies' inertias is never singular: what a degenerate one leaves is the turn untaken.
    if (inverse.SetInversed3x3(about)) turn = -inverse.Multiply3x3(turning);
  }
  auto giveTo = [&](Body &body) {
    if (!body.IsActive()) return;
    Vec3 at = Vec3(body.GetCenterOfMassPosition()) - given.origin - centre;
    body.SetLinearVelocityClamped(body.GetLinearVelocity() + back + turn.Cross(at));
    if (given.turns) body.SetAngularVelocityClamped(body.GetAngularVelocity() + turn);
  };
  auto give = [&](BodyID id) {
    BodyLockWrite lock(locks, id);
    if (lock.Succeeded()) giveTo(lock.GetBody());
  };
  // Each part through the body the drive looked it up as (`drivenBodies`), else looked up here.
  const std::vector<Body *> &driven = drivenBodies();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    if (!counted(rig, int(i), given.turns)) continue;
    if (Body *body = driven[i]) giveTo(*body);
    else give(rig.ragdoll->GetBodyID(int(i)));
  }
  for (int k = 0; k < given.armed; ++k) give(given.weapons[k]);
}

/// The legs of `rig` whose sole stood held where it stands through the world's step just run, a
/// bit each (1 the left, 2 the right): planted, its body awake — its joints solved over the step
/// that follows — at this drive and at the drive of that step (`World::drives`), as kept for the
/// next (`Reflexes::gripped`, `Reflexes::grippedAt`). What its joints passed is that step's alone
/// (`groundGrip`): read at a drive a step it slept through followed, or after steps no drive came
/// at — its reflexes at rest —, their impulse was an older step's.
uint8_t heldThrough(Rig &rig) {
  Reflexes &r = rig.reflexes;
  const BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  uint8_t now = 0;
  for (int s = 0; s < 2; ++s) {
    int sole = soleOf(r.legs[s]);
    if (r.legs[s].planted && sole >= 0 && bodies.IsActive(rig.ragdoll->GetBodyID(sole))) now |= uint8_t(1u << s);
  }
  uint32_t drive = world().drives;
  uint8_t was = r.grippedAt + 1 == drive ? r.gripped : 0;
  r.gripped = now;
  r.grippedAt = drive;
  return uint8_t(was & now);
}

/// The count of what the holds of `rig` give its parts at this step (`Given`), begun about its
/// centre as the step began; none where nothing is taken back. Its holds are its muscles, which
/// give its body no momentum of its own: on a body its balance keeps (`Reflexes::balanced`), what
/// they give its parts together is counted, and taken back from the whole body (`takeBack`) — with
/// no sole down (`Reflexes::aloft`), where nothing pushes it nor turns it, their momentum and their
/// angular momentum; on its feet their momentum across up: along up they are its legs' push, never
/// asked to bring it down past its weight's pace (`roomUnder`). A part the animation moves holds
/// the body to it, and nothing is taken back. Falling or lying, no part is held: nothing to take
/// back. The soles held through the world's step just run (`heldThrough`) are those whose grip it
/// gives back (`groundGrip`).
std::optional<Given> toTakeBack(Rig &rig) {
  const Reflexes &r = rig.reflexes;
  auto moved = [](const RagdollPartState &part) { return part.driveKinematic; };
  uint8_t held = heldThrough(rig);
  std::optional<Given> given;
  if (rig.aimed && r.balanced && std::none_of(rig.parts.begin(), rig.parts.end(), moved)) {
    given.emplace(Given{r.own});
    given->turns = r.aloft;
    given->gripped = held;
  }
  return given;
}

/// How far `part` stands from its aim `at`, `turn`, m: the farther of its capsule's two ends
/// (`RagdollPartState::endA`, `endB`) from where that aim would hold it.
float offAim(const RagdollPartState &part, Vec3 at, Quat turn) {
  float most = 0;
  for (Vec3 end : {part.endA, part.endB}) most = std::max(most, (at + turn * end - nowAt(part, end)).Length());
  return most;
}

/// Whether the aim of `part`, asleep where it stands (`RagdollPartState::now`), left it: moved on
/// away from it — farther than the aim at the step before — past how far the world lets a body's
/// points drift and still sleep, `mPointVelocitySleepThreshold` over `mTimeBeforeSleep`
/// (`offAim`). A body following that aim would have been kept awake; asleep, no hold moves it.
bool leftByAim(const RagdollPartState &part) {
  const PhysicsSettings &settings = world().system->GetPhysicsSettings();
  float drift = settings.mPointVelocitySleepThreshold * settings.mTimeBeforeSleep;
  float off = offAim(part, part.aim, part.aimTurn);
  return off > drift && off > offAim(part, part.aimBefore, part.aimBeforeTurn);
}

/// Wakes `part` of `rig`, its body `id`, as what drives it moves on: a target on its way
/// (`Rig::moving`) wakes a driven part — one standing still lets it sleep where it holds —, and so
/// does an aim of the reflexes (`Rig::aimed`) that left a held part asleep (`leftByAim`), asleep as
/// `body` reads it — the body its hold is then given through. A part no hold holds, nothing taken
/// back through it, is woken by its id alone (`body` none): no aim wakes it, and no body is looked
/// up for it — a lookup a part at every step of a body falling or lying awake. Woken by the
/// animation's targets alone, a body wearing out on its feet, its stance sinking its pelvis 2.4 cm
/// a second — slower than the world sleeps a body at —, slept 4 cm down and stood there while its
/// aim went on 5 cm lower.
void wakeDriven(const Rig &rig, const RagdollPartState &part, BodyInterface &bodies, BodyID id, const Body *body) {
  if (rig.moving && (part.driveMuscle > 0 || part.driveHold > 0)) bodies.ActivateBody(id);
  else if (rig.aimed && part.driveHold > 0 && !body->IsActive() && leftByAim(part)) bodies.ActivateBody(id);
}

/// Sets `part` of `rig`, its body `id`, as its drive moves it — kinematic, else dynamic —, and its
/// joint's motors toward its drive over a step of `dt` (`driveJoint`): what its muscle bore ahead
/// of them and the load it bore at this step spent (`RagdollPartState::borne`, `bearing`).
void setMotion(const Rig &rig, RagdollPartState &part, BodyInterface &bodies, BodyID id, float dt) {
  EMotionType type = part.driveKinematic ? EMotionType::Kinematic : EMotionType::Dynamic;
  if (part.motion != type) bodies.SetMotionType(id, part.motion = type, EActivation::Activate);
  // A slack joint whose motors are off already is left as it is.
  bool slack = part.driveMuscle <= 0 || part.driveKinematic;
  if (part.constraint && (!slack || part.motors)) driveJoint(*part.constraint, part, rig, dt);
  part.borne = part.bearing = 0;
}

/// Set on its ground (`RAGDOLL_GROUNDED`), the animation's pose of `rig` is raised as one by what
/// the ground under its parts asks at this step of `dt` over its clip's own (`groundPose`) — read
/// while its targets move, and while its ground may have changed since it was read (`idle`,
/// `groundHolds`): what bore it taken away, its targets still, it comes down —: its kinematic parts
/// move there, `raised`. What it is raised by over the step (`put`) is a change of place, not a
/// motion: its parts are put up by it as they stand, and move over the step by the clip's own
/// motion and their fall alone. Moved, a kerb's rise in one step would be a speed of metres a
/// second, throwing what lies on them; put up into what lies on them, they leave it to the solver's
/// position correction, which pushes it out of them the shortest way at no speed.
void raiseOnGround(Rig &rig, float dt, Vec3 &raised, Vec3 &put) {
  const float was = rig.lift;
  groundPose(rig, dt);
  raised = upward() * rig.lift;
  put = upward() * std::max(rig.lift - was, 0.0f);
}

/// Moves kinematic `part` of `rig`, its body `id`, over a step of `dt`: aimed, with the reflexes'
/// pose; else with the animation's, while it moves — raised onto its ground (`raised`), set on it:
/// put up first by what it rose (`put`), awake to meet what it is put into (`raiseOnGround`).
void moveKinematic(const Rig &rig, const RagdollPartState &part, BodyInterface &bodies, BodyID id, Vec3 raised, Vec3 put, float dt) {
  if (rig.aimed) bodies.MoveKinematic(id, RVec3(part.aim), part.aimTurn, dt);
  else if (rig.moving) {
    if (put != Vec3::sZero()) bodies.SetPosition(id, bodies.GetPosition(id) + put, EActivation::Activate);
    bodies.MoveKinematic(id, RVec3(part.at + raised), part.atTurn, dt);
  }
}

/// The shorter of velocities `a` and `b`.
Vec3 slower(Vec3 a, Vec3 b) { return a.LengthSq() <= b.LengthSq() ? a : b; }

/// Leaves kinematic part `i` of `rig`, its body `id`, as its drive lets it go, the speed its last
/// step gave it only as far as its animation goes on moving it: no faster, along nor about, than
/// its targets' next step from where it stands would move it (`stepTargets`, `moveKinematic`) —
/// none once they stand still. A part carried onto its targets keeps that step's speed until the
/// next stops it there (`Rig::moving`): let go before it, a model put up a kerb in a frame would
/// throw its body up; nor is a target cut onto another pose as it is let go a speed it had. Sent
/// no targets since that step (`Rig::left`), nothing says its animation stopped: it keeps it.
void keepAnimationSpeed(const Rig &rig, size_t i, BodyID id) {
  if (!rig.left) return;
  BodyLockWrite lock(world().system->GetBodyLockInterfaceNoLock(), id);
  if (!lock.Succeeded()) return;
  Body &body = lock.GetBody();
  const Vec3 moved = body.GetLinearVelocity(), spun = body.GetAngularVelocity();
  const RagdollPartState &part = rig.parts[i];
  const float share = 1.0f / float(rig.left);
  const Quat next = part.atTurn.SLERP(part.toTurn, share).Normalized();
  const RVec3 ahead = body.GetPosition() + RVec3((part.to - part.at) * share);
  const Quat turned = next * part.atTurn.Conjugated() * body.GetRotation();
  body.MoveKinematic(ahead, turned, world().fixedStep);
  body.SetLinearVelocity(slower(moved, body.GetLinearVelocity()));
  body.SetAngularVelocity(slower(spun, body.GetAngularVelocity()));
}

}  // namespace

void freeParts(Rig &rig, bool all) {
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  const Array<BodyID> &ids = rig.ragdoll->GetBodyIDs();
  EActivation wake = all ? EActivation::DontActivate : EActivation::Activate;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    bool freed = rig.mode == RAGDOLL_LIMP || !part.kinematic;
    if (!freed || part.motion == EMotionType::Dynamic) continue;
    keepAnimationSpeed(rig, i, ids[i]);
    bodies.SetMotionType(ids[i], part.motion = EMotionType::Dynamic, wake);
  }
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
  // Its holds are its muscles: what they give its parts is counted, and taken back (`toTakeBack`).
  std::optional<Given> given = toTakeBack(rig);
  // The bodies the loop below looks up, kept for what is taken back (`drivenBodies`).
  std::vector<Body *> &driven = drivenBodies();
  if (given) driven.assign(rig.parts.size(), nullptr);
  Vec3 raised = Vec3::sZero(), put = Vec3::sZero();
  if (rig.grounded) raiseOnGround(rig, dt, raised, put);
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    BodyID id = rig.ragdoll->GetBodyID(int(i));
    setMotion(rig, part, bodies, id, dt);
    if (part.driveKinematic) {
      moveKinematic(rig, part, bodies, id, raised, put, dt);
      continue;
    }
    // A target or an aim on its way wakes a driven part; one standing still lets it sleep.
    if (!given && part.driveHold <= 0) {
      wakeDriven(rig, part, bodies, id, nullptr);
      continue;
    }
    BodyLockWrite lock(locks, id);
    if (!lock.Succeeded()) continue;
    Body &body = lock.GetBody();
    wakeDriven(rig, part, bodies, id, &body);
    if (given) driven[i] = &body;
    if (part.driveHold <= 0 || !body.IsActive()) continue;
    // The reflexes' aim, else the animation's target, the hold carrying its share of the weight.
    if (!weighed) {
      gravity = gravityOn(rig);
      hertz = rig.tuned[TUNE_MUSCLE_HOLD];
      if (rig.aimed) pushed = rig.reflexes.pushed * dt;
      weighed = true;
    }
    Vec3 was = given ? body.GetLinearVelocity() : Vec3::sZero(), spun = given ? body.GetAngularVelocity() : Vec3::sZero();
    if (rig.aimed)
      holdBody(body, {part.aim, part.aimBefore, part.aimTurn, part.aimBeforeTurn}, hertz, part.driveHold, part.carry, dt, gravity,
               fixedPart(rig, int(i)) ? Vec3::sZero() : pushed);
    else
      holdBody(body, {part.at, part.before, part.atTurn, part.beforeTurn}, hertz, part.driveHold, part.driveHold, dt, gravity, Vec3::sZero());
    if (given && counted(rig, int(i), given->turns)) count(*given, body, part.mass, was, spun);
    else if (given && fixedPart(rig, int(i))) groundGrip(*given, rig, int(i), body, part.mass, spun);
  }
  if (rig.aimed && rig.reflexes.targets.aims) holdWeapons(rig, dt, w.system->GetGravity(), given ? &*given : nullptr);
  if (given && given->mass > 0) takeBack(rig, *given);
  rig.redrive = false;
  if (rig.moving) --rig.moving;
}

}  // namespace trillion

extern "C" uint32_t jolt_drive_visits() { return trillion::driveVisits; }
