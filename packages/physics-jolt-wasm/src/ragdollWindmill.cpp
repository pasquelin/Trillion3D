// The windmill (`ragdollReflexes.h`, control law 9): falling far, or held back at an edge, the arms
// circle about the shoulders' axis the way the body spins about it — what they take of its
// angular momentum the trunk loses.
#include "ragdollArms.h"

using namespace JPH;

namespace trillion {

namespace {

/// A fall leaves the arms time to circle when no impact comes within this many times a standing
/// body's fall onto its chest: a topple from standing braces, as it did.
constexpr float STANDING_FALLS = 1.15f;
/// Below this spin about the shoulders' axis, rad/s, the arms keep the way they turned.
constexpr float WAY_SPIN = 0.2f;
/// The second arm runs its whole phase behind the first once the circle runs at the rate the spin
/// sets — at this one, rad/s, however slow that is —, less before, level with the first at rest;
/// it falls behind no faster than the circle turns: it waits while the first goes on, never back.
constexpr float LAG_RATE = 1.0f;
/// The circling shoulders' and elbows' muscle at windmill 1, multiples of the page's.
constexpr float WINDMILL_ARM = 2.0f, WINDMILL_ELBOW = 1.5f;

/// The angle about `axis`, from `raised`, at which `rig`'s arms stand as `pose` reads them: where
/// their circling begins, no arm thrown to the circle's top.
float armsAngle(const Rig &rig, Vec3 axis, Vec3 raised, Pose pose) {
  Vec3 sum = Vec3::sZero();
  for (const Arm &arm : rig.reflexes.arms) {
    if (arm.lower < 0) continue;
    const RagdollPartState &lower = rig.parts[arm.lower];
    sum += (pose == Pose::Aimed ? aimedAt(lower, lower.tip) : nowAt(lower, lower.tip)) - shoulderOf(rig, arm, pose);
  }
  Vec3 across = sum - axis * sum.Dot(axis);
  return across.IsNearZero(1e-6f) ? 0.0f : std::atan2(axis.Dot(raised.Cross(across)), raised.Dot(across));
}

/// Moves the circling on by a step of `dt` about `axis`, once a step whoever asks it: begun where
/// the arms stand, at rest, turned the way the body spins about the axis — held back at an edge,
/// the way it would tip over it —, its rate brought toward the one that spin sets.
void turnCircle(Rig &rig, Vec3 axis, Vec3 raised, float dt, Pose pose) {
  Reflexes &r = rig.reflexes;
  if (r.circling) return;
  r.circling = true;
  if (!r.circled) {
    r.windmillAngle = armsAngle(rig, axis, raised, pose);
    r.windmillRate = r.windmillLag = 0;
  }
  float turning = bodySpin(rig).Dot(axis);
  // Its sway back and forth at an edge turns the arms not.
  if (r.edged) r.windmillWay = axis.Dot(upward().Cross(r.edgeOut)) < 0 ? -1.0f : 1.0f;
  else if (std::abs(turning) > WAY_SPIN) r.windmillWay = turning > 0 ? 1.0f : -1.0f;
  float rate = Clamp(rig.tuned[TUNE_WINDMILL_GAIN] * std::abs(turning), rig.tuned[TUNE_WINDMILL_SLOW], rig.tuned[TUNE_WINDMILL_FAST]);
  r.windmillRate += Clamp(r.windmillWay * rate - r.windmillRate, -WINDMILL_ACCEL * dt, WINDMILL_ACCEL * dt);
  r.windmillAngle = std::remainder(r.windmillAngle + r.windmillRate * dt, 2 * JPH_PI);
  float lag = rig.tuned[TUNE_WINDMILL_PHASE] * Clamp(r.windmillRate / std::max(rate, LAG_RATE), -1.0f, 1.0f);
  float most = std::abs(r.windmillRate) * dt;
  r.windmillLag += Clamp(lag - r.windmillLag, -most, most);
}

}  // namespace

bool windmillTime(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  if (r.windmill <= 0) return false;
  if (r.impactTime < 0) return true;
  // t > S·√(2h/|g|), both sides squared twice: t⁴·|g|² > (S²·2h)².
  float pull = world().system->GetGravity().LengthSq(), t = Square(r.impactTime);
  float fall = Square(STANDING_FALLS) * 2 * r.chestHeight;
  return pull > 1e-6f && fall >= 0 && t * t * pull > fall * fall;
}

void windmillArms(Rig &rig, float weight, float dt, Pose pose) {
  Reflexes &r = rig.reflexes;
  if (weight <= 0) return;
  const RagdollPartState &pelvis = rig.parts[r.pelvis], &chest = rig.parts[r.chest];
  bool aimed = pose == Pose::Aimed;
  Vec3 axis = ((aimed ? pelvis.aimTurn : pelvis.nowTurn) * r.right).NormalizedOr(Vec3::sAxisX());
  Vec3 trunk = aimed ? aimedAt(chest, chest.centre) - aimedAt(pelvis, pelvis.centre) : chest.nowCentre - pelvis.nowCentre;
  Vec3 raised = (trunk - axis * trunk.Dot(axis)).NormalizedOr(axis.GetNormalizedPerpendicular());
  turnCircle(rig, axis, raised, dt, pose);
  float spread = rig.tuned[TUNE_WINDMILL_SPREAD], reach = rig.tuned[TUNE_WINDMILL_REACH], share = std::min(weight, 1.0f);
  // The circle tilted `spread` out from the shoulders' plane: its share in it, and across it.
  float inPlane = std::cos(spread), outward = std::sin(spread);
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    // A hand that aims, or is not free (`handFree`), keeps to it.
    if ((r.targets.aims & handBit(s)) || !handFree(rig, s)) continue;
    // The second arm a phase behind the first, whichever way they turn.
    Vec3 out = axis * (s ? 1.0f : -1.0f);
    Vec3 round = Quat::sRotation(axis, r.windmillAngle - (s ? r.windmillLag : 0.0f)) * raised;
    Vec3 shoulder = shoulderOf(rig, arm, pose), goal = shoulder + (round * inPlane + out * outward) * reach;
    Vec3 pole = out - round * 0.3f;
    if (aimed) {
      // Standing, each hand's aim goes from where the stance holds it to the circle by the
      // weight: a weak windmill circles small, and none jumps there.
      const RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
      Vec3 wrist = aimedAt(lower, lower.tip), bent = (aimedAt(upper, upper.tip) - shoulder).NormalizedOr(out);
      goal = wrist + (goal - wrist) * share;
      pole = bent + (pole - bent) * share;
    }
    armTo(rig, arm, goal, pole, pose, 0.98f);
    toneArm(rig, arm, WINDMILL_ARM * weight, WINDMILL_ELBOW * weight);
  }
}

}  // namespace trillion
