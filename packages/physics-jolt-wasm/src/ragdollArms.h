// The arms as the reflexes pose them (`ragdollReflexes.h`): a hand reaching a point by two-bone IK,
// written as the aims a standing body's holds reach or as the motor targets of a falling one. No
// pose asks an elbow to bend past what its joint lets it (`folded`) — a hand laid on a surface kept
// on it —; a hand laid on its body lays its palm on the body's outer surface (`palmOn`), its forearm
// and hand one link (`wristOnLink`), a second hand on that one's back (`ragdollShot.cpp`
// reachWound).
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
/// The point of the segment from `a` along `line` nearest `point`.
inline JPH::Vec3 nearestOnSegment(JPH::Vec3 a, JPH::Vec3 line, JPH::Vec3 point) {
  float along = line.LengthSq() > 1e-10f ? std::clamp((point - a).Dot(line) / line.LengthSq(), 0.0f, 1.0f) : 0.0f;
  return a + line * along;
}
/// The point of `part`'s capsule's axis — the segment between its two ends — nearest `point`, as
/// `pose` reads the part: what the way out of its surface at a point is read from.
inline JPH::Vec3 nearestOnAxis(const RagdollPartState &part, JPH::Vec3 point, Pose pose) {
  JPH::Vec3 a = posedAt(part, part.endA, pose);
  return nearestOnSegment(a, posedAt(part, part.endB, pose) - a, point);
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
/// The nearest `arm`'s shoulder comes to the end of a link `far` long hinged at its elbow — its
/// forearm, or its forearm and its hand reaching as one —: the span its upper arm and that link make
/// bent as far as its elbow's joint lets them (`Arm::fold`), by the law of cosines; folded flat
/// back, their own `|a − b|`.
inline float foldedSpan(const Arm &arm, float far) {
  float a = arm.upperLength;
  return std::sqrt(std::max(a * a + far * far + 2 * a * far * arm.fold, 0.0f));
}

/// How far apart two points a pose builds from one position may stand by rounding alone, in float
/// epsilons of that position's distance from the world's origin: a goal set from a shoulder — made
/// square to up, raised along it — and the goal less the shoulder each round to half an epsilon of
/// that distance at most, some five such roundings across up under a tilted gravity (none under a
/// gravity along a world axis), 4.3 epsilons along a vector at most; 16 holds them with room —
/// 1.9e-6 of that distance: 0.19 mm for a body 100 m from the origin.
constexpr float ROUNDING = 16 * std::numeric_limits<float>::epsilon();
/// Whether `gap`, between two points a pose builds from positions within `far` of the world's
/// origin, is their rounding alone (`ROUNDING`): too short to tell a way by — a goal at its
/// shoulder's foot (`folded`), a wound on its part's axis (`ragdollShot.cpp` outwardOf).
inline bool withinRounding(JPH::Vec3 gap, float far) {
  float rounding = ROUNDING * far;
  return gap.LengthSq() <= rounding * rounding;
}

/// `goal`, what the end of `arm`'s link `far` long from its elbow reaches for from `shoulder`, kept
/// no nearer the shoulder than the arm folds (`foldedSpan`). A free goal nearer is reached for on
/// its line from the shoulder, as near as the fold allows. A goal laid on a surface whose way out is
/// `outward` (a unit vector) is moved along that surface instead — in its plane through the goal,
/// away from the shoulder's foot on that plane, out to where the shoulder stands the fold's span
/// from it —: a palm laid on the body, a hand pressed on the ground, stays on what it is laid on,
/// never pushed into it nor lifted off it; a goal at that foot itself, which no way leads away from,
/// goes the way its elbow points (`pole`) across the surface. No pose asks an elbow more than its
/// joint allows, and what is asked moves on with the goal across that span, never leaping — but
/// for a laid goal crossing its shoulder's foot.
inline JPH::Vec3 folded(const Arm &arm, JPH::Vec3 shoulder, JPH::Vec3 goal, float far, JPH::Vec3 outward,
                        JPH::Vec3 pole) {
  float span = foldedSpan(arm, far);
  JPH::Vec3 out = goal - shoulder;
  if (out.LengthSq() >= span * span) return goal;
  if (outward.IsNearZero()) return shoulder + out.NormalizedOr(JPH::Vec3(0, -1, 0)) * span;
  // The shoulder's height over the plane, nearer it than the span as the goal is; from its foot
  // there to the goal — none within the rounding of the positions it is read from, the shoulder's
  // and the goal's, within its span of it (`withinRounding`): a goal asked at that foot itself, as
  // a crawl's pull asks it, is there under a tilted gravity and far from the origin alike, and goes
  // the pole's way step after step, never a way its rounding draws.
  float height = -out.Dot(outward);
  JPH::Vec3 away = out + outward * height;
  if (withinRounding(away, shoulder.Length() + span)) away = flat(pole, outward);
  // Its pole along the way out too, any way across the surface: found only then.
  away = away.NormalizedOr(JPH::Vec3::sZero());
  if (away.IsNearZero()) away = outward.GetNormalizedPerpendicular();
  JPH::Vec3 foot = shoulder - outward * height;
  return foot + away * std::sqrt(span * span - height * height);
}

/// Where `arm`'s wrist stands for the end of its link `far` long from its elbow — its forearm and
/// its hand reaching as one bone — to reach `point` from `shoulder`, a point no nearer than the arm
/// folds (`folded`), its elbow toward `pole`: on the way from the elbow to the point.
inline JPH::Vec3 wristOnLink(const Arm &arm, JPH::Vec3 shoulder, JPH::Vec3 point, JPH::Vec3 pole, float far) {
  JPH::Vec3 elbow = middleJoint(shoulder, point, arm.upperLength, far, pole);
  return elbow + (point - elbow).NormalizedOr(JPH::Vec3::sAxisY()) * arm.lowerLength;
}

/// Where `arm`'s wrist stands for its hand's tip to reach `point` from `shoulder` — `back` short of
/// it along its end: the centre of its end's cap, for `back` its radius —, its elbow toward `pole`
/// (`wristOnLink`); a point nearer the shoulder than that link folds reached for as near as it folds
/// (`folded`): along the surface whose way out is `outward` for a point laid on one — a hand pressed
/// on the ground —, else (none) on its line from the shoulder.
inline JPH::Vec3 wristFor(const Arm &arm, JPH::Vec3 shoulder, JPH::Vec3 point, JPH::Vec3 pole, float back = 0,
                          JPH::Vec3 outward = JPH::Vec3::sZero()) {
  float far = arm.lowerLength + arm.handLength - back;
  return wristOnLink(arm, shoulder, folded(arm, shoulder, point, far, outward, pole), pole, far);
}

/// The radius of `arm`'s hand, metres: none for an arm with no hand, whose forearm's tip is what it
/// lays on a point.
inline float handRadius(const Rig &rig, const Arm &arm) { return arm.hand < 0 ? 0.0f : rig.parts[arm.hand].radius; }

/// Hands `visit` each part of `rig`'s own body that `counts` (by its rank), in rank order: a part
/// torn off is the body's no more, in no hand's way. The one walk of the body's capsules that keeps
/// a point out of them (`clearOfBody`, `outOfBody`).
template <class Counts, class Visit>
inline void eachOfBody(const Rig &rig, Counts counts, Visit visit) {
  for (size_t i = 0; i < rig.parts.size(); ++i)
    if (!rig.parts[i].torn && counts(int(i))) visit(rig.parts[i]);
}

/// How far along `way` (a unit vector) from `point` the line leaves `part`'s capsule grown by
/// `grown`, as `pose` reads it — none where that capsule does not hold `point`. A capsule is convex:
/// the line leaves it once, past its side — where it leaves the cylinder about its axis between its
/// ends, the larger root of |off + t·go| = r, each taken across the axis —, or else through the ball
/// about the end it heads to.
inline float exitAlong(const RagdollPartState &part, JPH::Vec3 point, JPH::Vec3 way, float grown, Pose pose) {
  float r = part.radius + grown;
  JPH::Vec3 a = posedAt(part, part.endA, pose), b = posedAt(part, part.endB, pose), axis = b - a;
  if ((point - nearestOnSegment(a, axis, point)).LengthSq() >= r * r) return 0;
  JPH::Vec3 end = way.Dot(axis) > 0 ? b : a;
  if (float length = axis.Length(); length > 1e-5f) {
    JPH::Vec3 u = axis / length, from = point - a, off = from - u * from.Dot(u), go = way - u * way.Dot(u);
    float g = go.LengthSq(), h = off.Dot(go);
    if (g > 1e-8f) {
      float t = (std::sqrt(std::max(h * h - g * (off.LengthSq() - r * r), 0.0f)) - h) / g, at = (from + way * t).Dot(u);
      if (at >= 0 && at <= length) return t;
      end = at > length ? b : a;
    }
  }
  JPH::Vec3 q = point - end;
  float h = q.Dot(way);
  return std::sqrt(std::max(h * h - q.LengthSq() + r * r, 0.0f)) - h;
}

/// `point` moved along `outward` (a unit vector) until a ball of `radius` there stands clear of
/// `rig`'s body as `pose` reads it: past each capsule, grown by that radius, that holds it, to where
/// the line leaves it (`exitAlong`) — the first point on its way clear of them all. Every part counts
/// but an arm's and one torn off: the reaching arm's own is what reaches, and the other's would set
/// a hand's place by where the other hand stands — two hands laid at once, each would push the
/// other's out, step after step (two on one point lie as `reachWound` lays them). A pass that moves
/// the point leaves one capsule at least for good — a line meets a convex one once —, so there are
/// as many passes as parts at most; nothing is kept.
inline JPH::Vec3 outOfBody(const Rig &rig, JPH::Vec3 point, JPH::Vec3 outward, float radius, Pose pose) {
  const Reflexes &r = rig.reflexes;
  auto counts = [&](int i) { return !ofArm(r.arms[0], i) && !ofArm(r.arms[1], i); };
  float along = 0;
  auto leave = [&](const RagdollPartState &part) { along += exitAlong(part, point + outward * along, outward, radius, pose); };
  for (size_t pass = 0; pass < rig.parts.size(); ++pass) {
    float was = along;
    eachOfBody(rig, counts, leave);
    if (along == was) break;
  }
  return point + outward * along;
}

/// Where `arm`'s palm's middle — its hand's capsule's centre — lies laid on `point`, a point of its
/// body whose surface's way out is `outward` (a unit vector), as `pose` reads the body, before its
/// arm's fold (`folded`): moved out from the point along that way by its hand's radius, and on until
/// a ball of that radius there stands clear of the body (`outOfBody`), never asked into a part of
/// its own that holds the point. With no hand, its forearm's tip, where the walk leaves the body.
inline JPH::Vec3 palmOn(const Rig &rig, const Arm &arm, JPH::Vec3 point, JPH::Vec3 outward, Pose pose) {
  float radius = handRadius(rig, arm);
  return outOfBody(rig, point + outward * radius, outward, radius, pose);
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

/// The joint of `arm`'s elbow (its forearm found) as `rig` was made with it: its frames, the one on
/// the upper arm turned to its cone's middle — its limits as they now stand are its forearm's
/// (`RagdollPartState::aboutPlane`, `aboutNormal`).
inline const JPH::SwingTwistConstraintSettings &elbowOf(const Rig &rig, const Arm &arm) {
  return static_cast<const JPH::SwingTwistConstraintSettings &>(*rig.settings->mParts[arm.lower].mToParent);
}

/// The most `lower` bends from straight along `upper` about `hinge` (a unit axis in `upper`'s
/// frame), radians, as `joint` — the one between them as built, its limits `lower`'s as they now
/// stand — lets it: the turn from that straight to its cone's middle (its twist axis on `upper`),
/// then as far on as its cone lets `lower` swing about `hinge` (`swingMost`). Its hard limit.
inline float foldMost(const JPH::SwingTwistConstraintSettings &joint, const RagdollPartState &upper,
                      const RagdollPartState &lower, JPH::Vec3 hinge) {
  JPH::Vec3 straight = (upper.tip - upper.joint).NormalizedOr(JPH::Vec3::sAxisY());
  JPH::Vec3 middle = joint.mTwistAxis1, normal = joint.mPlaneAxis1.Cross(middle);
  float half = swingMost(lower, hinge.Dot(normal), hinge.Dot(joint.mPlaneAxis1));
  return std::atan2(straight.Cross(middle).Length(), straight.Dot(middle)) + half;
}

/// Fixes `arm`'s fold (`Arm::fold`, its forearm found) from its elbow's joint as built: the turn
/// from straight along its upper arm to its cone's middle — its joint's twist axis on the upper arm
/// —, then the most that cone lets it swing on about the same hinge (`swingMost`), a hinge's free
/// cone or its ellipse. Its joint's hard limit, not where its soft limit's spring begins
/// (`softMargin`): that spring only eases the elbow into its stop, and a part the animation moves
/// is never held short of it. None past a half turn, nor for an elbow that bends both ways
/// (`Arm::oneWay`): its links' own fold. Read at the make and as its elbow's limits are set anew
/// (`RAGDOLL_LIMITS`).
inline void mapFold(const Rig &rig, Arm &arm) {
  arm.fold = -1;
  if (!arm.oneWay) return;
  const RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
  float most = foldMost(elbowOf(rig, arm), upper, lower, arm.hinge.Normalized());
  if (most < JPH::JPH_PI) arm.fold = std::cos(most);
}

/// Fixes the stop of `rig`'s knee on side `s` (its calf found) from its joint as built, as
/// `mapFold` an elbow's fold (`foldMost`): the cosine of the most it bends from straight along its
/// thigh about the hinge from that straight toward its cone's middle — its joint's plane axis where
/// that middle is straight (`HINGE_SET`) —, a half turn at most (`Reflexes::kneeFolds`). Its
/// joint's hard limit: no knee folds past it. Read at the make and as its knee's limits are set
/// anew (`RAGDOLL_LIMITS`).
inline void mapKnee(Rig &rig, int s) {
  const Leg &leg = rig.reflexes.legs[s];
  const JPH::TwoBodyConstraintSettings &joint = *rig.settings->mParts[leg.calf].mToParent;
  const auto &knee = static_cast<const JPH::SwingTwistConstraintSettings &>(joint);
  const RagdollPartState &thigh = rig.parts[leg.thigh];
  JPH::Vec3 straight = (thigh.tip - thigh.joint).NormalizedOr(JPH::Vec3::sAxisY());
  JPH::Vec3 bent = straight.Cross(knee.mTwistAxis1);
  JPH::Vec3 hinge = bent.Length() > HINGE_SET ? bent.Normalized() : knee.mPlaneAxis1;
  float most = std::min(foldMost(knee, thigh, rig.parts[leg.calf], hinge), JPH::JPH_PI);
  rig.reflexes.kneeFolds[s] = std::cos(most);
}

/// Fixes at the make what the arm's poses read of `arm` (its forearm found): its hand's length and
/// its palm's link (`Arm::palmLink`), its elbow's hinge in its upper arm's frame — from straight
/// along the upper arm toward the middle of its joint's cone, the one way it bends (`Arm::oneWay`),
/// or its joint's plane axis, either way, where that middle is straight —, and the most it folds
/// (`mapFold`). An arm lost is made anew, none of these (`ragdollTear.cpp` loseLimbs).
inline void mapArm(const Rig &rig, Arm &arm) {
  const JPH::SwingTwistConstraintSettings &elbow = elbowOf(rig, arm);
  const RagdollPartState &upper = rig.parts[arm.upper];
  JPH::Vec3 bent = (upper.tip - upper.joint).NormalizedOr(JPH::Vec3::sAxisY()).Cross(elbow.mTwistAxis1);
  arm.oneWay = bent.Length() > HINGE_SET;
  arm.hinge = arm.oneWay ? bent : elbow.mPlaneAxis1;
  const RagdollPartState *hand = arm.hand < 0 ? nullptr : &rig.parts[arm.hand];
  arm.handLength = hand ? (hand->tip - hand->joint).Length() : 0.0f;
  arm.palmLink = arm.lowerLength + (hand ? (0.5f * (hand->endA + hand->endB) - hand->joint).Length() : 0.0f);
  mapFold(rig, arm);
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
/// `aim.straight`), no nearer than it folds (`folded`) —, its elbow toward `pole`, each turned the
/// least from the turns given in `upper` and `lower`; bent past `aim.hingeFrom`, its upper arm
/// rolled so its elbow bends about its hinge alone (`hingeRoll`) — wholly from `aim.hingeFull` —,
/// its forearm carried along: an elbow is a hinge, and a bend across it its joint stops short.
/// Returns the elbow.
inline JPH::Vec3 reach(const Rig &rig, const Arm &arm, JPH::Vec3 shoulder, JPH::Vec3 goal, JPH::Vec3 pole,
                       JPH::Quat &upper, JPH::Quat &lower, float most) {
  float length = most * armOf(arm);
  JPH::Vec3 out = goal - shoulder;
  if (out.Length() > length) goal = shoulder + out.Normalized() * length;
  goal = folded(arm, shoulder, goal, arm.lowerLength, JPH::Vec3::sZero(), pole);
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
/// step. Returns the wrist: the forearm's tip once posed. A goal is taken as given — `wristFrom`
/// first moves it clear of the body when asked (`Acts::avoid`) —: a palm laid on its own body
/// stands clear of it by its own law (`palmOn`), never moved off it again.
inline JPH::Vec3 poseArm(Rig &rig, const Arm &arm, JPH::Vec3 shoulder, JPH::Vec3 goal, JPH::Vec3 pole, Pose pose,
                         float most) {
  RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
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

/// Poses `arm` as `poseArm` does, its goal first moved clear of its body when it is asked to keep
/// its hands out of it (`Acts::avoid`, `clearOfBody`); returns the wrist, which who poses an arm
/// alone leaves unread.
inline JPH::Vec3 wristFrom(Rig &rig, const Arm &arm, JPH::Vec3 shoulder, JPH::Vec3 goal, JPH::Vec3 pole, Pose pose,
                           float most) {
  if (rig.reflexes.acts.avoid > 0) goal = clearOfBody(rig, arm, goal, pose);
  return poseArm(rig, arm, shoulder, goal, pole, pose, most);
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

/// Has each joint `holdTrunk` holds in `rig` — its spine's and its chest's, its neck's and its
/// head's — bear what hangs from it by `w` (`RagdollPartState::bearing`): its motor gives its whole
/// torque within `muscle.give` of its target, as stiff as a step resolves. At its muscle's own rate
/// alone a joint of the trunk is a spring on its own part's and its parent's inertia, softer than
/// the weight above it on its lever: the trunk cannot stand upright on it, and so held, the test
/// humanoid sliding down its wall folded its spine 0.94 rad forward off it in a second, its pelvis
/// upright (`ragdollActsWall.cpp`).
inline void bearTrunk(Rig &rig, float w) {
  for (RagdollPartState &part : rig.parts)
    if (trunkJoint(part) || neckJoint(part)) part.bearing = std::max(part.bearing, w);
}

}  // namespace trillion
