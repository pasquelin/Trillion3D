// A ragdoll as the module holds it (`ragdoll.cpp`, `ragdollDrive.cpp`): Jolt's own ragdoll — its
// parts' bodies, one swing-twist constraint a joint, the collision group that keeps a part off its
// parent (`JPH::RagdollSettings`) — over the page's body slots, the animated targets the page sent,
// and each step's drive. Word layouts: `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#pragma once

#include "binding.h"

#include <Jolt/Physics/Ragdoll/Ragdoll.h>

#include <vector>

namespace trillion {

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
  /// This step's drive, the controller's: the motor's target turn of the part in its parent part's
  /// frame, its strength, the hold, and whether the part is moved by the animation.
  JPH::Quat local = JPH::Quat::sIdentity();
  float driveMuscle = 0, driveHold = 0;
  bool driveKinematic = true;
  /// The torque, N·m, its subtree's weight makes about its joint held out straight: what its
  /// muscle's strength is a multiple of (`ragdollDrive.cpp`).
  float load = 0;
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
  /// Its root's height above its lowest part at rest, metres: half of it under its target is a fall.
  float stand = 0;
  std::vector<RagdollPartState> parts;
  RagdollController controller = nullptr;
};

/// The rig whose id slot is `index`, or null.
Rig *rigAt(uint32_t index);
/// Sets each part's drive for a step of `dt` seconds from the page's targets and asks: the pose
/// follower, the default controller (`RagdollController`).
void followPose(Rig &rig, float dt);
/// Applies the rig's drive for a step of `dt` seconds: motion types, motors, holds, kinematic moves.
void applyDrive(Rig &rig, float dt);
/// Moves the rig's targets one step on (`at` toward `to`, `before` where it stood), the steps left
/// counted down.
void stepTargets(Rig &rig);

}  // namespace trillion
