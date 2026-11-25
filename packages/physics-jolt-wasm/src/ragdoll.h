// A ragdoll as the module holds it (`ragdoll.cpp`, `ragdollDrive.cpp`): Jolt's own ragdoll — its
// parts' bodies, one swing-twist constraint a joint, the collision group that keeps a part off its
// parent (`JPH::RagdollSettings`) — over the page's body slots, the animated targets the page sent,
// and each step's drive. Word layouts: `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#pragma once

#include "binding.h"
#include "ragdollReflexes.h"

#include <Jolt/Physics/Constraints/SwingTwistConstraint.h>
#include <Jolt/Physics/Ragdoll/Ragdoll.h>

#include <algorithm>
#include <cmath>
#include <limits>
#include <vector>

namespace trillion {

/// One part of a ragdoll: its body slot, its target in the world, what the page asks of it and
/// what this step drives it by.
struct RagdollPartState {
  uint32_t slot = 0;
  int parent = -1;
  /// The target the page sent last (`to`) — turned by the poses the page asks, `Rig::poses` —, the
  /// one of this step (`at`), reached evenly over the steps the page gave it (`Rig::left`), and the
  /// one of the step before (`before`): the target moves by their difference over a step.
  JPH::Vec3 to = JPH::Vec3::sZero(), at = JPH::Vec3::sZero(), before = JPH::Vec3::sZero();
  JPH::Quat toTurn = JPH::Quat::sIdentity(), atTurn = JPH::Quat::sIdentity(),
            beforeTurn = JPH::Quat::sIdentity();
  /// What the page asks (RAGDOLL_DRIVE): the joint motor's strength, the hold in the world (0 to
  /// 1), and whether the animation moves it.
  float muscle = 0, hold = 0;
  bool kinematic = true;
  /// Whether its joint is broken (`ragdollFracture.cpp`), and whether it hangs loose — it, or a
  /// part it hangs from, broken —: its `muscle` and `hold` none until it is whole again, whatever
  /// the page asks (`askMuscle`, `askHold`, kept for then); whether it is torn off — its joint, or
  /// one it hangs from, gone for good (`ragdollTear.cpp`): loose, a free body no law of the body's
  /// reads, its `mass` none to the reflexes.
  bool broken = false, loose = false, torn = false;
  float askMuscle = 0, askHold = 0;
  /// The torque its joint's limits hold, N·m, evened over `fracture.time`: what breaks it; its
  /// asset's mass over its capsule's volume, kg/m³ — under a person's (`fracture.density`), its
  /// capsule is drawn wider than its bone (`ragdollFracture.cpp`); the pull its joint holds, N,
  /// evened the same: what tears it (`tear.strength`).
  float strain = 0, density = 0, tension = 0;
  /// This step's drive, the controller's: the turn of the part in its parent part's frame its motor
  /// is driven toward — kept as the controller asks it, the motor given it led for a planted leg
  /// along a stance a shot's spin turns (`ragdollDrive.cpp` ledTarget) —, its strength, the hold,
  /// and whether the part is moved by the animation.
  JPH::Quat local = JPH::Quat::sIdentity();
  float driveMuscle = 0, driveHold = 0;
  bool driveKinematic = true;
  /// The torque, N·m, its muscle gives its joint ahead of its motor at this step — the moment of
  /// what it carries (`bearOnTrunk`, its arms' `bearOnArm`) —: what its motor's limit leaves the
  /// spring (`driveJoint`).
  float borne = 0;
  /// How far, 0 to 1, an act has its joint bear a load at this step — a limb pressing on the
  /// ground, an arm holding what it carries (`bearLimb`, `bearLoad`) —: by that share its motor
  /// gives its whole torque within `muscle.give` of its target (`driveJoint`); at none it keeps its
  /// rate.
  float bearing = 0;
  /// The motion type its body was last given (`applyDrive`, `freeParts`): dynamic as made;
  /// whether its joint's motors were last switched on (`driveJoint`): off as Jolt makes them.
  JPH::EMotionType motion = JPH::EMotionType::Dynamic;
  bool motors = false;
  /// The torque, N·m, its subtree's weight makes about its joint held out straight: what its
  /// muscle's strength is a multiple of (`ragdollDrive.cpp`).
  float load = 0;
  /// Its body's largest principal moment of inertia, kg·m², as made (`stiffen`): what its joint's
  /// motor turns, with its parent's (`driveJoint`).
  float turning = 0;
  /// What the reflexes read of it (`ragdollReflexes.cpp`), fixed at the make: its role
  /// (`RagdollRole`) and side (-1 left, 1 right), its mass (as made) and radius; in its own frame
  /// its centre of mass, the joint to its parent, its far end — the next part's joint along its
  /// limb, else its capsule's end —, its joint's plane axis (what it bends about) and its capsule's
  /// two ends; in its parent's frame, its joint.
  uint32_t role = ROLE_OTHER;
  float side = 0, mass = 0, radius = 0;
  /// The leg it is a part of (`Reflexes::legs`: 0 left, 1 right; -1 none), found at the make.
  int leg = -1;
  JPH::Vec3 centre = JPH::Vec3::sZero(), joint = JPH::Vec3::sZero(), tip = JPH::Vec3::sZero();
  JPH::Vec3 bend = JPH::Vec3::sAxisX(), endA = JPH::Vec3::sZero(), endB = JPH::Vec3::sZero();
  JPH::Vec3 onParent = JPH::Vec3::sZero();
  /// Where its body stands at this step (`measureParts`): its frame, its centre of mass and its
  /// velocities.
  JPH::Vec3 now = JPH::Vec3::sZero(), nowCentre = JPH::Vec3::sZero();
  JPH::Vec3 speed = JPH::Vec3::sZero(), spin = JPH::Vec3::sZero();
  JPH::Quat nowTurn = JPH::Quat::sIdentity();
  /// The reflexes' target in the world at this step and the one before, which the hold reaches in
  /// place of the animation's while the rig is `aimed`, and the share of its weight it carries.
  JPH::Vec3 aim = JPH::Vec3::sZero(), aimBefore = JPH::Vec3::sZero();
  JPH::Quat aimTurn = JPH::Quat::sIdentity(), aimBeforeTurn = JPH::Quat::sIdentity();
  float carry = 0;
  /// How much a hit makes it yield, fading (`stagger.time`), and a bullet's wound at its whole
  /// (`bullet.give`, gathered as the shot's `woundLeft`); the share of it under the world's water as
  /// the water last told it (`noteRagdollWater`, read while `Media::wetAt` is this step's), in the
  /// padding before `lie`; its turn in its parent's in the pose it lies in (`ragdollLying.cpp`).
  float yield = 0, wound = 0, wet = 0;
  JPH::Quat lie = JPH::Quat::sIdentity();
  /// Its joint to its parent (null for the root), its limits — the swing's half cones about the
  /// joint's normal axis and about its plane axis, the twist's range, radians, and the sines of
  /// half of each half cone, the axes of the swing's ellipse — and its soft limit
  /// (`ragdollPassive.cpp`): how far before a limit its spring begins (0: none), the spring's
  /// rate, rad/s, and its damping ratio.
  JPH::SwingTwistConstraint *constraint = nullptr;
  float aboutNormal = 0, aboutPlane = 0, twistMin = 0, twistMax = 0, sineNormal = 0, sinePlane = 0;
  float softMargin = 0, softOmega = 0, softDamping = 0;
  /// Its frame in the rest pose (RAGDOLL's), kept from the make: what the body's turning inertias
  /// and its chest's height are read from, at the make and as a limb is torn off (`mapMoments`).
  JPH::Vec3 restAt = JPH::Vec3::sZero();
  JPH::Quat restTurn = JPH::Quat::sIdentity();
};

/// The angle below which Jolt holds a joint's cone or twist locked (its `cLockedAngle`): a locked
/// axis has no range to be soft in.
constexpr float LOCKED_ANGLE = JPH::DegreesToRadians(0.5f);

/// The most `part`'s joint lets it swing about a way whose shares are `y` about the joint's normal
/// axis and `z` about its plane axis (a unit way across its twist axis), radians, as Jolt holds its
/// cone: within an ellipse whose axes are the sines of half its half cones (`sineNormal`,
/// `sinePlane`); a hinge — one cone locked (`LOCKED_ANGLE`) — about its free axis alone, by the same
/// law on that axis: the swing's half sine times the way's share of that axis within the free
/// cone's half sine, a half turn at most — its half cone itself for a whole share —; none with both
/// locked. The one reading of a cone: its soft limit (`ragdollPassive.cpp`), an elbow's fold
/// (`ragdollArms.h` mapFold), a knee's stop (`ragdollActsWall.cpp` kneeStop).
inline float swingMost(const RagdollPartState &part, float y, float z) {
  bool lockedY = part.aboutNormal < LOCKED_ANGLE, lockedZ = part.aboutPlane < LOCKED_ANGLE;
  if (lockedY && lockedZ) return 0;
  if (lockedY || lockedZ) {
    float share = std::abs(lockedY ? z : y), sine = lockedY ? part.sinePlane : part.sineNormal;
    return share > sine ? 2 * std::asin(sine / share) : JPH::JPH_PI;
  }
  y /= part.sineNormal, z /= part.sinePlane;
  return 2 * std::asin(std::min(1.0f, 1 / std::sqrt(y * y + z * z)));
}

/// No ragdoll (`Carried::rig`, `Holder::rig`).
constexpr uint32_t NO_RIG = ~0u;

/// No ground of its clip's own (`Rig::plane`): a plane under every part, which none is held under.
constexpr float NO_PLANE = -std::numeric_limits<float>::infinity();

/// A body jointed to a part by the page (`joints.cpp`), or held by a hand's grip (`ragdollGrab.cpp`)
/// — fast, or by a point on another ragdoll's part —: what the body carries, its balance counts; the
/// joint, the part it is on by rank — what holds it —, and the ragdoll whose part it is, by its id's
/// slot (`NO_RIG`: none), read once as it is held; then what it weighs on the body, kg — and of
/// that, the share its holds on the body bore along up over the step before, kg (`felt`: its hands
/// feel a load as it comes onto them) —, and where its centre of mass stands, as the last
/// measure read them (`measureParts`: a body held twice weighs once, at the first); and at the
/// first, its momentum along up as it was read, N·s, the world's drive count then
/// (`World::drives`), and what it had gained along up over the step before that read
/// (`carriedLoad`: none known, none).
struct Carried {
  JPH::BodyID body;
  uint32_t joint = 0;
  int part = -1;
  uint32_t rig = NO_RIG;
  float load = 0, felt = 0;
  JPH::Vec3 at = JPH::Vec3::sZero();
  float rose = 0, gained = 0;
  uint32_t read = 0;
};

/// Another ragdoll's hand gripping a part of a ragdoll (`ragdollGrab.cpp` grip): that ragdoll by its
/// id's slot, and its hand (0 the left, 1 the right).
struct Holder {
  uint32_t rig = NO_RIG;
  int hand = 0;
};

/// The pose the page asks of a part (RAGDOLL_JOINT_POSE, `ragdollJointPose.cpp`): its turn about
/// its joint in the joint's constraint space, asked and as far as it has come; the target the page
/// last sent the part, which its posed one (`RagdollPartState::to`) is carried from; its joint's
/// limits as Jolt holds them (`limitsOf`), set as it is asked and as its limits change; and whether
/// its target is carried off the page's — by its pose, or by a part above it posed —, beside what
/// each pass reads, before the limits.
struct JointPose {
  JPH::Quat asked = JPH::Quat::sIdentity(), now = JPH::Quat::sIdentity();
  JPH::Vec3 to = JPH::Vec3::sZero();
  JPH::Quat toTurn = JPH::Quat::sIdentity();
  bool carried = false;
  JPH::SwingTwistConstraintPart limits;
};

struct Rig;

/**
 * THE PER-STEP CONTROLLER of a ragdoll: before each step it reads the rig — its parts' bodies
 * (`Rig::ragdoll`), the animated targets of the step (`at`, `atTurn`), what the page asks (`muscle`,
 * `hold`, `kinematic`) and the status (`fallen`) — and writes each part's drive: the motor's target
 * turn (`local`) and strength, the hold, and whether it is kinematic. The pose follower
 * (`followPose`, `ragdollDrive.cpp`) is this lot's; a reflex (balance, protect the head, brace, get
 * up) is a controller of its own, set on the rig, which writes the same fields from the parts it
 * reads.
 */
using RagdollController = void (*)(Rig &rig, float dt);

struct Rig {
  JPH::Ref<JPH::RagdollSettings> settings;
  JPH::Ref<JPH::Ragdoll> ragdoll;
  /// The page's id of the ragdoll (slot and generation), its mode (`RagdollMode`) and its status
  /// after the last step (`RagdollStatus`); `RAGDOLL_STATUS_PASSIVE` with no two legs to stand on,
  /// found at the make (`twoLegs`).
  uint32_t id = 0, mode = RAGDOLL_ANIMATED, status = 0, passive = 0;
  /// Steps left to reach the page's last targets, and whether the parts' motion types and motors
  /// are to be set again (a new drive); whether a part's pose still turns toward the one asked
  /// (`easeJointPoses`); whether its targets moved at the last step (`stepTargets`): still since,
  /// each part's `before` stands on its `at`.
  uint32_t left = 0;
  bool redrive = true, posing = false, stepped = false;
  /// Steps whose kinematic parts still move: the one that reaches the targets, then the one that
  /// stops them there.
  uint32_t moving = 0;
  /// Writes of its state since it came to rest; whether it changed in place (made or driven with no
  /// step), and is written once more.
  uint32_t restWrites = 0;
  bool fresh = true;
  /// Its root's height above what its soles stand on at rest (`low`), metres: half of it under
  /// its target is a fall.
  float stand = 0;
  /// The height, in the rest pose's frame, of its parts' lowest point at rest: what its soles
  /// stand on.
  float low = 0;
  std::vector<RagdollPartState> parts;
  RagdollController controller = nullptr;
  /// The channels whose bodies' blows its reflexes answer (RAGDOLL_COLLISION, `collide`;
  /// `ragdollReacts`, read on each strike beside `controller`): all of them as made; and whether a
  /// blow they answer is written for the page (RAGDOLL_COLLISION's `struck`, `noteRagdollHit`) —
  /// in the padding before the flags below: none as made.
  uint64_t struckBy = ~uint64_t(0);
  bool tellsBlows = false;
  /// Read at each step beside `controller`, before its reflexes: whether their holds reach each
  /// part's `aim` rather than the animation's target this step; whether a joint of its has a soft
  /// limit; whether its parts were measured this step (`measureParts`) and its spin read
  /// (`bodySpin`), and whether every one slept then; the damping of the whole body's spin about its
  /// centre of mass, 1/s, past `tumbleAbove` rad/s (RAGDOLL_DRIVE's `RAGDOLL_DAMPING`).
  bool aimed = false, soft = false, measured = false, spun = false, asleep = false;
  float tumble = 0, tumbleAbove = 0;
  /// Its reflexes (`ragdollReflexes.h`).
  Reflexes reflexes;
  /// Its damping (RAGDOLL_DRIVE's `RAGDOLL_DAMPING`): each part's body, 1/s, as last set on it.
  float linearDamping = -1, angularDamping = -1;
  /// Made again where it lay at rest (`lieAtRest`) and not driven since: its first drive wakes none
  /// of its bodies and starts no phase of its reflexes anew.
  bool lies = false;
  /// The bodies the page jointed to its parts (`carryBody`) and its grips carry (`Carried`); the
  /// other ragdolls' hands that grip its parts (`Holder`), each listed as its grip closes and taken
  /// off as it opens: what joins it to other bodies is read with no walk of every ragdoll.
  std::vector<Carried> carried;
  std::vector<Holder> holders;
  /// What fits its behaviours to its body (RAGDOLL_TUNE, `RagdollTune`): lengths in metres.
  float tuned[TUNE_COUNT] = {};
  /// How many of its joints are broken (`ragdollFracture.cpp`), and how many torn off
  /// (`ragdollTear.cpp`).
  uint32_t broken = 0, torn = 0;
  /// The group filter that keeps all its parts apart (RAGDOLL_COLLISION's `self` off, `collide`),
  /// made the first time it is asked (none: as made).
  JPH::Ref<JPH::GroupFilter> apart;
  /// Its parts' poses (`JointPose`, one a part), none until the page asks one.
  std::vector<JointPose> poses;
  /// Its feet's joints' limits as Jolt holds them (`limitsOf`), left, right — none for a leg with
  /// no foot —, set at the make and as its limits change: what a foot laid on a slope is held
  /// within (`fitFoot`).
  JPH::SwingTwistConstraintPart footLimits[2];
  /// Animated and set on its ground (RAGDOLL_DRIVE's `RAGDOLL_GROUNDED`, `groundPose`): how far,
  /// metres, its parts stand over the animation's pose along up, and how fast that comes down
  /// toward what the ground asks, m/s — as a body let down falls: from rest, none while the ground
  /// holds it. Both none while it is not set on its ground (`drive`); made again, those of the one
  /// it goes on from (`goOn`).
  bool grounded = false;
  float lift = 0, sinking = 0;
  /// The height along up of the ground its clip was made on (RAGDOLL_POSE's `ground`): the plane
  /// through its model's origin, where the clip's author stood it. A part the animation holds under
  /// it stands where that author put it: its ground is read from that plane (`groundNeed`). None
  /// (`NO_PLANE`) as made and from a pose that sends none: every part asked on the world's ground
  /// whole.
  float plane = NO_PLANE;
  /// What bears that lift as its ground was last read (`groundNeed`) — the body under the part
  /// that asked the most, none while that asked none —, and the world's static epoch then
  /// (`World::staticEpoch`): its targets still, its ground is read again only once it may have
  /// changed (`groundHolds`).
  JPH::BodyID bearer;
  uint32_t staticEpoch = 0;
};

/// The stiffest a spring of a ragdoll's is driven at over a step of `dt` seconds, Hz: a quarter of
/// the step's rate — stiffer, it would only ring (a muscle's motor, a soft limit).
inline float stiffestHz(float dt) { return 0.25f / dt; }

/// The body's reaction time now, seconds: `body.reaction`, as many times longer as its acts slow
/// it (`Acts::slow`).
inline float reactionOf(const Rig &rig) { return rig.tuned[TUNE_BODY_REACTION] * rig.reflexes.acts.slow; }
/// The share of a `time` seconds long a step of `dt` covers: all of it in a step as long or longer.
inline float stepShare(float time, float dt) { return dt / std::max(time, dt); }
/// The share of the way to what it feels now a step of `dt` brings what the body has come to feel:
/// a reaction behind (`reactionOf`), all of it at once in a step as long.
inline float reactionShare(const Rig &rig, float dt) { return stepShare(reactionOf(rig), dt); }
/// The share of its muscles and holds left to it now: what its acts leave (`Acts::strength`), less
/// what a bullet's wear took and has not given back (`bullet.wear`, `woundLeft`) — the one strength
/// every grip, lift, drag and throw reads, as its drive is weakened by both (`weaken`, `yieldHits`).
inline float strengthOf(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  return r.shot.wounded ? r.acts.strength * (1 - r.shot.worn * woundLeft(rig, r.shot)) : r.acts.strength;
}

/// The radius of the capsule at `c` (a RAGDOLL part's `RAGDOLL_AT_CAPSULE` words), metres: no
/// thinner than a millimetre — its body's shape, and what the reflexes read of it.
float capsuleRadius(const uint32_t *c);
/// The rig whose id slot is `index`, or null.
Rig *rigAt(uint32_t index);
/// `rig`'s id's slot: what `rigAt` finds it by, its parts' collision group.
inline uint32_t rigIndex(const Rig &rig) { return rig.id & INDEX_MASK; }
/// The ragdoll whose part is in slot `index`, or null: a slot no ragdoll's part.
inline Rig *rigOfSlot(uint32_t index) {
  const std::vector<Slot> &slots = world().slots;
  return index < slots.size() && slots[index].part ? rigAt(slots[index].rig) : nullptr;
}
/// The rank of `rig`'s part in slot `slot`, a slot of one of its parts.
inline int rankOfSlot(const Rig &rig, uint32_t slot) {
  int rank = 0;
  while (rig.parts[size_t(rank)].slot != slot) ++rank;
  return rank;
}
/// Sets each part's drive for a step of `dt` seconds from the page's targets and asks: the pose
/// follower, the default controller (`RagdollController`).
void followPose(Rig &rig, float dt);
/// Applies the rig's drive for a step of `dt` seconds: motion types, motors, holds, kinematic moves.
void applyDrive(Rig &rig, float dt);
/// Makes simulated at once the parts of `rig` its drive lets go of — every one limp, those the
/// animation does not move active —, as the next step would (`applyDrive`): a hit, a push or a
/// bullet sent with the drive moves them, where a kinematic body takes none. Each keeps the speed
/// its last kinematic step gave it only as far as its animation goes on moving it: no faster than
/// its targets' next step, none where they stand still; all of it, sent no targets since that
/// step (`ragdollDrive.cpp` keepAnimationSpeed). Each is woken; with `all`, every part is — a
/// shot's reactions drive the whole body from this step on.
void freeParts(Rig &rig, bool all);
/// Sets the limits of `part`'s joint on its live constraint: its own, each opened `give` radians,
/// its frames and its cone's middle kept.
void setLimits(RagdollPartState &part, float give);
/// Reads what `rig`'s joints held over the last step, of `dt` seconds, in one walk
/// (`ragdollFracture.cpp`): breaks each whose limits held more than its bone stands, then tears off
/// the one most past what its flesh stands (`tearPart`); with neither `fracture.strength` nor
/// `tear.strength`, nothing is read.
void strainJoints(Rig &rig, float dt);
/// Tears `rig`'s part `at` off for good, with all that hangs from it (`ragdollTear.cpp`): its joint
/// off, loose, of no mass to the reflexes, broken no more, meeting the body (`meetTorn`), and the
/// limbs they were of lost.
void tearPart(Rig &rig, size_t at);
/// Lets every part of `rig` torn off meet every part still on it, in each group filter of its own —
/// as made and all apart (`collide`'s `self` off) —: torn off, a limb meets its body as any other
/// body does; the parts of a limb torn off together stay as they were made. None torn, nothing.
void meetTorn(const Rig &rig);
/// Takes `rig`'s `fracture` tuning as it now stands: each broken joint open by its `give`; with no
/// `strength`, every one whole again — its limits its own, its muscles the page's. With no
/// `tear.strength`, the pull its joints' flesh held is forgotten.
void tuneBreaks(Rig &rig);
/// Moves the rig's targets one step on (`at` toward `to`, `before` where it stood), the steps left
/// counted down.
void stepTargets(Rig &rig);
/// How far, metres, `rig`'s pose must rise as one along up to stand clear of the ground under each
/// part where the animation holds it this step (`at`, `atTurn`), each read on its clip's own ground
/// (`Rig::plane`) — its capsule raised by how deep the animation holds it under that ground, none
/// over it —: the world's ground asks of a part only what lies over its clip's; but a part held
/// under that ground is read whole as well against a moving body about it that does not give way —
/// a car's bonnet, a heavy crate —, which its capsule must stand clear of. Read from where its
/// body stood at the step before, raised as much, or, `put` on its pose at once (`placeAll`), from
/// its target; what bears it there kept (`Rig::bearer`), and the world's static epoch then
/// (`groundHolds`) (`ragdollGrounded.cpp`).
float groundNeed(Rig &rig, bool put);
/// Whether `rig`'s ground stands as it was last read: one not set on its ground has none to read;
/// set on it, raised or not, what bears it (`Rig::bearer`) is there still and at rest — static, or
/// asleep —, nothing that stands still changed since, and within the box its bodies fill — each
/// also raised as its ground is read (`groundNeed`), from a centimetre over them down to where the
/// animation holds them —, of what a sweep of one of its parts reads, no body was added since the
/// ragdolls were last driven and no kinematic one not its own moves (`ragdollGrounded.cpp`). Its
/// sweeps start higher, but what comes into that band alone lies over every part, higher than any
/// ground under it sets it: none of its ground. Asked at each step its targets stand still (`idle`)
/// — at any other its ground is read —: a body added within its reach is read before the world
/// next steps.
bool groundHolds(const Rig &rig);
/// Sets `rig`'s lift (`Rig::lift`) for a step of `dt` seconds onto what its ground asks
/// (`groundNeed`) — kept where that asks no more nor less than its sweep can tell: the ground it
/// stands on —, its parts put up as it rises and moving as it falls, then stopped (`Rig::moving`).
void groundPose(Rig &rig, float dt);

// A part's pose asked by the page (`ragdollJointPose.cpp`); a rig with none runs none of it.
/// Takes the RAGDOLL_JOINT_POSE at `w` for `rig`, turned to over the next steps; false for a part
/// the ragdoll lacks.
bool setJointPose(Rig &rig, const uint32_t *w);
/// The page's targets just written into `rig`'s parts (RAGDOLL_POSE) kept as its animation's, its
/// parts posed on them.
void takeJointPoseTargets(Rig &rig);
/// Starts the pose of `rig`'s part `i` anew from none: a part the animation took or gave back turns
/// to its pose from where it stands rather than leaps there — that part alone.
void restartJointPose(Rig &rig, size_t i);
/// Turns each pose of `rig` toward the one asked over a step of `dt`, at `pose.speed` at most, its
/// targets posed anew; every one let go of and turned back, the rig holds none.
void easeJointPoses(Rig &rig, float dt);
/// `part`'s own joint limits as Jolt holds its joint (`ClampSwingTwist`'s), in `limits`.
void limitsOf(const RagdollPartState &part, JPH::SwingTwistConstraintPart &limits);
/// `turn`, `part`'s on its parent part, held within its joint's `limits` (`limitsOf`) about the
/// joint's own axes: its swing within its cone, its twist within its range.
JPH::Quat withinLimits(const RagdollPartState &part, const JPH::SwingTwistConstraintPart &limits, JPH::Quat turn);
/// Every rig made, by its id's slot; one with no `ragdoll` is free.
std::vector<Rig> &allRigs();

// What a ragdoll has apart from its drive (`ragdollPassive.cpp`).
/// Sets `rig`'s damping from the four floats at `w` (`RAGDOLL_DAMPING`), each part's body's when
/// it changed.
void setDamping(Rig &rig, const uint32_t *w);
/// Whether `rig` has a soft limit or a tumble's damping to apply while it moves.
inline bool hasPassive(const Rig &rig) { return rig.soft || rig.tumble > 0; }
/// Applies `rig`'s soft limits and its tumble's damping for a step of `dt` seconds.
void applyPassive(Rig &rig, float dt);

}  // namespace trillion
