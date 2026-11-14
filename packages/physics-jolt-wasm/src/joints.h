// What the joint files share: a joint end's frame (the kinds and motor modes of the JOINT command
// are layout.h's), every kind's settings (`jointSettings.cpp`), motors and pull (`jointMotors.cpp`).
#pragma once

#include <Jolt/Jolt.h>

#include <Jolt/Physics/Body/BodyID.h>
#include <Jolt/Physics/Constraints/MotorSettings.h>
#include <Jolt/Physics/Constraints/TwoBodyConstraint.h>

namespace JPH {
class PathConstraint;
}

#include "layout.h"

#include <cstdint>

namespace trillion {

/// A joint end's `point, axis, normal`, in its body's centre-of-mass frame (the world's for none).
struct Frame {
  JPH::Vec3 point, axis, normal;
};

/// How Jolt makes a gear or a rack and pinion. `aFirst`: the page's `a` is Jolt's first body — a
/// rack and pinion's pinion always, a gear's `a` when only 1 / ratio is a whole number. `inPhase`:
/// Jolt's position correction holds the teeth in phase, reading the wheels' hinges — it wraps each
/// hinge's angle to one turn, so it needs the second body's turns per turn of the first to be a
/// whole number (a rack's slide never wraps).
struct GearOrder {
  bool aFirst = false, inPhase = false;
};
GearOrder gearOrder(uint32_t kind, const uint32_t *extra, uint32_t count);
/// A joint end's frame from the JOINT words at `w` for the body `engine` names (`jointSettings.cpp`).
Frame frameOf(const uint32_t *w, uint32_t engine);
/// The body a joint end names, or the world when it names none (`BodyID()`); false when the slot
/// holds no body (refused, or removed since): the joint is not made.
bool bodyOf(uint32_t engine, JPH::BodyID &id);
/// Whether a joint that keeps its two bodies apart (JOINT's `apart`) holds `a` off `b`: it joins
/// them, or one of them to a part of the ragdoll the other is a part of — the whole skeleton passes
/// through what is so hung from it. The two never collide (`contacts.cpp`). Read during the step,
/// from any thread; a body with no such joint is answered at once.
bool jointedApart(const JPH::Body &a, const JPH::Body &b);
/// Whether a joint the page made holds the body in `slot` (an index of `World::slots`), to another
/// body or to the world.
bool jointHolds(uint32_t slot);
/// Whether a joint the page made holds the body in `slot` at a point (`jointHolds.cpp` atAPoint) to
/// what the solve never moves: the world, or a static or kinematic body — a ragdoll's part so held
/// is where its joints are closed from after the step (`ragdollHeld.cpp`).
bool heldStill(uint32_t slot);
/// Holds off each joint the page made on the body in `slot` while a ragdoll the level of detail
/// paused is at either end — enabled, Jolt would wake that end through it, and the ragdoll would
/// fall with nothing to drive it —, a body it hangs from such a part paused with it; takes the
/// others up again. Read at each ragdoll's drive: a joint whose state stands is left as it is.
void pauseJointsOn(uint32_t slot);
/// The priority Jolt solves a joint on a ragdoll's part by — one the page made, a hand's grip —:
/// above the ragdoll's own joints, which Jolt ranks from 0 at a leaf up to the root
/// (`RagdollSettings::CalculateConstraintPriorities`) and solves lowest first. Solved after them,
/// it holds the most exactly — cuffs stay closed, what a hand holds stays in it —, what is left
/// over spread through the ragdoll's joints.
constexpr uint32_t HOLD_PRIORITY = 1u << 16;
/// The position steps Jolt solves the island of such a joint in, at least. Jolt holds a distance
/// limit only once its ends stand past it at a step's start, so a jerk opens it within the step;
/// each position step takes back Baumgarte's 0.2 of what is left: 2, Jolt's own, leave 64 % of
/// it, 10 leave 11 % — as Unreal's ragdolls, solved over 6 position iterations, project what is
/// left. Only an island holding one solves them.
constexpr uint32_t HOLD_POSITION_STEPS = 10;

/// The settings of joint kind `kind` (`jointSettings.cpp`) between the page's `b` frame `f1` and
/// its `a` frame `f2` (a gear or a rack swaps them when `order.aFirst`). `v` is `min, max,
/// frequency, damping`; `extra` the kind's own words (layout.ts JOINT), `count` of them; `anchor1`
/// the second body's anchor in the first body's frame, where a path starts. Null when the words do
/// not make one (a path of one point).
JPH::Ref<JPH::TwoBodyConstraintSettings> jointSettings(uint32_t kind, const Frame &f1, const Frame &f2,
                                                       const uint32_t *v, const uint32_t *extra, uint32_t count,
                                                       JPH::Vec3 anchor1, GearOrder order);
/// Drives a hinge (radians), a slider (metres), a swing-twist, a six-DOF's `axis` (0 to 5) or a
/// path by its motor in `mode` (layout.h MotorMode), with at most `maxForce` (N·m or N; 0 is no
/// bound), and wakes it (`jointMotors.cpp`); a kind without one is left as it is.
void driveJoint(JPH::TwoBodyConstraint *constraint, uint32_t kind, uint32_t mode, float target, float maxForce,
                uint32_t axis);
/// Gives a gear its wheels' hinges and a rack and pinion its pinion's hinge and rack's slider, in
/// Jolt's body order (null when one is missing): Jolt's position correction reads their angle and
/// slide to hold the teeth in phase.
void linkGear(JPH::Constraint *constraint, uint32_t kind, const JPH::Constraint *first, const JPH::Constraint *second);
/// The impulse a joint gave its bodies in the last step: linear (N·s), angular for a gear or a
/// rack (N·m·s), the pull its break force is measured against.
float jointPull(JPH::Constraint *constraint, uint32_t kind);
/// The angular impulse the joint last step held against a turn, N·m·s: what its break torque bounds
/// (`jointPull`'s counterpart for rotation); 0 for a joint with no rotation to hold.
float jointTwist(JPH::Constraint *constraint, uint32_t kind);
/// The path joint the world holds for Jolt's `made` path (`keptPath.cpp`): its bend does no work.
JPH::Ref<JPH::TwoBodyConstraint> keptPath(JPH::TwoBodyConstraint *made, const JPH::TwoBodyConstraintSettings &settings);
/// Jolt's path joint a `keptPath` solves by, for its motor and its pull.
JPH::PathConstraint &pathOf(JPH::Constraint *constraint);

}  // namespace trillion
