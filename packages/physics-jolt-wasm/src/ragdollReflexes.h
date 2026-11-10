// THE REFLEXES OF A RAGDOLL — a body that reacts as it falls instead of flopping, as NaturalMotion's
// Euphoria does — run as its controller (`RagdollController`, `ragdoll.h`) in every fixed step,
// before the bodies move: one phase at a time, each reflex a strength from 0 to 1, several blended.
// Unreal has no such thing; its PhysicalAnimation component is the drive they write into
// (`ragdollDrive.cpp`). Every value below is declared, or derived from the rig: its masses, its
// legs' and arms' lengths, its pendulum's height. Deterministic: the same commands and step give
// the same drive, bit for bit; nothing allocates past the make.
//
// CONTROL LAWS (c the centre of mass, v its velocity, g gravity, up against it, flat() the part of
// a vector across up, h the centre's height over the feet, ω = √(|g| / h)):
//
// 1. BALANCE (`ragdollBalance.cpp`), standing on simulated legs. The linear inverted pendulum and
//    its capture point (Pratt, Hof): ξ = flat(c) + flat(v) / ω. The ankles put the centre of
//    pressure at p = ξ + (ξ − r), r the animation's centre where the feet stand, held within the
//    support polygon of the planted feet (their footprints' hull, padded by their radius), and
//    the hips `HIP_REACH`·balance past it; the ground then pushes the centre by
//    a = ω²·(flat(c) − p), through a sole on it alone, which drives ξ to r at the rate ω. The
//    animated pose is held around the real centre of mass — its parts' world holds aimed there
//    carry their weight and keep its shape but give the centre no horizontal force —, the legs
//    reach their planted ankles by two-bone IK (knees bending as the animation's), the pelvis
//    lowered when they cannot; the hip strategy bends the trunk away from the fall by the share of
//    the hips' reach it uses. A STEP (`ragdollStep.cpp`): when ξ leaves the padded polygon by more
//    than the hips' reach, a sole down, the leg on its side (else the one behind) swings its ankle
//    to ξ plus its own place under the animated pose, in 0.9/ω seconds, lifted `STEP_LIFT` of the
//    leg, its target following ξ for the first `STEP_RETARGET` of the swing; a step longer than
//    `STEP_REACH`·balance legs, `MAX_STEPS` steps in a row, no foot down for `UNSUPPORTED_TIME`, a
//    step on its way or not, the trunk tilted past 60° or the pelvis dropped `DROP_LOST` of a leg
//    lose the balance: the holds let go and the body falls. So does a fall the balance never saw
//    — off, or on legs the animation moves —: the root dropped below half its standing height
//    (`RAGDOLL_STATUS_FALLEN`).
// 2. BRACE (`ragdollBrace.cpp`), falling: the impact is predicted from the chest's ballistic path,
//    c(t) = c + v·t + g·t²/2 over `PREDICT_TIME`, cast through the scene in `PREDICT_CHORDS` chords
//    against what the ragdoll collides with; each hand reaches the impact point beside its shoulder,
//    led along the fall by the chest's height times the horizontal share of its velocity (where a
//    toppling body lands), by two-bone IK at most `BRACE_REACH` of its arm, elbows out and back,
//    the shoulders' muscle `BRACE_ARM`·brace, the elbows' `BRACE_ELBOW`, softened to `ELBOW_SOFT`
//    once a hand touches or the impact is `BRACE_SOON` away, so they give and absorb it; once one
//    touches, each hand is pressed onto the ground where it stands, never reaching on for an impact
//    re-predicted ahead of the chest, out of its reach — there when the chest lands; every
//    part is simulated, at the fall's tone (`FALL_TONE` active, none limp).
// 3. PROTECT HEAD (`ragdollBrace.cpp`): when the head's own predicted impact comes first (within
//    `HEAD_FIRST_SLACK` of the chest's, before `PROTECT_TIME`), or a hit lands on the head or neck,
//    the hands go beside the head on its impact side (`GUARD_AHEAD` past it), elbows out, blended
//    with the brace by protectHead, and the chin drops `CHIN` radians toward the chest.
// 4. WRITHE, then RELAX (`ragdollLying.cpp`): lying — fallen and slower than `LAND_SPEED` —, each
//    joint's target is its turn as it lay, θ(t) = `WRITHE_ANGLE`·e(t)·sin(2π·f_k·t + φ_k) about its
//    bending axis, e falling from 1 to 0 over `WRITHE_TIME`·writhe seconds, at `WRITHE_TONE`·writhe
//    muscle; then `RELAX_TONE`. At rest — every part slower than `REST_SPEED` and `REST_SPIN` for
//    `REST_TIME`, or asleep — it tells it, and whether it lies face down: its pelvis's front, found
//    from its rest pose (up across the hips' right), turned below the horizon; resting, its joints'
//    targets follow their turns as it lies, so a wake drags it nowhere.
// 5. GET UP is the page's (`ragdollGetUp.ts`): rested, it is put on the matching get-up clip's
//    first frame where it lies, or stood where it lies, through `recover`.
// 6. STAGGER (`ragdollReflexes.cpp`): a hit — an impulse on a part, or a moving body striking one
//    with a blow J past m·`STRIKE_SPEED` (`contacts.cpp`) — makes the part and those hanging
//    from it yield, y = stagger·min(1, |J| / (m·`YIELD_SPEED`)) of their muscle and hold, fading
//    over `YIELD_TIME`; its momentum moves the centre of mass, and the balance steps to catch it or
//    loses it, a hard hit only.
#pragma once

#include <Jolt/Jolt.h>

#include <Jolt/Math/Quat.h>

#include <cstdint>

namespace trillion {

struct Rig;

/// What the reflexes drive: a body standing on its feet (balance, stagger), falling (brace,
/// protect the head), lying (writhe) and at rest (relaxed: it may get up).
enum class Phase : uint8_t { Standing, Falling, Lying, Rested };

/// A leg by part rank: its thigh, its calf and its foot (-1: none); the lengths from the hip to
/// the knee and from the knee to the ankle (the calf's far end); whether it stands, and where its
/// ankle and its foot's turn stand then.
struct Leg {
  int thigh = -1, calf = -1, foot = -1;
  float upper = 0, lower = 0;
  bool planted = false;
  JPH::Vec3 ankle = JPH::Vec3::sZero();
  JPH::Quat footTurn = JPH::Quat::sIdentity();
};

/// An arm by part rank: its upper arm, its forearm, its hand (-1: none), and their lengths from the
/// shoulder to the elbow and from the elbow to the hand's tip.
struct Arm {
  int upper = -1, lower = -1, hand = -1;
  float upperLength = 0, lowerLength = 0;
};

/// A ragdoll's reflexes: their strengths, the body they read (found by role and side at the make),
/// and their state.
struct Reflexes {
  /// Each reflex the module runs, from 0 (off) to 1 (RAGDOLL_DRIVE's `RAGDOLL_REFLEX`).
  float balance = 0, brace = 0, protectHead = 0, writhe = 0, stagger = 0;
  /// The body: its pelvis, chest and head parts (the nearest role when one lacks), its legs and
  /// arms, left then right; its total mass; its front and right in the pelvis's own frame.
  int pelvis = 0, chest = 0, head = -1;
  Leg legs[2];
  Arm arms[2];
  float mass = 0;
  JPH::Vec3 front = JPH::Vec3::sAxisZ(), right = JPH::Vec3::sAxisX();
  /// The phase, the seconds spent in it and since the ragdoll was made, and the status bits the
  /// reflexes add (`RagdollStatus`).
  Phase phase = Phase::Standing;
  float time = 0, clock = 0;
  uint32_t bits = 0;
  /// The step on its way: the swinging leg (-1: none), its seconds and span, the ankle's start and
  /// target; the steps in a row, the seconds stood steady and with no foot down; the last leg that
  /// swung.
  int swing = -1, steps = 0, last = -1;
  float swingTime = 0, swingSpan = 0, steady = 0, unsupported = 0;
  JPH::Vec3 swingFrom = JPH::Vec3::sZero(), swingTo = JPH::Vec3::sZero();
  /// The centre of mass and its velocity at this step (`measureParts`).
  JPH::Vec3 centre = JPH::Vec3::sZero(), velocity = JPH::Vec3::sZero();
  /// The fall's predicted impacts, the chest's and the head's (point, seconds; -1 none), and the
  /// seconds it has moved slower than `LAND_SPEED`.
  JPH::Vec3 impact = JPH::Vec3::sZero(), headImpact = JPH::Vec3::sZero();
  float impactTime = -1, headTime = -1, slow = 0;
  /// A hit on the head: the seconds its guard has left, and the way the hit came from.
  float headHit = 0;
  JPH::Vec3 hitFrom = JPH::Vec3::sZero();
  /// Lying: the seconds every part has rested.
  float still = 0;
  /// Whether the last step's holds reached the aims: this step's start where they stood.
  bool aimedLast = false;
};

/// Whether a ragdoll in `mode` (`RagdollMode`) runs its reflexes: an active one any, a limp one its
/// fall's (brace, protect the head, writhe).
bool reflexesRun(const Reflexes &r, uint32_t mode);
/// Whether `rig`'s reflexes have nothing to drive this step: every part asleep at the last step,
/// standing steady or rested, no step, stagger nor head guard on its way, nothing asked anew.
/// Its controller then runs not at all, as the pose follower skips an idle rig.
bool reflexesAtRest(const Rig &rig);
/// The reflexes' controller (`RagdollController`).
void reflexControl(Rig &rig, float dt);
/// Reads the body the reflexes drive from the RAGDOLL at `w` (`settle`'s rig, its masses evened).
void mapReflexBody(Rig &rig, const uint32_t *w);
/// Takes the strengths of RAGDOLL_DRIVE `w` for a ragdoll whose mode was `was`, its phase started
/// again when the animation took it or lets it go, and sets its controller; asleep, it is paused,
/// its controller and phase kept for the mode it wakes in.
void setReflexes(Rig &rig, const uint32_t *w, uint32_t was);
/// A ragdoll put on its targets at once: standing again where it is put.
void resetReflexes(Rig &rig);

// The phases (`ragdollBalance.cpp`, `ragdollBrace.cpp`, `ragdollLying.cpp`).
void stand(Rig &rig, float dt);
void fall(Rig &rig, float dt);
/// Lying, every part asleep or not (`asleep`); its start, where the fall came to rest.
void lie(Rig &rig, float dt, bool asleep);
void beginLying(Rig &rig);
/// The balance is lost: the fall begins.
void loseBalance(Rig &rig);
/// Standing, a hit on the head lifts the arms beside it, aimed (`ragdollBrace.cpp`).
void guardStanding(Rig &rig);

}  // namespace trillion
