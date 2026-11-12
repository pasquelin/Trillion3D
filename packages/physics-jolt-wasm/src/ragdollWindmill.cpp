// The windmill (`ragdollReflexes.h`, control law 9): falling far, or held back at an edge, the arms
// circle about the axis the body tips over, the way it turns about it — what they take of its
// angular momentum the trunk loses —; in the air its legs pedal with them and tuck, and the turn
// that brings its trunk upright is asked of them too, the body twisted about its length first when
// that turn lies off the plane they circle in: its muscles alone, its whole turning its own.
#include "ragdollArms.h"

using namespace JPH;

namespace trillion {

namespace {

/// The angle about `axis`, from `raised`, at which `rig`'s arms stand as `pose` reads them: where
/// their circling begins, no arm thrown to the circle's top.
float armsAngle(const Rig &rig, Vec3 axis, Vec3 raised, Pose pose) {
  Vec3 sum = Vec3::sZero();
  for (const Arm &arm : rig.reflexes.arms) {
    if (arm.lower < 0) continue;
    const RagdollPartState &lower = rig.parts[arm.lower];
    sum += posedAt(lower, lower.tip, pose) - shoulderOf(rig, arm, pose);
  }
  Vec3 across = sum - axis * sum.Dot(axis);
  return across.IsNearZero(1e-6f) ? 0.0f : std::atan2(axis.Dot(raised.Cross(across)), raised.Dot(across));
}

/// The way across `axis` that `trunk` (its length 1) points: a circle's top about it — any way
/// across it for a trunk along it.
Vec3 raisedOf(Vec3 axis, Vec3 trunk) {
  Vec3 across = trunk - axis * trunk.Dot(axis);
  return across.IsNearZero(1e-10f) ? axis.GetNormalizedPerpendicular() : across.Normalized();
}

/// The circle about `axis` across `trunk` (its length 1), `reach` metres wide, tilted `spread` out;
/// which way each arm's leans out is its asker's.
Circle circleAcross(Vec3 axis, Vec3 trunk, float reach, float spread) {
  return {axis, raisedOf(axis, trunk), reach, std::cos(spread), std::sin(spread), {}};
}

/// The windmill's circle about `axis` across `trunk` (its length 1), its pelvis's `right` and
/// `front` as the pose reads them: each arm's leaning out along the axis to its own side, and — for
/// a circle across the body, about its front, its axis following its turn (`windmill.follow`) — to
/// its front: its hands pass before it.
Circle windmillCircle(const Rig &rig, Vec3 axis, Vec3 trunk, Vec3 right, Vec3 front) {
  Circle circle = circleAcross(axis, trunk, rig.tuned[TUNE_WINDMILL_REACH], rig.tuned[TUNE_WINDMILL_SPREAD]);
  bool follows = rig.tuned[TUNE_WINDMILL_FOLLOW] > 0;
  for (int s = 0; s < 2; ++s)
    circle.out[s] = follows ? axis * Clamp((right * signOf(s) + front).Dot(axis), -1.0f, 1.0f) : axis * signOf(s);
  return circle;
}

/// How far the second arm runs behind the first, radians, circling about `axis`, the body's front
/// `front` as it stands now: `windmill.phase` about the shoulders' axis, half a turn about the front
/// — two arms circling across the body never meet there; about its shoulders' alone as made.
float lagAbout(const Rig &rig, Vec3 axis, Vec3 front) {
  float phase = rig.tuned[TUNE_WINDMILL_PHASE];
  if (rig.tuned[TUNE_WINDMILL_FOLLOW] <= 0) return phase;
  float across = front.Dot(axis);
  return phase + (JPH_PI - phase) * across * across;
}

/// What a body in the air turns toward, read once a step: the way (`want`) — upright; level along
/// the way its trunk leans, for a landing on its arms and legs (`Take::Spread`) —, the axis across
/// its trunk that brings it there, as long as the sine of how far it tilts (`need`: none upright),
/// and that tilt, radians.
struct Aloft {
  Vec3 want, need;
  float tilt;
};
Aloft aloftOf(const Rig &rig, Vec3 trunk, Vec3 up) {
  Vec3 want = up;
  if (rig.reflexes.landing.take == Take::Spread) {
    Vec3 lean = flat(trunk, up);
    want = lean.IsNearZero(1e-10f) ? flat(frontAs(rig, Pose::Loose), up).NormalizedOr(up.GetNormalizedPerpendicular()) : lean.Normalized();
  }
  Vec3 need = trunk.Cross(want);
  return {want, need, std::atan2(need.Length(), trunk.Dot(want))};
}

/// What the windmill takes at this step: the body's spin — in the air, its righting asked
/// (`righting`, `windmill.right`), less the turn that asks per radian its trunk tilts from the way
/// it is turned toward, about the axis that brings it there (`Aloft`): upside down, over its front.
Vec3 toTake(Rig &rig, const Aloft *righting) {
  Vec3 turning = bodySpin(rig);
  if (righting) {
    float sine = righting->need.Length();
    Vec3 axis = sine > 1e-6f ? righting->need / sine : rightNow(rig);
    turning -= axis * (rig.tuned[TUNE_WINDMILL_RIGHT] * righting->tilt);
  }
  return turning;
}

/// Moves the circling on by a step of `dt`, once a step whoever asks it, across `trunk` (its length
/// 1): its axis (`Reflexes::windmillAxis`) its shoulders' as made — its pelvis's `right` itself,
/// re-read each step, read along it as its whole turn goes —; following its turn
/// (`windmill.follow`), across its trunk: the one the body would tip over an edge about, else the
/// way it turns across its trunk (`toTake`, righted by `righting`) — that axis kept, its sign too,
/// while it turns slower than `windmill.still` —; begun where the arms stand, at rest; turned the
/// way it turns — at an edge, the way it would tip over it —, its rate brought toward the one that
/// turning sets, no faster than `windmill.accel`; in the air (`air`), its legs pedalling with it
/// (`windmill.legs`), their pedalling moved on with it, about its hips' axis. Its pelvis's `right`
/// as `pose` reads it, its `front` as it stands now (`lagAbout`).
void turnCircle(Rig &rig, Vec3 trunk, const Aloft *righting, bool air, Vec3 up, float dt, Pose pose, Vec3 right, Vec3 front) {
  Reflexes &r = rig.reflexes;
  if (r.circling) return;
  r.circling = true;
  bool follows = rig.tuned[TUNE_WINDMILL_FOLLOW] > 0;
  float still = rig.tuned[TUNE_WINDMILL_STILL], accel = rig.tuned[TUNE_WINDMILL_ACCEL];
  Vec3 turning = toTake(rig, righting);
  if (!follows) r.windmillAxis = right.NormalizedOr(Vec3::sAxisX());
  else {
    if (!r.circled) r.windmillAxis = right;
    Vec3 across = turning - trunk * turning.Dot(trunk);
    if (r.edged) r.windmillAxis = up.Cross(r.edgeOut);
    else if (float fast = across.LengthSq(); fast > Square(still))
      r.windmillAxis = across * ((across.Dot(r.windmillAxis) < 0 ? -1.0f : 1.0f) / std::sqrt(fast));
    Vec3 off = r.windmillAxis - trunk * r.windmillAxis.Dot(trunk);
    r.windmillAxis = off.IsNearZero(1e-10f) ? right.NormalizedOr(Vec3::sAxisX()) : off.Normalized();
  }
  float along = turning.Dot(r.windmillAxis);
  if (!r.circled) {
    r.windmillAngle = armsAngle(rig, r.windmillAxis, raisedOf(r.windmillAxis, trunk), pose);
    r.windmillRate = r.windmillLag = r.windmillLegs = 0;
  }
  // Its sway back and forth at an edge turns the arms not: they turn the way it would tip over it.
  if (r.edged) r.windmillWay = r.windmillAxis.Dot(up.Cross(r.edgeOut)) < 0 ? -1.0f : 1.0f;
  else if (std::abs(along) > still) r.windmillWay = along > 0 ? 1.0f : -1.0f;
  float rate = Clamp(rig.tuned[TUNE_WINDMILL_GAIN] * std::abs(along), rig.tuned[TUNE_WINDMILL_SLOW], rig.tuned[TUNE_WINDMILL_FAST]);
  r.windmillRate += Clamp(r.windmillWay * rate - r.windmillRate, -accel * dt, accel * dt);
  r.windmillAngle = std::remainder(r.windmillAngle + r.windmillRate * dt, 2 * JPH_PI);
  float lag = lagAbout(rig, r.windmillAxis, front) * Clamp(r.windmillRate / std::max(rate, rig.tuned[TUNE_WINDMILL_LAG_RATE]), -1.0f, 1.0f);
  float most = std::abs(r.windmillRate) * dt;
  r.windmillLag += Clamp(lag - r.windmillLag, -most, most);
  // Its legs pedal forward — a runner's — turning about its left: with what of the arms' turn is
  // about its hips' axis.
  if (!air || rig.tuned[TUNE_WINDMILL_LEGS] <= 0) return;
  float legs = -r.windmillRate * rig.tuned[TUNE_WINDMILL_LEGS] * r.windmillAxis.Dot(right);
  r.windmillLegs = std::remainder(r.windmillLegs + legs * dt, 2 * JPH_PI);
}

/// How far a body in the air folds its hips and knees by `weight` (`windmill.tuck`): as far as its
/// trunk tilts `windmill.tuckTilt` from the way it is turned toward (`tilt`, radians), straight
/// again as it comes there.
float tuckOf(const Rig &rig, float tilt, float weight) {
  return rig.tuned[TUNE_WINDMILL_TUCK] * weight * std::min(1.0f, tilt / rig.tuned[TUNE_WINDMILL_TUCK_TILT]);
}

/// In the air, `rig`'s legs by `weight` with its arms' circling: pedalling about its hips
/// (`act('pedal')`'s law, `windmill.legs` of the arms' rate), their hips and knees folded `tuck`
/// more besides (`tuckOf`), each joint once.
void airLegs(Rig &rig, float tuck, float weight) {
  Reflexes &r = rig.reflexes;
  if (rig.tuned[TUNE_WINDMILL_LEGS] > 0) return pedalLegs(rig, r.windmillLegs, 0, weight, tuck);
  if (tuck <= 0) return;
  for (const Leg &leg : r.legs) {
    if (leg.calf < 0) continue;
    foldLeg(rig, leg, tuck, tuck);
    toneLeg(rig, leg, rig.tuned[TUNE_PEDAL_TONE] * weight);
  }
}

/// Whether a body in the air twists to come to what it is turned toward, and which way: the turn
/// that brings its trunk (its length 1) there, about `need` (`Aloft`), lies about the trunk further
/// than `within` (a tangent, `windmill.within`) from its hips' axis — its `right`, or its left as
/// well: the plane its arms circle and its hips fold in —; +1 or −1, the way about its trunk that
/// lays that axis on it; 0 for none.
float twistWay(Vec3 trunk, Vec3 right, Vec3 need, float within) {
  Vec3 across = right - trunk * right.Dot(trunk);
  float along = across.Dot(need), off = trunk.Dot(across.Cross(need));
  if (std::abs(off) <= std::abs(along) * within) return 0;
  // Nearer its left, its left is laid on it: the turn about it the same somersault the other way.
  return (along < 0) == (off > 0) ? -1.0f : 1.0f;
}

/// Twists a body in the air about its trunk (its length 1) the way `way` by `weight`, by its
/// muscles alone — its whole turning its own, a falling cat's turn: over each `windmill.twistTime`
/// its upper body turns `windmill.trunkTwist` against its hips through its spine, its hands in at its
/// chest and its legs `windmill.apart` at its hips, folded `tuck` (`tuckOf`): its upper body turns
/// far, its lower body back a little; over the next it turns back, its arms out to its sides and
/// its legs together: its lower body turns far after it, its upper back a little. Each cycle turns
/// the whole body its way about its length (`Reflexes::twistTime`). Its pelvis's `right` and `front`
/// as they stand now.
void twistAir(Rig &rig, Vec3 trunk, Vec3 right, Vec3 front, float way, float tuck, float weight, float dt) {
  Reflexes &r = rig.reflexes;
  float half = std::max(rig.tuned[TUNE_WINDMILL_TWIST_TIME], dt), cycle = JPH_PI * r.twistTime / half;
  // Turned out over the first half and back over the second, its hands in and its legs apart as
  // it turns out.
  float turned = 0.5f - 0.5f * std::cos(cycle), drawn = 0.5f + 0.5f * std::sin(cycle);
  float muscle = rig.tuned[TUNE_PEDAL_TONE] * weight, farthest = rig.tuned[TUNE_AIM_FARTHEST];
  bendTrunk(rig, trunk, way * rig.tuned[TUNE_WINDMILL_TRUNK_TWIST] * weight * turned, muscle);
  const RagdollPartState &chest = rig.parts[r.chest];
  for (int s = 0; s < 2; ++s) {
    float side = signOf(s);
    if (const Leg &leg = r.legs[s]; leg.calf >= 0) {
      foldLeg(rig, leg, tuck, tuck);
      // Turned about the body's front, a thigh's foot goes out to its own side.
      bendLoose(rig, rig.parts[leg.thigh], front, -side * rig.tuned[TUNE_WINDMILL_APART] * weight * drawn);
      toneLeg(rig, leg, muscle);
    }
    if ((r.targets.aims & handBit(s)) || !handFree(rig, s)) continue;
    const Arm &arm = r.arms[s];
    float hand = rig.parts[endOf(arm)].radius, length = farthest * armOf(arm);
    Vec3 in = chest.nowCentre + front * (chest.radius + hand) + right * (side * chest.radius);
    Vec3 out = shoulderOf(rig, arm, Pose::Loose) + right * (side * length);
    armTo(rig, arm, out + (in - out) * drawn, right * side - trunk, Pose::Loose, farthest);
    toneArm(rig, arm, rig.tuned[TUNE_WINDMILL_ARM] * weight, rig.tuned[TUNE_WINDMILL_ELBOW] * weight);
  }
  r.twistTime += dt;
  if (r.twistTime >= 2 * half) r.twistTime = 0;
}

}  // namespace

bool windmillTime(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  if (r.inFall.windmill <= 0) return false;
  if (r.impactTime < 0) return true;
  // t > S·√(2h/|g|), S `windmill.topple`, both sides squared twice: t⁴·|g|² > (S²·2h)².
  float pull = world().system->GetGravity().LengthSq(), t = Square(r.impactTime);
  float fall = Square(rig.tuned[TUNE_WINDMILL_TOPPLE]) * 2 * r.chestHeight;
  return pull > 1e-6f && fall >= 0 && t * t * pull > fall * fall;
}

Circle circleOf(const Rig &rig, float reach, float spread, Pose pose) {
  Vec3 axis = rightAs(rig, pose).NormalizedOr(Vec3::sAxisX());
  Circle circle = circleAcross(axis, trunkLine(rig, pose), reach, spread);
  circle.out[0] = axis * -1.0f;
  circle.out[1] = axis * 1.0f;
  return circle;
}

void circleArm(Rig &rig, int s, const Circle &circle, float angle, float share, Pose pose) {
  const Arm &arm = rig.reflexes.arms[s];
  Vec3 out = circle.out[s];
  Vec3 round = Quat::sRotation(circle.axis, angle) * circle.raised;
  Vec3 shoulder = shoulderOf(rig, arm, pose);
  // Its elbow out, `windmill.bend` of the circle's way back along it: bent as a circling arm is.
  Vec3 goal = shoulder + (round * circle.inPlane + out * circle.outward) * circle.reach;
  armToward(rig, arm, goal, out - round * rig.tuned[TUNE_WINDMILL_BEND], share, pose, rig.tuned[TUNE_AIM_STRAIGHT]);
}

void windmillArms(Rig &rig, float weight, float dt, Pose pose, Vec3 up, bool air) {
  Reflexes &r = rig.reflexes;
  if (weight <= 0) return;
  Vec3 line = trunkLine(rig, pose), trunk = line.IsNearZero(1e-10f) ? up : line.Normalized();
  // Its pelvis's right and front as `pose` reads it, once: what its circle, its turn and its twist
  // read (in the air, `pose` is as it stands now).
  Vec3 right = rightAs(rig, pose), front = frontAs(rig, pose);
  float share = std::min(weight, 1.0f);
  // Its legs coming down to land (`ragdollRoll.cpp`), they neither pedal, tuck nor twist.
  bool legs = air && !r.landing.ready;
  // In the air its own law, as far as it is asked (`windmill.right`, `tuck`, `trunkTwist`; none by
  // default): what it turns toward, read once.
  float righting = rig.tuned[TUNE_WINDMILL_RIGHT], tucks = rig.tuned[TUNE_WINDMILL_TUCK], twist = rig.tuned[TUNE_WINDMILL_TRUNK_TWIST];
  Aloft aloft{};
  if (air && (righting > 0 || tucks > 0 || twist > 0)) aloft = aloftOf(rig, trunk, up);
  // The turn to come upright off the plane its arms circle in, it twists first, a cycle at a time:
  // a cycle begun is ended.
  if (legs && (twist > 0 || r.twistTime > 0)) {
    if (r.twistTime <= 0) r.twistWay = twistWay(trunk, right, aloft.need, rig.tuned[TUNE_WINDMILL_WITHIN]);
    if (r.twistWay != 0) return twistAir(rig, trunk, right, front, r.twistWay, tuckOf(rig, aloft.tilt, share), share, dt);
  }
  Vec3 now = pose == Pose::Loose ? front : frontAs(rig, Pose::Loose);
  turnCircle(rig, trunk, air && righting > 0 ? &aloft : nullptr, air, up, dt, pose, right, now);
  Circle circle = windmillCircle(rig, r.windmillAxis, trunk, right, front);
  for (int s = 0; s < 2; ++s) {
    // A hand that aims, or is not free (`handFree`), keeps to it.
    if ((r.targets.aims & handBit(s)) || !handFree(rig, s)) continue;
    // The second arm a phase behind the first, whichever way they turn.
    circleArm(rig, s, circle, r.windmillAngle - (s ? r.windmillLag : 0.0f), share, pose);
    toneArm(rig, r.arms[s], rig.tuned[TUNE_WINDMILL_ARM] * weight, rig.tuned[TUNE_WINDMILL_ELBOW] * weight);
  }
  if (legs && (tucks > 0 || rig.tuned[TUNE_WINDMILL_LEGS] > 0)) airLegs(rig, tuckOf(rig, aloft.tilt, share), share);
}

}  // namespace trillion
