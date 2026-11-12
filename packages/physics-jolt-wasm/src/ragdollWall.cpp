// Over a wall (`ragdollReflexes.h`, control law 8): its balance lost toward a low wall, the body
// folds over the wall's top, tucks its knees and is carried over it.
#include "ragdollArms.h"
#include "ragdollScene.h"
#include "ragdollStep.h"

#include <Jolt/Physics/Body/BodyInterface.h>

using namespace JPH;

namespace trillion {

namespace {

/// A face is a wall's when its normal stands within this of level (the sine of 30°); the body
/// must move toward it faster than this, m/s.
constexpr float WALL_LEVEL = 0.5f, WALL_SPEED = 0.3f;
/// The casts that look for its face, spread from the lowest top it goes over up to the pelvis.
constexpr int WALL_CASTS = 4;
/// How far behind the face the top is looked for, a share of the reach; the knees' tuck, radians;
/// the trunk's and the legs' muscle going over, multiples of the page's; the seconds the turn
/// takes to come.
constexpr float WALL_BEHIND = 0.15f, WALL_TUCK = 1.0f, WALL_TONE = 1.5f, WALL_RISE = 0.25f;

/// Folds the body over the wall's top: the trunk bent `bend` toward the way over, shared by the
/// parts of its spine, the thighs raised and the shins folded, their muscles firm.
void foldOver(Rig &rig, float bend, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Vec3 over = up.Cross(r.wallWay).NormalizedOr(Vec3::sAxisX());
  Vec3 front = rig.parts[r.pelvis].nowTurn * r.front;
  int spine = 0;
  for (const RagdollPartState &part : rig.parts) spine += part.role == ROLE_SPINE || part.role == ROLE_CHEST;
  for (RagdollPartState &part : rig.parts) {
    if (part.parent < 0 || (part.role != ROLE_SPINE && part.role != ROLE_CHEST)) continue;
    bendLoose(rig, part, over, bend / float(spine));
    part.driveMuscle = std::max(part.driveMuscle, part.muscle * WALL_TONE * r.overWall);
  }
  for (const Leg &leg : r.legs) {
    if (leg.calf < 0) continue;
    RagdollPartState &thigh = rig.parts[leg.thigh], &calf = rig.parts[leg.calf];
    // A thigh turns toward the body's front about its own axis across it; a shin away from it.
    Vec3 raise = (thigh.nowTurn * (thigh.tip - thigh.joint)).Cross(front), fold = (calf.nowTurn * (calf.tip - calf.joint)).Cross(front);
    if (!raise.IsNearZero(1e-8f)) bendLoose(rig, thigh, raise.Normalized(), WALL_TUCK * r.overWall);
    if (!fold.IsNearZero(1e-8f)) bendLoose(rig, calf, fold.Normalized(), -WALL_TUCK * r.overWall);
    thigh.driveMuscle = std::max(thigh.driveMuscle, thigh.muscle * WALL_TONE * r.overWall);
    calf.driveMuscle = std::max(calf.driveMuscle, calf.muscle * WALL_TONE * r.overWall);
  }
}

/// Carries the body over on the speed it met the wall with: turned whole about the wall's top
/// toward the rate the angular momentum that speed brought about it turns it at as its parts stand
/// — folded, faster; never more momentum than it came with — `spin` at most, coming over
/// `WALL_RISE`, and kept at that speed along the way by `push` m/s² at most: its legs push it on, no
/// faster than it came — what the turn about the top gives its centre along the way is taken off
/// its going, its translation become its turn.
void carryOver(Rig &rig, float spin, float push, Vec3 up, float dt) {
  Reflexes &r = rig.reflexes;
  Vec3 axis = up.Cross(r.wallWay).NormalizedOr(Vec3::sAxisX());
  // Its turn about the top now, each part a point about the axis.
  float turning = 0, inertia = 0;
  for (const RagdollPartState &part : rig.parts) {
    Vec3 arm = part.nowCentre - r.wallTop;
    arm -= axis * arm.Dot(axis);
    turning += axis.Dot(arm.Cross(part.speed)) * part.mass;
    inertia += arm.LengthSq() * part.mass;
  }
  float now = inertia > 1e-6f ? turning / inertia : 0.0f;
  float asked = inertia > 1e-6f ? std::min(spin, r.mass * r.wallMoment / inertia) : 0.0f;
  float more = Clamp(asked - now, 0.0f, asked * dt / WALL_RISE);
  // The turn carries its centre along the way by its height over the top.
  float gain = more * (r.own - r.wallTop).Dot(up);
  float on = Clamp(r.wallSpeed - r.velocity.Dot(r.wallWay) - gain, -std::max(gain, 0.0f), push * dt);
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    if (part.driveKinematic) continue;
    Vec3 turn = axis * more;
    bodies.AddLinearAndAngularVelocity(rig.ragdoll->GetBodyID(int(i)), turn.Cross(part.nowCentre - r.wallTop) + r.wallWay * on, turn);
  }
}

}  // namespace

void endWall(Reflexes &r) {
  r.wallTime = -1;
  r.bits &= ~uint32_t(RAGDOLL_STATUS_OVER_WALL);
}

void meetWall(Rig &rig) {
  Reflexes &r = rig.reflexes;
  if (r.overWall <= 0 || r.wallTime >= 0) return;
  Vec3 up = upward(), way = flat(r.velocity, up);
  float speed = way.Length();
  if (speed < WALL_SPEED) return;
  way /= speed;
  const RagdollPartState &pelvis = rig.parts[r.pelvis];
  // A body turns over a top below its centre of mass: one above it stops it.
  float reach = rig.tuned[TUNE_OVER_WALL_REACH], feet = feetHeight(rig, up), high = r.own.Dot(up);
  // Its face: the nearest met along the fall, from the lowest top it goes over up to the pelvis —
  // a wall lower than the pelvis is met below it.
  float lowest = feet + rig.tuned[TUNE_OVER_WALL_LOW], share = -1;
  for (int k = 0; k < WALL_CASTS; ++k) {
    Vec3 normal, from = pelvis.nowCentre + up * ((lowest - pelvis.nowCentre.Dot(up)) * float(k) / float(WALL_CASTS - 1));
    float met = castScene(rig, from, way * reach, &normal);
    if (met >= 0 && std::abs(normal.Dot(up)) <= WALL_LEVEL && (share < 0 || met < share)) share = met;
  }
  if (share < 0) return;
  // Its top: cast down from its centre's height, just behind the face.
  Vec3 face = pelvis.nowCentre + way * (reach * share), above = face + way * (WALL_BEHIND * reach);
  above += up * (high - above.Dot(up));
  float span = high - feet - rig.tuned[TUNE_OVER_WALL_LOW];
  if (span <= 0) return;
  float down = castScene(rig, above, up * -span);
  // No top between its knees and its centre: too low to stop it, or too high to go over.
  if (down <= 0) return;
  r.wallTime = 0;
  r.wallTop = face + up * (high - span * down - face.Dot(up));
  r.wallWay = way;
  // The angular momentum its speed brings about the top, per kilogram: its centre's speed times its
  // height over the top — a top just under its centre, little: what tips it over then is its weight.
  r.wallSpeed = speed;
  r.wallMoment = speed * (r.own - r.wallTop).Dot(up);
  r.bits |= RAGDOLL_STATUS_OVER_WALL;
}

bool overWall(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  if (r.wallTime < 0) return false;
  r.wallTime += dt;
  // Over once its thighs — its centre, with none — are past the top's near edge and below it: past
  // its far edge, nothing being below its top within its thickness; or its time is up. Till then
  // the fold and the carry hold: met at a run it goes over, met slowly it is carried little and
  // drapes across.
  Vec3 up = upward();
  int thighs = 0;
  bool over = true;
  for (const Leg &leg : r.legs) {
    if (leg.thigh < 0) continue;
    Vec3 past = rig.parts[leg.thigh].nowCentre - r.wallTop;
    over = over && past.Dot(r.wallWay) > 0 && past.Dot(up) < 0;
    ++thighs;
  }
  if (!thighs) over = (r.own - r.wallTop).Dot(r.wallWay) > 0 && (r.own - r.wallTop).Dot(up) < 0;
  if (over || r.overWall <= 0 || r.wallTime > rig.tuned[TUNE_OVER_WALL_TIME]) return (endWall(r), false);
  foldOver(rig, rig.tuned[TUNE_OVER_WALL_BEND] * r.overWall, up);
  float pull = world().system->GetGravity().Length(), push = rig.tuned[TUNE_OVER_WALL_PUSH] * r.overWall * pull;
  carryOver(rig, rig.tuned[TUNE_OVER_WALL_SPIN] * r.overWall, push, up, dt);
  return true;
}

}  // namespace trillion
