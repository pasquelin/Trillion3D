// The look (`ragdollReflexes.h`, control law 10): the head turned toward a point as a neck turns it
// — aside about its own up, no further than a neck turns, then up or down about its turned right,
// less far —, its neck taking its share, no faster than a head does.
#include "ragdoll.h"
#include "ragdollShared.h"

using namespace JPH;

namespace trillion {

namespace {

/// The yaw and pitch, radians, of the unit way `way` in a head's frame — `up` its axis, `face`
/// across it, `side` the way a turn aside takes the face (`up` × `face`) —: aside about `up` from
/// the face, then up toward `up`.
void anglesTo(Vec3 way, Vec3 up, Vec3 face, Vec3 side, float &yaw, float &pitch) {
  float ahead = way.Dot(face), across = way.Dot(side);
  yaw = std::atan2(across, ahead);
  pitch = std::atan2(way.Dot(up), std::sqrt(ahead * ahead + across * across));
}

/// Moves the turn the head has reached (`Targets::lookYaw`, `lookPitch`, in the frame `base` it has
/// before the look) toward the way `way` of the world by `weight`, a step of `dt` at the head's
/// speed, as a neck turns it: aside no further than `look.most` — a point within `look.behind` of
/// straight behind keeping the side the head is turned to —, up or down `look.pitch` of that;
/// `looked` that turn, in the frame `base`. Returns whether it is there.
bool turnLooked(Rig &rig, Quat base, Vec3 way, float weight, float dt, Quat &looked) {
  const RagdollPartState &head = rig.parts[rig.reflexes.head];
  float &yaw = rig.reflexes.targets.lookYaw, &pitch = rig.reflexes.targets.lookPitch;
  // The head's frame: up from its neck to its crown, its face across it.
  Vec3 up = (head.tip - head.joint).NormalizedOr(Vec3::sAxisY()), face = rig.reflexes.face;
  face = (face - up * face.Dot(up)).NormalizedOr(up.GetNormalizedPerpendicular());
  Vec3 side = up.Cross(face);
  float wantYaw = 0, wantPitch = 0;
  if (weight > 0 && !way.IsNearZero(1e-8f)) {
    anglesTo(base.Conjugated() * way.Normalized(), up, face, side, wantYaw, wantPitch);
    float behind = rig.tuned[TUNE_LOOK_BEHIND], widest = rig.tuned[TUNE_LOOK_MOST];
    float highest = rig.tuned[TUNE_LOOK_PITCH] * widest;
    if (wantYaw * yaw < 0 && JPH_PI - std::abs(wantYaw) < behind) wantYaw += yaw > 0 ? 2 * JPH_PI : -2 * JPH_PI;
    wantYaw = Clamp(wantYaw, -widest, widest) * weight;
    wantPitch = Clamp(wantPitch, -highest, highest) * weight;
  }
  float turnYaw = wantYaw - yaw, turnPitch = wantPitch - pitch;
  float left = std::sqrt(turnYaw * turnYaw + turnPitch * turnPitch), most = rig.tuned[TUNE_LOOK_SPEED] * dt;
  float share = left <= most ? 1.0f : most / left;
  yaw += turnYaw * share;
  pitch += turnPitch * share;
  looked = (Quat::sRotation(up, yaw) * Quat::sRotation(face.Cross(up), pitch)).Normalized();
  return left <= most;
}

/// Turns what `part` is driven to by `by`, a turn of the world, about its joint, what its parent is
/// driven to turned `parentBy` (a neck's share of the look): aimed, its aim from its parent's;
/// loose, its motor's target on its parent's, `parentTurn` before the look. Its muscle at least the
/// page's, the look held as firmly as the animation is.
void turnBy(Rig &rig, RagdollPartState &part, Quat by, Quat parentTurn, Quat parentBy, Pose pose) {
  if (pose == Pose::Aimed) {
    aimAt(part, aimedAt(rig.parts[part.parent], part.onParent), (by * part.aimTurn).Normalized());
    rig.reflexes.reposed = true;
  } else part.local = ((parentBy * parentTurn).Conjugated() * by * parentTurn * part.local).Normalized();
  part.driveMuscle = std::max(part.driveMuscle, part.muscle);
}

}  // namespace

bool lookAt(Rig &rig, Vec3 point, float weight, float dt, Pose pose) {
  Reflexes &r = rig.reflexes;
  if (r.head < 0 || rig.parts[r.head].parent < 0) return true;
  if (weight <= 0 && !r.targets.lookTurned()) return true;
  RagdollPartState &head = rig.parts[r.head], &neck = rig.parts[head.parent];
  bool necked = neck.role == ROLE_NECK && neck.parent >= 0;
  // What the head hangs from, and the head, before the look: their aims, or their motors' targets
  // down from what the neck hangs from as it stands now — the head's on its neck's target, not on
  // where its neck has turned to.
  Quat over = necked ? rig.parts[neck.parent].nowTurn : Quat::sIdentity();
  Quat above = necked ? (over * neck.local).Normalized() : neck.nowTurn;
  Quat base = pose == Pose::Aimed ? head.aimTurn : (above * head.local).Normalized();
  Vec3 way = point - (pose == Pose::Aimed ? aimedAt(head, head.centre) : head.nowCentre);
  Quat looked;
  bool reached = turnLooked(rig, base, way, weight, dt, looked);
  Quat by = (base * looked * base.Conjugated()).Normalized();
  Quat neckBy = necked ? Quat::sIdentity().SLERP(by, rig.tuned[TUNE_LOOK_NECK]).Normalized() : Quat::sIdentity();
  if (necked) turnBy(rig, neck, neckBy, over, Quat::sIdentity(), pose);
  turnBy(rig, head, by, above, neckBy, pose);
  return reached;
}

}  // namespace trillion
