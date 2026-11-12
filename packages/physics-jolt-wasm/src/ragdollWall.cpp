// Over a wall (`ragdollReflexes.h`, control law 8): its balance lost toward a low wall, the body
// folds over the wall's top, tucks its knees and is carried over it.
#include "ragdollArms.h"
#include "ragdollScene.h"
#include "ragdollStep.h"

using namespace JPH;

namespace trillion {

namespace {

/// The casts that look for its face, spread from the lowest top it goes over up to the pelvis.
constexpr int WALL_CASTS = 4;

/// Folds the body over the wall's top: the trunk bent `bend` toward the way over, shared by the
/// parts of its spine, the thighs raised and the shins folded `overWall.tuck`, their muscles firm
/// (`overWall.tone` of the page's).
void foldOver(Rig &rig, float bend, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Vec3 over = up.Cross(r.wallWay).NormalizedOr(Vec3::sAxisX());
  Vec3 front = frontAs(rig, Pose::Loose);
  float tone = rig.tuned[TUNE_OVER_WALL_TONE], tuck = rig.tuned[TUNE_OVER_WALL_TUCK] * r.overWall;
  bendTrunk(rig, over, bend, tone * r.overWall);
  for (const Leg &leg : r.legs) {
    if (leg.calf < 0) continue;
    RagdollPartState &thigh = rig.parts[leg.thigh], &calf = rig.parts[leg.calf];
    // A thigh turns toward the body's front about its own axis across it; a shin away from it.
    Vec3 raise = (thigh.nowTurn * (thigh.tip - thigh.joint)).Cross(front), fold = (calf.nowTurn * (calf.tip - calf.joint)).Cross(front);
    if (!raise.IsNearZero(1e-8f)) bendLoose(rig, thigh, raise.Normalized(), tuck);
    if (!fold.IsNearZero(1e-8f)) bendLoose(rig, calf, fold.Normalized(), -tuck);
    thigh.driveMuscle = std::max(thigh.driveMuscle, thigh.muscle * tone * r.overWall);
    calf.driveMuscle = std::max(calf.driveMuscle, calf.muscle * tone * r.overWall);
  }
}

/// Carries the body over on the speed it met the wall with: turned whole about the wall's top
/// toward the rate the angular momentum that speed brought about it turns it at as its parts stand
/// — folded, faster; never more momentum than it came with — `spin` at most, coming over
/// `overWall.rise`, and kept at that speed along the way by `push` m/s² at most: its legs push it
/// on, no faster than it came — what the turn about the top gives its centre along the way is taken
/// off its going, its translation become its turn. A part torn off is none of it. A force and a
/// torque on each part through what it bears on (`PushOff`), no speed written: the wall — one that
/// gives (`Reflexes::wallOn`) — pushed back as hard at its top.
void carryOver(Rig &rig, float spin, float push, Vec3 up, float dt) {
  Reflexes &r = rig.reflexes;
  Vec3 axis = up.Cross(r.wallWay).NormalizedOr(Vec3::sAxisX());
  // Its turn about the top now, each part a point about the axis — a torn one of no mass to it.
  float turning = 0, inertia = 0;
  for (const RagdollPartState &part : rig.parts) {
    Vec3 arm = part.nowCentre - r.wallTop;
    arm -= axis * arm.Dot(axis);
    turning += axis.Dot(arm.Cross(part.speed)) * part.mass;
    inertia += arm.LengthSq() * part.mass;
  }
  float now = inertia > 1e-6f ? turning / inertia : 0.0f;
  float asked = inertia > 1e-6f ? std::min(spin, r.mass * r.wallMoment / inertia) : 0.0f;
  float more = Clamp(asked - now, 0.0f, asked * dt / rig.tuned[TUNE_OVER_WALL_RISE]);
  // The turn carries its centre along the way by its height over the top.
  float gain = more * (r.own - r.wallTop).Dot(up);
  float on = Clamp(r.wallSpeed - r.velocity.Dot(r.wallWay) - gain, -std::max(gain, 0.0f), push * dt);
  // The change of speed and of turn over the step, as the accelerations that give it.
  Vec3 turn = axis * (more / dt), along = r.wallWay * (on / dt);
  PushOff carry(rig);
  for (size_t i = 0; i < rig.parts.size(); ++i)
    carry.give(int(i), turn.Cross(rig.parts[i].nowCentre - r.wallTop) + along, turn);
  carry.back(r.wallOn, r.wallTop);
}

}  // namespace

void endWall(Reflexes &r) {
  r.wallTime = -1;
  r.bits &= ~uint32_t(RAGDOLL_STATUS_OVER_WALL);
}

float wallAlong(const Rig &rig, Vec3 from, Vec3 way, Vec3 &normal) {
  float met = castNormal(rig, from, way, normal);
  return met >= 0 && std::abs(normal.Dot(upward())) <= rig.tuned[TUNE_OVER_WALL_LEVEL] ? met : -1.0f;
}

void meetWall(Rig &rig) {
  Reflexes &r = rig.reflexes;
  if (r.overWall <= 0 || r.wallTime >= 0) return;
  Vec3 up = upward(), way = flat(r.velocity, up);
  float speed = way.Length();
  if (speed < rig.tuned[TUNE_OVER_WALL_SPEED]) return;
  way /= speed;
  const RagdollPartState &pelvis = rig.parts[r.pelvis];
  // A body turns over a top below its centre of mass: one above it stops it.
  float reach = rig.tuned[TUNE_OVER_WALL_REACH], feet = feetHeight(rig, up), high = r.own.Dot(up);
  // Its face: the nearest met along the fall, from the lowest top it goes over up to the pelvis —
  // a wall lower than the pelvis is met below it.
  float lowest = feet + rig.tuned[TUNE_OVER_WALL_LOW], share = -1;
  for (int k = 0; k < WALL_CASTS; ++k) {
    Vec3 from = pelvis.nowCentre + up * ((lowest - pelvis.nowCentre.Dot(up)) * float(k) / float(WALL_CASTS - 1)), normal;
    float met = wallAlong(rig, from, way * reach, normal);
    if (met >= 0 && (share < 0 || met < share)) share = met;
  }
  if (share < 0) return;
  // Its top: cast down from its centre's height, just behind the face — `overWall.behind` of the
  // reach.
  Vec3 face = pelvis.nowCentre + way * (reach * share), above = face + way * (rig.tuned[TUNE_OVER_WALL_BEHIND] * reach);
  above += up * (high - above.Dot(up));
  float span = high - feet - rig.tuned[TUNE_OVER_WALL_LOW];
  if (span <= 0) return;
  Met top;
  float down = castScene(rig, above, up * -span, &top, up);
  // No top between its knees and its centre: too low to stop it, or too high to go over.
  if (down <= 0) return;
  r.wallOn = top;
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
  float push = rig.tuned[TUNE_OVER_WALL_PUSH] * r.overWall * pullOn(rig);
  carryOver(rig, rig.tuned[TUNE_OVER_WALL_SPIN] * r.overWall, push, up, dt);
  return true;
}

}  // namespace trillion
