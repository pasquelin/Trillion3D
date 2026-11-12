// THE ACTS OF A RAGDOLL (RAGDOLL_ACT, `Ragdoll.act`): what a page asks of a body beyond its
// reflexes — to lean, crouch, curl up, pedal, shiver; a force, a pull, a blast on it; a limb it
// spares, its strength ebbing —, each by its weight, eased in and out over `body.ease`, several at
// once, its numbers the body's own tuning (`RAGDOLL_TUNING`). Deterministic; a ragdoll asked none
// runs none of it (`Acts::live` 0).
//
// HOW AN ACT REACHES THE BODY, through the reflexes' frame (`reflexControl`):
//  - `actsBegin`, before the phase: each act's time and level moved on, then what the acts ask of
//    the stance this step — where its weight leans (`Acts::lean`, added to the balance's
//    reference), how its trunk bends (`Acts::bend`), how far it crouches and folds
//    (`Reflexes::crouch`, `fold`), a guard it raises (`Acts::guard`) —, what they take of its
//    muscles (`Acts::strength`, a limb's own) and of its quickness (`Acts::slow`), and the balance
//    they end: curled up, seized, its muscles gone, it falls.
//  - `poseActs`, as the phase poses the head and the arms — aimed standing, loose falling or
//    lying —: the arms circling or beating, the curl, the legs pedalling, the head hanging.
//  - `actsEnd`, the drive set: each joint's tremble, the muscles' share left, then the forces.
//
// THE LAWS (w an act's weight times its level, up against gravity, M the body's mass, W = M·g₀
// its weight under standard gravity):
//  1. LEAN: the balance's reference goes `lean.reach`·w the act's way — toward a point or a body,
//     along a way, or a way of its own, a new one each `lean.period` —, no further than its feet
//     hold (`ragdollBalance.cpp`), its trunk bent `lean.bend`·w that way; by the HIPS, bent the
//     other way: the hips go, the trunk stays over the feet; FORCED, its trunk is pushed
//     `lean.force`·w·W that way, which its ankles and hips hold or its steps follow — drawn
//     along, however many (`Acts::drawn`): `step.most` bounds a stumble's steps alone.
//  2. CROUCH: the pelvis `crouch.depth`·w lower, the trunk folded `crouch.fold`·w.
//  3. CURL, off its feet (standing, it lets itself down): spine, neck, hips and knees folded by
//     `curl`'s angles from the animation's pose, the hands at the chest or, by its value, about
//     the knees. PEDAL: each hip and knee swung through `pedal.hip` and `pedal.knee` at
//     `pedal.rate`, the legs a half turn apart. CIRCLE: each free arm about the shoulders' axis at
//     `circle.rate` (`ragdollWindmill.cpp`'s circle), whatever the body does.
//  4. SHIVER and SPASM: each joint's target turned `angle`·sin(rate_k·t + φ_k) about its bending
//     axis, its muscle raised; seized, its back arches and it falls where it stands. FLAIL: each
//     hand from one place on its own body to the next, a beat each, the body driven about on its
//     feet by `flail.run`·W a way of its own, and rolled about its length once it lies. SWAY: its
//     weight wandering `sway.reach`, its head hanging, its arms slack, its answers slow.
//  5. FLINCH: the head's guard raised toward what comes (`ragdollBrace.cpp`'s guard), the trunk
//     bent away, ducked, for `flinch.time`. DODGE: thrown the way asked at `dodge.speed` over
//     `dodge.push` by all but its planted soles — its steps catch it —, bent that way and ducked.
//     STRIKE: its free hands — one, with a side asked — thrown at a point, or as far as the arm
//     reaches along a way, the arm's muscle `strike.tone`, its weight `strike.lean` behind the
//     blow, out and back within `strike.time`.
//  6. FORCE: value·w·W on a part — the chest with none asked — along a way or toward a point.
//     YANK, DRAG, LIFT: a rope from the part — tied where one is put on a limb: the wrist of a
//     hand or a forearm, the ankle of a foot or a calf, else the part's centre — to its point —
//     or far along its way; a lift given neither, `pull.lift` straight up —, reeled in at the
//     act's speed, a soft distance joint solved with the body's own, told while it holds
//     (`RAGDOLL_STATUS_PULLED`: a yank's until `pull.time` is over, another's until it is let go): it pulls no harder than `pull.force`·w·W — past it the reel
//     waits —, a yank for `pull.time`, the pulled limb giving; dragged, its steps follow as a
//     forced lean's. Lifted off its feet it hangs (`RAGDOLL_STATUS_HANGING`), neither landed nor
//     braced, the lifted limb's holds let go — its rope carries it, not the stance —; a lift at
//     no speed is a rope of the length it is made at: its part pinned there.
//     With its TWIN (`ACT_FLAG_TWIN`) a force or a pull is on the same part of the other side
//     too, each by a rope of its own: both wrists, both ankles.
//     LEANING INTO A PUSH: what a force or a stream holds on it, F across up, moves a pendulum
//     as a centre a/ω² further along it would (c̈ = ω²·(c − p) + a, a = F/M): the balance reads
//     its capture point there (`Acts::push`, `ragdollBalance.cpp`), so its weight comes to rest
//     a/ω² against the push, the ground's force back under its feet — a body leaning into the
//     wind —, a reaction after the push began (`body.reaction`), no further than `lean.into`:
//     past it the push carries it, and it steps.
//  7. BLAST: each part pushed away from the point, with `blast.lift` of it up, at
//     value / (1 + (d / `blast.reach`)²), most of its muscle gone for `blast.stun`, the head
//     guarded. STREAM: each part pushed ½·ρ·A·|u − v|·(u − v), A its capsule's side, u the
//     stream, ρ `stream.density`, never past the stream's own speed in a step.
//  8. WEIGHTLESS: each part's gravity scaled by 1 − w; at half and past, it floats
//     (`RAGDOLL_STATUS_FLOATING`): no balance, no landing, its limbs in the posture nothing weighs
//     on. RECOIL: the kick on what a hand fires — its weapon at the muzzle, else the hand —, back
//     along the line of fire with `recoil.climb` of it up, the arm giving: an aiming arm's wrist
//     is drawn back toward its shoulder (`Acts::kick`) by `recoil.give` of half what the kick
//     would move the arm and what it holds, alone, over `recoil.time`, the arm and its line
//     raised about the shoulder by `recoil.climb` of that, and comes back over that time.
//     AFLOAT: each part under the water's surface — level across up through the act's point —
//     borne up by the act's value of its weight, by the share of it under, and slowed as still
//     water of `water.density` slows it (the stream's law); more than half its mass under, it
//     floats as the weightless does. GUARD: a flinch's guard held, no bend, no duck. CLUTCH: its
//     free hands at the front of a part of its own — its chest with none —, as a hand goes to a
//     wound (`ragdollShot.cpp` reachWound).
//  9. HEALTH (its value, 1 whole), FATIGUE (worn out over its value, seconds), INJURED ARM and LEG,
//     GIVE WAY (every muscle gone over its value, seconds: knocked out, it falls and neither braces
//     nor writhes): shares of the muscles and holds, a slower reaction, a stance sagging. AVOID:
//     a reaching wrist's goal kept `avoid.margin` and its hand's length out of the trunk's and
//     the head's capsules (`ragdollArms.h` wristFrom). FRICTION: each part's friction scaled by
//     its value.
//
// A limp body takes the acts' poses as it takes its fall's reflexes — curled up where it lies,
// trembling, afloat —; one whose muscles are gone (`Acts::out`) takes none.
#pragma once

#include "layout.h"

#include <Jolt/Jolt.h>

#include <Jolt/Math/Vec3.h>
#include <Jolt/Physics/Body/BodyID.h>
#include <Jolt/Physics/Constraints/TwoBodyConstraint.h>

#include <cstdint>

namespace trillion {

struct Rig;
struct Arm;
enum class Pose : uint8_t;

/// One act as asked (RAGDOLL_ACT) and how far it has come.
struct Act {
  /// Its flags (`RagdollActFlag`: `ACT_FLAG_ON` while asked), the body it is about (invalid:
  /// none), the part it is on (-1: none), its way or its point, its weight and its own value.
  uint32_t flags = 0;
  JPH::BodyID body;
  int part = -1;
  JPH::Vec3 at = JPH::Vec3::sZero();
  float weight = 0, value = 0;
  /// How far it has come on, from 0 to 1, and the seconds since it was asked.
  float level = 0, time = 0;
  /// Its own: the way a lean goes at this step; how far round a circling or a pedalling has come,
  /// radians; what the parts' weight or friction was last set to; how far a kick draws each
  /// hand's wrist back at its most, metres (left, right).
  JPH::Vec3 kept = JPH::Vec3::sZero();
};

/// The ropes the pulls reel in (`ragdollActs.cpp`): a yank's, a drag's, a lift's, each its part's
/// then its twin's.
constexpr int ROPES = 6;

/// What a ragdoll is asked to do, and what it asks of this step.
struct Acts {
  Act all[ACT_COUNT];
  /// A bit an act asked or still easing out (`1 << RagdollAct`); 0: nothing runs.
  uint32_t live = 0;
  /// Whether an act's level changed at this step: it is not at rest.
  bool easing = false;
  /// What they ask of the stance: how far its weight leans across up, metres; its trunk's bend,
  /// its axis times its angle in the world; how much of a guard it raises, from 0 to 1.
  JPH::Vec3 lean = JPH::Vec3::sZero(), bend = JPH::Vec3::sZero();
  float guard = 0;
  /// The share of its muscles and holds left, and each arm's and each leg's own (left, right);
  /// how many times slower it reacts; how far a reaching hand keeps out of its body, metres (0:
  /// not at all); the share of gravity that weighs on it.
  float strength = 1, arm[2] = {1, 1}, leg[2] = {1, 1}, slow = 1, avoid = 0, weigh = 1;
  /// Whether its muscles are gone (nothing poses it), it floats, a pull bears it off its feet, and
  /// what moves it draws it along: its steps follow, however many (`step.most` bounds a stumble's).
  bool out = false, floats = false, borne = false, drawn = false;
  /// What pushes it steadily, across up, m/s² — the forces its acts hold on it over its mass —, as
  /// the body has come to feel it: a reaction behind (`body.reaction`). Its balance leans into it.
  JPH::Vec3 push = JPH::Vec3::sZero();
  /// How far what each hand fires draws its aiming wrist back at this step, metres (left, right).
  float kick[2] = {0, 0};
  /// The pulls' ropes, and how long each is, metres.
  JPH::Ref<JPH::TwoBodyConstraint> rope[ROPES];
  float ropeLength[ROPES] = {0, 0, 0, 0, 0, 0};
};

/// Takes the RAGDOLL_ACT at `w` for `rig`: asked, asked anew, or let go of; false for an act the
/// table lacks or a part the ragdoll lacks.
bool setAct(Rig &rig, const uint32_t *w);
/// Whether an act keeps `rig` moving: its reflexes are not at rest.
bool actsMove(const Rig &rig);
/// Moves each act of `rig` on by a step of `dt` and sets what they ask of this step.
void actsBegin(Rig &rig, float dt);
/// Poses what the acts ask of the head, the arms and — off its feet — the legs, as `pose`.
void poseActs(Rig &rig, Pose pose);
/// The acts on the drive set for this step: the joints' tremble, the muscles' share, the forces.
void actsEnd(Rig &rig, float dt);
/// A weightless body's step in place of its phase: no balance, no landing.
void floatBody(Rig &rig);
/// The status bits the acts tell (`RAGDOLL_STATUS_ACTING`, `FLOATING`, `HANGING`).
uint32_t actStatus(const Rig &rig);
/// Lets go of every act of `rig` at once, its ropes taken out: the ragdoll leaves the world.
void dropActs(Rig &rig);
/// `goal`, where `arm`'s hand is asked to reach, kept `Acts::avoid` out of the trunk's and the
/// head's capsules as `pose` reads them.
JPH::Vec3 clearOfBody(const Rig &rig, const Arm &arm, JPH::Vec3 goal, Pose pose);

}  // namespace trillion
