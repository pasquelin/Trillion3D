// The fall's reflexes (`ragdollReflexes.h`, control laws 2 and 3): the impact predicted along the
// chest's and the head's ballistic paths through the scene, the hands reaching for it, elbows soft,
// the head guarded by the arms and the chin dropped when it would strike first or was hit.
#include "ragdollShared.h"
#include "terrain.h"

#include <Jolt/Physics/Body/BodyFilter.h>
#include <Jolt/Physics/Collision/CastResult.h>
#include <Jolt/Physics/Collision/NarrowPhaseQuery.h>
#include <Jolt/Physics/Collision/RayCast.h>

using namespace JPH;

namespace trillion {

namespace {

/// A falling body's muscle, a share of the page's: its shape kept loosely, its knees giving.
constexpr float FALL_TONE = 0.35f;
/// How far ahead the impact is predicted, seconds, in how many chords of the path.
constexpr float PREDICT_TIME = 1.0f;
constexpr int PREDICT_CHORDS = 2;
/// The bracing shoulders' and elbows' muscle at brace 1, the elbows' once the impact comes; the
/// share of an arm's length a hand reaches to; seconds before the impact the elbows give.
constexpr float BRACE_ARM = 2.5f, BRACE_ELBOW = 1.0f, ELBOW_SOFT = 0.3f;
constexpr float BRACE_REACH = 0.95f, BRACE_SOON = 0.1f;
/// The head is guarded when its impact comes within these seconds and no later than the chest's
/// by the slack; the chin drops this far, radians; the hands stand this far past the head, metres.
constexpr float PROTECT_TIME = 0.8f, HEAD_FIRST_SLACK = 0.03f, CHIN = 0.6f, GUARD_AHEAD = 0.12f;
/// A hand this close to the ground's height, metres, has braced.
constexpr float TOUCH = 0.03f;
/// Landed: slower than this, m/s, for this long, s, once fallen or this long into the fall.
constexpr float LAND_SPEED = 0.5f, LAND_TIME = 0.25f, FALL_LONGEST = 3.0f;

/// The object layers a ragdoll's parts collide with: what the fall strikes.
class MetByParts final : public ObjectLayerFilter {
public:
  explicit MetByParts(ObjectLayer layer) : layer(layer) {}
  bool ShouldCollide(ObjectLayer other) const override { return takenLayers(layer, other) == Meeting::Block; }

private:
  ObjectLayer layer;
};

/// Every body but its model's own: its parts, and the static bodies of its collision group, which
/// its parts never meet (`ragdoll.cpp`) — no fall strikes them either.
class NotItsOwn final : public BodyFilter {
public:
  explicit NotItsOwn(CollisionGroup::GroupID own) : own(own) {}
  bool ShouldCollideLocked(const Body &body) const override { return body.GetCollisionGroup().GetGroupID() != own; }

private:
  CollisionGroup::GroupID own;
};

/// When the ballistic path from `from` at `speed` meets what the ragdoll collides with, seconds
/// (-1: not within `PREDICT_TIME`), and where (`point`).
float impactOf(const Rig &rig, Vec3 from, Vec3 speed, Vec3 &point) {
  const RagdollSettings::Part &settings = rig.settings->mParts[0];
  MetByParts layers(settings.mObjectLayer);
  NotItsOwn others(CollisionGroup::GroupID(rig.owner));
  const NarrowPhaseQuery &query = world().system->GetNarrowPhaseQueryNoLock();
  Vec3 gravity = world().system->GetGravity(), start = from;
  float t0 = 0;
  for (int k = 1; k <= PREDICT_CHORDS; ++k) {
    float t1 = PREDICT_TIME * float(k) / PREDICT_CHORDS;
    Vec3 end = from + speed * t1 + gravity * (0.5f * t1 * t1);
    RayCastResult hit;
    // A terrain's hole is no impact: the body falls through it (`terrain.cpp`).
    if (castRayPastHoles(query, RRayCast(RVec3(start), end - start), hit, layers, others)) {
      point = start + (end - start) * hit.mFraction;
      return t0 + (t1 - t0) * hit.mFraction;
    }
    start = end;
    t0 = t1;
  }
  return -1;
}

/// The world turns of `arm` reaching its forearm's tip for `goal` from `shoulder` — at most
/// `BRACE_REACH` of its length —, its elbow toward `pole`, each turned the least from the turns
/// given in `upper` and `lower`. Returns the elbow.
Vec3 reach(const Rig &rig, const Arm &arm, Vec3 shoulder, Vec3 goal, Vec3 pole, Quat &upper, Quat &lower) {
  float length = BRACE_REACH * (arm.upperLength + arm.lowerLength);
  Vec3 out = goal - shoulder;
  if (out.Length() > length) goal = shoulder + out.Normalized() * length;
  Vec3 elbow = middleJoint(shoulder, goal, arm.upperLength, arm.lowerLength, pole);
  upper = pointed(rig.parts[arm.upper], upper, elbow - shoulder);
  lower = pointed(rig.parts[arm.lower], lower, goal - elbow);
  return elbow;
}

/// Where arm `s`'s hand guards the head, centred `head`, on the side `toward`, the body's right
/// `right`: beside it, `GUARD_AHEAD` past it.
Vec3 guardOf(const RagdollPartState &head, Vec3 centre, Vec3 toward, Vec3 right, float side) {
  return centre + toward * (head.radius + GUARD_AHEAD) + right * (side * (head.radius + GUARD_AHEAD * 0.5f));
}

/// The body's right in the world now.
Vec3 rightNow(const Rig &rig) { return rig.parts[rig.reflexes.pelvis].nowTurn * rig.reflexes.right; }

/// The tip of `arm`'s hand where it stands now: its hand's, else its forearm's (`lower` found).
Vec3 handTip(const Rig &rig, const Arm &arm) {
  const RagdollPartState &end = rig.parts[arm.hand >= 0 ? arm.hand : arm.lower];
  return nowAt(end, end.tip);
}

/// Drops the chin by `weight` of `CHIN`: the head's motor target, and its aim, turned forward about
/// the body's right in its own frame, its muscle at least `weight` of the page's.
void dropChin(Rig &rig, float weight) {
  if (rig.reflexes.head < 0 || weight <= 0) return;
  RagdollPartState &head = rig.parts[rig.reflexes.head];
  Quat chin = Quat::sRotation((head.nowTurn.Conjugated() * rightNow(rig)).NormalizedOr(Vec3::sAxisX()), -CHIN * weight);
  head.local = (head.local * chin).Normalized();
  head.aimTurn = (head.aimTurn * chin).Normalized();
  head.driveMuscle = std::max(head.driveMuscle, head.muscle * weight);
}

/// Each arm of the falling `rig` toward its brace goal — the chest's impact beside its shoulder,
/// led along the fall by the chest's height as a toppling body lands —, its guard's by `guard` of
/// the way, its muscles from the fall's `tone` toward the brace's by `weight`.
void reachInFall(Rig &rig, float tone, float weight, float guard, Vec3 up) {
  Reflexes &r = rig.reflexes;
  if (weight <= 0) return;
  Vec3 right = rightNow(rig), front = rig.parts[r.pelvis].nowTurn * r.front;
  const RagdollPartState &chest = rig.parts[r.chest];
  float height = std::max(0.0f, (chest.nowCentre - r.impact).Dot(up));
  Vec3 lead = flat(chest.speed, up) / std::max(chest.speed.Length(), 0.1f) * height;
  Vec3 fallWay = (flat(r.velocity, up).NormalizedOr(flat(front, up)) - up).NormalizedOr(-up);
  Vec3 toward = r.headTime >= 0 && r.head >= 0 ? (r.headImpact - rig.parts[r.head].nowCentre).NormalizedOr(-up) : r.hitFrom;
  bool soon = r.impactTime >= 0 && r.impactTime < BRACE_SOON;
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    if (arm.lower < 0) continue;
    RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
    Vec3 shoulder = nowAt(upper, upper.joint);
    Vec3 brace = r.impactTime >= 0 ? r.impact + lead + flat(shoulder - chest.nowCentre, up)
                                   : shoulder + fallWay * (arm.upperLength + arm.lowerLength);
    // Braced, a hand reaches no more for an impact re-predicted ahead of the moving chest, out of
    // the arm's reach, which swung it up: it is pressed onto the ground where it stands, there when
    // the chest lands.
    if (r.bits & RAGDOLL_STATUS_BRACED) {
      Vec3 tip = handTip(rig, arm);
      brace = tip - up * (tip - r.impact).Dot(up);
    }
    float side = s ? 1.0f : -1.0f;
    Vec3 goal = brace, pole = right * side - front;
    if (guard > 0 && r.head >= 0) {
      goal = brace + (guardOf(rig.parts[r.head], rig.parts[r.head].nowCentre, toward, right, side) - brace) * guard;
      pole = right * side - toward * guard;
    }
    Quat upperTurn = upper.nowTurn, lowerTurn = lower.nowTurn;
    (void)reach(rig, arm, shoulder, goal, pole, upperTurn, lowerTurn);
    upper.local = (rig.parts[upper.parent].nowTurn.Conjugated() * upperTurn).Normalized();
    lower.local = (upper.nowTurn.Conjugated() * lowerTurn).Normalized();
    upper.driveMuscle = upper.muscle * (tone + (BRACE_ARM - tone) * weight);
    float elbow = (r.bits & RAGDOLL_STATUS_BRACED) || soon ? ELBOW_SOFT : BRACE_ELBOW;
    lower.driveMuscle = lower.muscle * (tone + (elbow - tone) * weight);
  }
}

/// Whether a hand of `rig` touches the ground its fall predicted.
bool handDown(const Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  for (const Arm &arm : r.arms)
    if (arm.lower >= 0 && (handTip(rig, arm) - r.impact).Dot(up) < TOUCH) return true;
  return false;
}

}  // namespace

void fall(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  float tone = rig.mode == RAGDOLL_ACTIVE ? FALL_TONE : 0.0f;
  // Falling, no part is the animation's: each is simulated, held by its muscle alone.
  for (RagdollPartState &part : rig.parts) {
    part.driveMuscle = part.muscle * tone;
    part.driveHold = 0;
    part.driveKinematic = false;
  }
  Vec3 up = upward();
  bool fallen = (rig.status & RAGDOLL_STATUS_FALLEN) != 0;
  r.slow = (fallen || r.time > FALL_LONGEST) && r.velocity.Length() < LAND_SPEED ? r.slow + dt : 0;
  if (r.slow > LAND_TIME) return beginLying(rig);
  if (r.brace <= 0 && r.protectHead <= 0) return;
  const RagdollPartState &chest = rig.parts[r.chest];
  r.impactTime = impactOf(rig, chest.nowCentre, chest.speed, r.impact);
  r.headTime = r.head >= 0 ? impactOf(rig, rig.parts[r.head].nowCentre, rig.parts[r.head].speed, r.headImpact) : -1;
  bool headFirst = r.headTime >= 0 && r.headTime < PROTECT_TIME && (r.impactTime < 0 || r.headTime <= r.impactTime + HEAD_FIRST_SLACK);
  float guard = r.protectHead * (headFirst || r.headHit > 0 ? 1.0f : 0.0f);
  reachInFall(rig, tone, std::max(r.brace, guard), guard, up);
  dropChin(rig, guard);
  if (r.brace > 0 && r.impactTime >= 0 && handDown(rig, up)) r.bits |= RAGDOLL_STATUS_BRACED;
}

void guardStanding(Rig &rig) {
  Reflexes &r = rig.reflexes;
  if (r.headHit <= 0 || r.protectHead <= 0 || r.head < 0) return;
  Vec3 right = rig.parts[r.pelvis].aimTurn * r.right;
  const RagdollPartState &head = rig.parts[r.head];
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    if (arm.lower < 0) continue;
    RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
    float side = s ? 1.0f : -1.0f;
    Vec3 shoulder = aimedAt(rig.parts[upper.parent], upper.onParent);
    Vec3 goal = guardOf(head, aimedAt(head, head.centre), r.hitFrom, right, side);
    Quat upperTurn = upper.atTurn, lowerTurn = lower.atTurn;
    Vec3 elbow = reach(rig, arm, shoulder, goal, right * side - r.hitFrom, upperTurn, lowerTurn);
    aimAt(upper, shoulder, upperTurn);
    aimAt(lower, elbow, lowerTurn);
    upper.driveMuscle = upper.muscle * BRACE_ARM * r.protectHead;
    if (arm.hand < 0) continue;
    RagdollPartState &hand = rig.parts[arm.hand];
    aimAt(hand, aimedAt(lower, hand.onParent), (lowerTurn * lower.atTurn.Conjugated() * hand.atTurn).Normalized());
  }
  dropChin(rig, r.protectHead);
}

}  // namespace trillion
