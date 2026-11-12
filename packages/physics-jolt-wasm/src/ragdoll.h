// A ragdoll as the module holds it (`ragdoll.cpp`, `ragdollDrive.cpp`): Jolt's own ragdoll — its
// parts' bodies, one swing-twist constraint a joint, the collision group that keeps a part off its
// parent (`JPH::RagdollSettings`) — over the page's body slots, the animated targets the page sent,
// and each step's drive. Word layouts: `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#pragma once

#include "binding.h"
#include "ragdollReflexes.h"

#include <Jolt/Physics/Constraints/SwingTwistConstraint.h>
#include <Jolt/Physics/Ragdoll/Ragdoll.h>

#include <vector>

namespace trillion {

/// The torque a muscle of strength 1 gives at most (`ragdollDrive.cpp`), in multiples of its load
/// (`RagdollPartState::load`): it holds its limb out against three times its weight.
constexpr float MUSCLE_LOADS = 3.0f;

/// One part of a ragdoll: its body slot, its target in the world, what the page asks of it and
/// what this step drives it by.
struct RagdollPartState {
  uint32_t slot = 0;
  int parent = -1;
  /// The target the page sent last (`to`), the one of this step (`at`), reached evenly over the
  /// steps the page gave it (`Rig::left`), and the one of the step before (`before`): the target
  /// moves by their difference over a step.
  JPH::Vec3 to = JPH::Vec3::sZero(), at = JPH::Vec3::sZero(), before = JPH::Vec3::sZero();
  JPH::Quat toTurn = JPH::Quat::sIdentity(), atTurn = JPH::Quat::sIdentity(),
            beforeTurn = JPH::Quat::sIdentity();
  /// What the page asks (RAGDOLL_DRIVE): the joint motor's strength, the hold in the world (0 to
  /// 1), and whether the animation moves it.
  float muscle = 0, hold = 0;
  bool kinematic = true;
  /// Whether its joint is broken (`ragdollFracture.cpp`), and whether it hangs loose — it, or a
  /// part it hangs from, broken —: its `muscle` and `hold` none until it is whole again, whatever
  /// the page asks (`askMuscle`, `askHold`, kept for then).
  bool broken = false, loose = false;
  float askMuscle = 0, askHold = 0;
  /// The torque its joint's limits hold, N·m, evened over `fracture.time`: what breaks it.
  float strain = 0;
  /// This step's drive, the controller's: the motor's target turn of the part in its parent part's
  /// frame, its strength, the hold, and whether the part is moved by the animation.
  JPH::Quat local = JPH::Quat::sIdentity();
  float driveMuscle = 0, driveHold = 0;
  bool driveKinematic = true;
  /// The motion type its body was last given (`applyDrive`, a shot's `freeParts`): dynamic as made.
  JPH::EMotionType motion = JPH::EMotionType::Dynamic;
  /// The torque, N·m, its subtree's weight makes about its joint held out straight: what its
  /// muscle's strength is a multiple of (`ragdollDrive.cpp`).
  float load = 0;
  /// What the reflexes read of it (`ragdollReflexes.cpp`), fixed at the make: its role
  /// (`RagdollRole`) and side (-1 left, 1 right), its mass (evened) and radius; in its own frame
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
  /// How much a hit makes it yield, fading (`stagger.time`); its turn in its parent's in the pose it
  /// lies in (`ragdollLying.cpp`).
  float yield = 0;
  JPH::Quat lie = JPH::Quat::sIdentity();
  /// Its joint to its parent (null for the root), its limits — the swing's half cones about the
  /// joint's normal axis and about its plane axis, the twist's range, radians, and the sines of
  /// half of each half cone, the axes of the swing's ellipse — and its soft limit
  /// (`ragdollPassive.cpp`): how far before a limit its spring begins (0: none), the spring's
  /// rate, rad/s, and its damping ratio.
  JPH::SwingTwistConstraint *constraint = nullptr;
  float aboutNormal = 0, aboutPlane = 0, twistMin = 0, twistMax = 0, sineNormal = 0, sinePlane = 0;
  float softMargin = 0, softOmega = 0, softDamping = 0;
};

/// The angle below which Jolt holds a joint's cone or twist locked (its `cLockedAngle`): a locked
/// axis has no range to be soft in.
constexpr float LOCKED_ANGLE = JPH::DegreesToRadians(0.5f);

/// A body jointed to a part by the page (`joints.cpp`): what the body carries, its balance counts.
struct Carried {
  JPH::BodyID body;
  uint32_t joint = 0;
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
  /// after the last step (`RagdollStatus`).
  uint32_t id = 0, mode = RAGDOLL_ANIMATED, status = 0;
  /// Steps left to reach the page's last targets, and whether the parts' motion types and motors
  /// are to be set again (a new drive).
  uint32_t left = 0;
  bool redrive = true;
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
  /// Its reflexes (`ragdollReflexes.h`), and whether their holds reach each part's `aim` rather
  /// than the animation's target this step.
  Reflexes reflexes;
  bool aimed = false;
  /// Its damping (RAGDOLL_DRIVE's `RAGDOLL_DAMPING`): each part's body, 1/s, as last set on it;
  /// the whole body's spin about its centre of mass, 1/s, past `tumbleAbove` rad/s.
  float linearDamping = -1, angularDamping = -1, tumble = 0, tumbleAbove = 0;
  /// Whether a joint of its has a soft limit; whether its parts were measured this step
  /// (`measureParts`) and its spin read (`bodySpin`), and whether every one slept then.
  bool soft = false, measured = false, spun = false, asleep = false;
  /// Made again where it lay at rest (`lieAtRest`) and not driven since: its first drive wakes none
  /// of its bodies and starts no phase of its reflexes anew.
  bool lies = false;
  /// The bodies the page jointed to its parts (`carryBody`).
  std::vector<Carried> carried;
  /// What fits its behaviours to its body (RAGDOLL_TUNE, `RagdollTune`): lengths in metres.
  float tuned[TUNE_COUNT] = {};
  /// How many of its joints are broken (`ragdollFracture.cpp`).
  uint32_t broken = 0;
};

/// The body's reaction time now, seconds: `body.reaction`, as many times longer as its acts slow
/// it (`Acts::slow`).
inline float reactionOf(const Rig &rig) { return rig.tuned[TUNE_BODY_REACTION] * rig.reflexes.acts.slow; }

/// The rig whose id slot is `index`, or null.
Rig *rigAt(uint32_t index);
/// Sets each part's drive for a step of `dt` seconds from the page's targets and asks: the pose
/// follower, the default controller (`RagdollController`).
void followPose(Rig &rig, float dt);
/// Applies the rig's drive for a step of `dt` seconds: motion types, motors, holds, kinematic moves.
void applyDrive(Rig &rig, float dt);
/// Sets the limits of `part`'s joint on its live constraint: its own, each opened `give` radians,
/// its frames and its cone's middle kept.
void setLimits(RagdollPartState &part, float give);
/// Breaks each joint of `rig` whose limits held more than its bone stands over the last step, of
/// `dt` seconds (`ragdollFracture.cpp`); with no `fracture.strength`, nothing is read.
void breakParts(Rig &rig, float dt);
/// Takes `rig`'s `fracture` tuning as it now stands: each broken joint open by its `give`; with no
/// `strength`, every one whole again — its limits its own, its muscles the page's.
void tuneBreaks(Rig &rig);
/// Moves the rig's targets one step on (`at` toward `to`, `before` where it stood), the steps left
/// counted down.
void stepTargets(Rig &rig);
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
