// The arms as the reflexes pose them (`ragdollReflexes.h`): a hand reaching a point by two-bone IK,
// written as the aims a standing body's holds reach or as the motor targets of a falling one.
#pragma once

#include "joints.h"
#include "ragdollShared.h"

namespace trillion {

/// The turn of `part` as `pose` reads it: aimed, or as it stands now.
inline JPH::Quat turnAs(const RagdollPartState &part, Pose pose) { return pose == Pose::Aimed ? part.aimTurn : part.nowTurn; }
/// The turn of `rig`'s pelvis as `pose` reads it (`turnAs`).
inline JPH::Quat pelvisTurn(const Rig &rig, Pose pose) { return turnAs(rig.parts[rig.reflexes.pelvis], pose); }
/// A point of `part` — `local`, in its own frame — as `pose` reads it: aimed, or where it stands.
inline JPH::Vec3 posedAt(const RagdollPartState &part, JPH::Vec3 local, Pose pose) {
  return pose == Pose::Aimed ? aimedAt(part, local) : nowAt(part, local);
}
/// `part`'s centre of mass as `pose` reads it: aimed, or where it stands (`nowCentre`).
inline JPH::Vec3 centreAs(const RagdollPartState &part, Pose pose) {
  return pose == Pose::Aimed ? aimedAt(part, part.centre) : part.nowCentre;
}
/// The body's front and its right in the world, as `pose` reads its pelvis.
inline JPH::Vec3 frontAs(const Rig &rig, Pose pose) { return pelvisTurn(rig, pose) * rig.reflexes.front; }
inline JPH::Vec3 rightAs(const Rig &rig, Pose pose) { return pelvisTurn(rig, pose) * rig.reflexes.right; }
/// The body's right in the world now.
inline JPH::Vec3 rightNow(const Rig &rig) { return rightAs(rig, Pose::Loose); }
/// The way from `rig`'s pelvis's centre to its chest's as `pose` reads them: its trunk.
inline JPH::Vec3 trunkLine(const Rig &rig, Pose pose) {
  return centreAs(rig.parts[rig.reflexes.chest], pose) - centreAs(rig.parts[rig.reflexes.pelvis], pose);
}

/// The part at the end of `arm` (its forearm found): its hand, else its forearm.
inline int endOf(const Arm &arm) { return arm.hand >= 0 ? arm.hand : arm.lower; }
/// Whether part `i` is one of `arm`'s: its upper arm, its forearm or its hand.
inline bool ofArm(const Arm &arm, int i) { return i >= 0 && (i == arm.upper || i == arm.lower || i == arm.hand); }

/// Side `s`'s sign across the body: the left -1, the right 1.
inline float signOf(int s) { return s ? 1.0f : -1.0f; }
/// Where arm `s`'s elbow points as a hand reaches, grips or holds — the grab's, an act's, an aim's
/// support —: out to its side across the body's right as `pose` reads it, `grab.elbowOut` of down
/// (`up` against gravity), and down.
inline JPH::Vec3 elbowPole(const Rig &rig, int s, Pose pose, JPH::Vec3 up) {
  return rightAs(rig, pose) * (signOf(s) * rig.tuned[TUNE_GRAB_ELBOW_OUT]) - up;
}

/// `arm`'s length from its shoulder to its wrist, metres.
inline float armOf(const Arm &arm) { return arm.upperLength + arm.lowerLength; }
/// `arm`'s whole length, from its shoulder to its hand's tip, metres.
inline float armReach(const Arm &arm) { return armOf(arm) + arm.handLength; }
/// The mean of `r`'s arms' lengths from shoulder to wrist (`armOf`), metres.
inline float meanArm(const Reflexes &r) { return 0.5f * (armOf(r.arms[0]) + armOf(r.arms[1])); }

/// The tip of `arm`'s hand where it stands now: its end's (`endOf`).
inline JPH::Vec3 handTip(const Rig &rig, const Arm &arm) {
  const RagdollPartState &end = rig.parts[endOf(arm)];
  return nowAt(end, end.tip);
}
/// Where `arm`'s wrist stands for its hand's tip to reach `point` from `shoulder` — `back` short of
/// it along its end: the centre of its end's cap, for `back` its radius —, its elbow toward `pole`:
/// the forearm and the hand reaching as one bone, the wrist on the way from the elbow to the point.
inline JPH::Vec3 wristFor(const Arm &arm, JPH::Vec3 shoulder, JPH::Vec3 point, JPH::Vec3 pole, float back = 0) {
  JPH::Vec3 elbow = middleJoint(shoulder, point, arm.upperLength, arm.lowerLength + arm.handLength - back, pole);
  return elbow + (point - elbow).NormalizedOr(JPH::Vec3::sAxisY()) * arm.lowerLength;
}
/// The wrist of `arm` (its forearm found) where it stands now: its forearm's tip.
inline JPH::Vec3 wristNow(const Rig &rig, const Arm &arm) {
  const RagdollPartState &lower = rig.parts[arm.lower];
  return nowAt(lower, lower.tip);
}

/// Where `grip` holds what it grips — its second body — in the world now.
inline JPH::RVec3 gripPoint(const JPH::TwoBodyConstraint &grip) {
  return grip.GetBody2()->GetCenterOfMassTransform() * grip.GetConstraintToBody2Matrix().GetTranslation();
}

/// Whether hand `s` of `t` hangs its body by its grip: it grips what holds it in place — not what it
/// holds fast (`Targets::fast`), nor what an act took it to bear (`Targets::carries`), which it
/// carries.
inline bool hangsBy(const Targets &t, int s) { return t.grip[s] && !t.fast[s] && !(t.carries & handBit(s)); }
/// Whether `rig` hangs by its grips: a hand hangs it (`hangsBy`), whatever its other one holds fast —
/// one hand on a ledge, a light thing in the other, it hangs, never landed.
inline bool hangs(const Rig &rig) {
  const Targets &t = rig.reflexes.targets;
  return hangsBy(t, 0) || hangsBy(t, 1);
}
/// Whether part `i` of `rig` is of an arm whose hand grips (`ofArm`).
inline bool ofGrippingArm(const Rig &rig, int i) {
  const Reflexes &r = rig.reflexes;
  for (int s = 0; s < 2; ++s)
    if (r.targets.grip[s] && ofArm(r.arms[s], i)) return true;
  return false;
}

/// An elbow's cone whose middle is turned more than this from straight (a sine: its asset's shape,
/// read at the make) bends that way alone: the tolerance its cone is read within — which way an
/// elbow bends is the cone's own, set where the asset is compiled (its joint ranges), not here.
constexpr float HINGE_SET = 0.1f;

/// Fixes at the make what the arm's poses read of `arm` (its forearm found): its hand's length, and
/// its elbow's hinge in its upper arm's frame — from straight along the upper arm toward the middle
/// of its joint's cone, the one way it bends (`Arm::oneWay`), or its joint's plane axis, either way,
/// where that middle is straight.
inline void mapArm(const Rig &rig, Arm &arm) {
  const JPH::TwoBodyConstraintSettings &joint = *rig.settings->mParts[arm.lower].mToParent;
  const auto &elbow = static_cast<const JPH::SwingTwistConstraintSettings &>(joint);
  const RagdollPartState &upper = rig.parts[arm.upper];
  JPH::Vec3 bent = (upper.tip - upper.joint).NormalizedOr(JPH::Vec3::sAxisY()).Cross(elbow.mTwistAxis1);
  arm.oneWay = bent.Length() > HINGE_SET;
  arm.hinge = arm.oneWay ? bent : elbow.mPlaneAxis1;
  arm.handLength = arm.hand < 0 ? 0.0f : (rig.parts[arm.hand].tip - rig.parts[arm.hand].joint).Length();
}

/// The roll about `along`, the way `arm`'s upper arm turned `upper` points, radians, that lays its
/// elbow's hinge (`Arm::hinge`) along `across`, the axis its forearm must bend about; either way
/// where its joint bends both ways.
inline float hingeRoll(const Arm &arm, JPH::Quat upper, JPH::Vec3 along, JPH::Vec3 across) {
  JPH::Vec3 hinge = upper * arm.hinge;
  hinge -= along * hinge.Dot(along);
  float roll = std::atan2(along.Dot(hinge.Cross(across)), hinge.Dot(across));
  return arm.oneWay ? roll : roll - JPH::JPH_PI * std::round(roll / JPH::JPH_PI);
}

/// The world turns of `arm` reaching its forearm's tip for `goal` from `shoulder` — at most `most`
/// of its length (an arm a reflex or an act poses `aim.farthest`, one reaching as far as it can
/// `aim.straight`) —, its elbow toward `pole`, each turned the least from the turns given in `upper`
/// and `lower`; bent past `aim.hingeFrom`, its upper arm rolled so its elbow bends about its hinge
/// alone (`hingeRoll`) — wholly from `aim.hingeFull` —, its forearm carried along: an elbow is a
/// hinge, and a bend across it its joint stops short. Returns the elbow.
inline JPH::Vec3 reach(const Rig &rig, const Arm &arm, JPH::Vec3 shoulder, JPH::Vec3 goal, JPH::Vec3 pole,
                       JPH::Quat &upper, JPH::Quat &lower, float most) {
  float length = most * armOf(arm);
  JPH::Vec3 out = goal - shoulder;
  if (out.Length() > length) goal = shoulder + out.Normalized() * length;
  JPH::Vec3 elbow = middleJoint(shoulder, goal, arm.upperLength, arm.lowerLength, pole);
  JPH::Quat from = upper;
  upper = pointed(rig.parts[arm.upper], upper, elbow - shoulder);
  JPH::Vec3 along = (elbow - shoulder).NormalizedOr(JPH::Vec3::sAxisY());
  JPH::Vec3 fore = (goal - elbow).NormalizedOr(along);
  // Nearer straight than `aim.hingeFrom` it rolls nothing: no angle to find.
  float hinged = rig.tuned[TUNE_AIM_HINGE_FROM], cosine = along.Dot(fore);
  float bend = cosine < std::cos(hinged) ? std::acos(std::max(cosine, -1.0f)) : 0.0f;
  if (float roll = smooth((bend - hinged) / (rig.tuned[TUNE_AIM_HINGE_FULL] - hinged)); roll > 0) {
    float turn = roll * hingeRoll(arm, upper, along, along.Cross(fore));
    upper = (JPH::Quat::sRotation(along, turn) * upper).Normalized();
    lower = lower.SLERP((upper * from.Conjugated() * lower).Normalized(), roll).Normalized();
  }
  lower = pointed(rig.parts[arm.lower], lower, goal - elbow);
  return elbow;
}

/// Where `arm`'s shoulder stands as `pose` reads it: aimed with its parent, or now.
inline JPH::Vec3 shoulderOf(const Rig &rig, const Arm &arm, Pose pose) {
  const RagdollPartState &upper = rig.parts[arm.upper];
  return pose == Pose::Aimed ? aimedAt(rig.parts[upper.parent], upper.onParent) : nowAt(upper, upper.joint);
}

/// The middle of `rig`'s shoulders (its two forearms found) as `pose` reads them (`shoulderOf`).
inline JPH::Vec3 shouldersOf(const Rig &rig, Pose pose) {
  const Reflexes &r = rig.reflexes;
  return 0.5f * (shoulderOf(rig, r.arms[0], pose) + shoulderOf(rig, r.arms[1], pose));
}

/// Poses `arm` (its forearm found) from `shoulder` — where `shoulderOf` puts it for `pose` — so its
/// forearm's tip reaches `goal`, its elbow toward `pole`. Aimed: from its shoulder as its parent is
/// aimed, each bone turned the least from the animation's, its hand carried with its forearm.
/// Loose: from where its shoulder stands, its joints' motors toward the turns that reach from the
/// animation's pose of the arm on its parent as that parent stands now — not from where its bones
/// stand, whose twist a twitch or a tumble gave them and a pose built on it would keep, step after
/// step. Returns the wrist: the forearm's tip once posed.
inline JPH::Vec3 wristFrom(Rig &rig, const Arm &arm, JPH::Vec3 shoulder, JPH::Vec3 goal, JPH::Vec3 pole, Pose pose,
                           float most) {
  RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
  // Asked to keep its hands out of its own body (`Acts::avoid`), the goal is moved clear of it.
  if (rig.reflexes.acts.avoid > 0) goal = clearOfBody(rig, arm, goal, pose);
  if (pose == Pose::Loose) {
    const RagdollPartState &parent = rig.parts[upper.parent];
    JPH::Quat upperTurn = (parent.nowTurn * parent.atTurn.Conjugated() * upper.atTurn).Normalized();
    JPH::Quat lowerTurn = (upperTurn * upper.atTurn.Conjugated() * lower.atTurn).Normalized();
    JPH::Vec3 elbow = reach(rig, arm, shoulder, goal, pole, upperTurn, lowerTurn, most);
    upper.local = (rig.parts[upper.parent].nowTurn.Conjugated() * upperTurn).Normalized();
    lower.local = (upper.nowTurn.Conjugated() * lowerTurn).Normalized();
    return elbow + lowerTurn * (lower.tip - lower.joint);
  }
  JPH::Quat upperTurn = upper.atTurn, lowerTurn = lower.atTurn;
  JPH::Vec3 elbow = reach(rig, arm, shoulder, goal, pole, upperTurn, lowerTurn, most);
  rig.reflexes.reposed = true;
  aimAt(upper, shoulder, upperTurn);
  aimAt(lower, elbow, lowerTurn);
  if (arm.hand >= 0) {
    RagdollPartState &hand = rig.parts[arm.hand];
    aimAt(hand, aimedAt(lower, hand.onParent), (lowerTurn * lower.atTurn.Conjugated() * hand.atTurn).Normalized());
  }
  return aimedAt(lower, lower.tip);
}

/// Poses `arm` as `wristFrom` does, from its shoulder as `pose` reads it; returns the wrist.
inline JPH::Vec3 wristTo(Rig &rig, const Arm &arm, JPH::Vec3 goal, JPH::Vec3 pole, Pose pose, float most) {
  return wristFrom(rig, arm, shoulderOf(rig, arm, pose), goal, pole, pose, most);
}

/// Poses `arm` as `wristFrom` does, from `shoulder`, for who asks no wrist of it.
inline void armFrom(Rig &rig, const Arm &arm, JPH::Vec3 shoulder, JPH::Vec3 goal, JPH::Vec3 pole, Pose pose, float most) {
  (void)wristFrom(rig, arm, shoulder, goal, pole, pose, most);
}

/// Poses `arm` as `wristTo` does, for who asks no wrist of it.
inline void armTo(Rig &rig, const Arm &arm, JPH::Vec3 goal, JPH::Vec3 pole, Pose pose, float most) {
  armFrom(rig, arm, shoulderOf(rig, arm, pose), goal, pole, pose, most);
}

/// Poses `arm` as `armTo` does toward `goal`, its elbow toward `pole`; aimed, `share` of the way
/// from where the stance holds its wrist and its elbow's bend: a weak reach is short, and none
/// jumps there (the windmill's circle, an act's hand, a guard).
inline void armToward(Rig &rig, const Arm &arm, JPH::Vec3 goal, JPH::Vec3 pole, float share, Pose pose, float most) {
  if (pose == Pose::Aimed) {
    const RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
    JPH::Vec3 wrist = aimedAt(lower, lower.tip), bent = (aimedAt(upper, upper.tip) - shoulderOf(rig, arm, pose)).NormalizedOr(pole);
    goal = wrist + (goal - wrist) * share;
    pole = bent + (pole - bent) * share;
  }
  armTo(rig, arm, goal, pole, pose, most);
}

/// Whether a joint the page made holds `arm`'s forearm (found) or hand — cuffed, or welded to what
/// it carries: a reflex that would pull the hand away leaves it to that joint.
inline bool handJointed(const Rig &rig, const Arm &arm) {
  return jointHolds(rig.parts[arm.lower].slot) || (arm.hand >= 0 && jointHolds(rig.parts[arm.hand].slot));
}

/// Whether arm `s`'s hand (its forearm found) is free for a reflex to pose: it holds no weapon,
/// grips nothing, reaches for no grip, and no joint the page made holds it (`handJointed`).
inline bool handFree(const Rig &rig, int s) {
  const Targets &t = rig.reflexes.targets;
  const Arm &arm = rig.reflexes.arms[s];
  return arm.lower >= 0 && t.weapons[s].body.IsInvalid() && !t.grip[s] && !(t.grabs & handBit(s)) &&
         !handJointed(rig, arm);
}

/// Whether hand `s`, bare, would aim at the point its other hand aims a weapon held at its support
/// (`Weapon::supported`): it holds that support instead (`aimArm`).
inline bool supportsAim(const Targets &t, int s) {
  const Weapon &other = t.weapons[1 - s];
  return t.weapons[s].body.IsInvalid() && other.supported && !other.body.IsInvalid() && (t.aims & handBit(1 - s)) &&
         t.aim[s] == t.aim[1 - s];
}

/// Raises `part`'s muscle to at least `muscle` of the page's.
inline void tone(RagdollPartState &part, float muscle) { part.driveMuscle = std::max(part.driveMuscle, part.muscle * muscle); }

/// Raises the muscles of `arm`'s bones to at least `upper` and `lower` of the page's.
inline void toneArm(Rig &rig, const Arm &arm, float upper, float lower) {
  tone(rig.parts[arm.upper], upper);
  tone(rig.parts[arm.lower], lower);
}

/// Lets go of `arm`'s holds: its muscles and what its hand holds alone carry it — a point grip's arm
/// (`holdGrip`), a hand held by another's.
inline void looseArm(Rig &rig, const Arm &arm) {
  for (int i : {arm.upper, arm.lower, arm.hand})
    if (i >= 0) rig.parts[i].driveHold = 0;
}

/// Raises the muscles of `leg`'s thigh and calf (found) to at least `muscle` of the page's.
inline void toneLeg(Rig &rig, const Leg &leg, float muscle) {
  for (int i : {leg.thigh, leg.calf}) tone(rig.parts[i], muscle);
}

/// Turns `part`'s motor target by `angle` about the world axis `axis`, in its parent's frame as
/// it stands now.
inline void bendLoose(Rig &rig, RagdollPartState &part, JPH::Vec3 axis, float angle) {
  JPH::Vec3 local = rig.parts[part.parent].nowTurn.Conjugated() * axis;
  part.local = (JPH::Quat::sRotation(local.NormalizedOr(JPH::Vec3::sAxisX()), angle) * part.local).Normalized();
}

// What a limb lifts by (the acts by its hands and on the ground, `ragdollActs.h` laws 11 and 13):
// each joint's motor no stronger than a share of the body's weight on its bone's own length.

/// What `rig` weighs, N: its mass under gravity, by the share its acts leave it (`Acts::weigh`).
inline float weightOf(const Rig &rig) { return rig.reflexes.mass * pullOn(rig); }

/// The muscle at which `part`'s joint's motor of `rig` gives `torque` N·m at most, for its page's
/// whole muscle: one of 1 gives `muscle.loads` of its load (`ragdollDrive.cpp`).
inline float muscleFor(const Rig &rig, const RagdollPartState &part, float torque) {
  return part.muscle * torque / (rig.tuned[TUNE_MUSCLE_LOADS] * std::max(part.load, 1e-3f));
}
/// The torque `part`'s joint's motor of `rig` gives at most at `muscle`, N·m: `muscle.loads` of its
/// load at 1.
inline float torqueAt(const Rig &rig, const RagdollPartState &part, float muscle) {
  return muscle * rig.tuned[TUNE_MUSCLE_LOADS] * part.load;
}

/// Brings `part`'s muscle `w` of the way to `muscle`.
inline void easeMuscle(RagdollPartState &part, float muscle, float w) { part.driveMuscle += (muscle - part.driveMuscle) * w; }

/// Brings the muscles of a two-bone limb's parts `upper` and `lower`, `upperLength` and
/// `lowerLength` long, `w` of the way to what a limb bearing `weight` N gives: that weight on each
/// bone's own length at its joint (`bearOn`, `bearArm`) — and its joints bearing it by `w`, their
/// motors giving that within `muscle.give` of their targets (`RagdollPartState::bearing`).
inline void bearLimb(Rig &rig, int upper, int lower, float upperLength, float lowerLength, float weight, float w) {
  RagdollPartState &a = rig.parts[size_t(upper)], &b = rig.parts[size_t(lower)];
  easeMuscle(a, muscleFor(rig, a, weight * upperLength), w);
  easeMuscle(b, muscleFor(rig, b, weight * lowerLength), w);
  a.bearing = std::max(a.bearing, w);
  b.bearing = std::max(b.bearing, w);
}

/// Brings `leg`'s muscles `w` of the way to what a leg bearing `share` of the body's weight gives:
/// that weight on its thigh's length at its hip, on its shin's at its knee.
inline void bearOn(Rig &rig, const Leg &leg, float share, float w) {
  bearLimb(rig, leg.thigh, leg.calf, leg.upper, leg.lower, weightOf(rig) * share, w);
}

/// Brings `arm`'s muscles `w` of the way to what an arm bearing `share` of the body's weight gives,
/// as `bearOn` a leg's: that weight on its upper arm's length at its shoulder, on its forearm's at
/// its elbow.
inline void bearArm(Rig &rig, const Arm &arm, float share, float w) {
  bearLimb(rig, arm.upper, arm.lower, arm.upperLength, arm.lowerLength, weightOf(rig) * share, w);
}

}  // namespace trillion
