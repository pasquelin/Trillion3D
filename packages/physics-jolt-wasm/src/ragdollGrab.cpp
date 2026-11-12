// The grab (`ragdollReflexes.h`, control law 10): a hand reaches for a point of a body or of the
// world — its arm swept there about its shoulder at the arm's speed, as one that aims — and lays its
// end on the surface its way there meets of what it grabs, come onto it from off it and slowing as
// a person lays a hand on a thing — or its tip on the point in the open —, grips once it has stopped
// where its end touches what it grabs by a joint that closes the hand there, lets go when it is
// pulled past its strength, and its arm, held by its muscles and the grip alone, bends to lift the
// body — or what it holds — by its pull. The end of the arm passes into what it grips, closed around
// it (`ragdollHolds`).
#include "ragdollArms.h"
#include "ragdollScene.h"

#include <Jolt/Physics/Body/BodyInterface.h>
#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Collision/CollideShape.h>
#include <Jolt/Physics/Constraints/FixedConstraint.h>
#include <Jolt/Physics/Constraints/PointConstraint.h>

using namespace JPH;

namespace trillion {

namespace {

/// The reaching shoulder's and elbow's muscle, multiples of the page's; how much of the way to
/// the grip a full pull draws the shoulder.
constexpr float GRAB_ARM = 2.5f, GRAB_ELBOW = 2.0f, PULL_SHARE = 0.8f;
/// How far off a surface a reaching arm holds its end while it sweeps there, in the end's widths,
/// how fast it lets it down onto it, in the speed its sweep closes at, and the least a standing
/// body takes to let it down that far, seconds: an arm swung in at its speed comes to rest in less.
constexpr float HOVER = 1.0f, LET_DOWN = 2.0f, LAND_TIME = 0.25f;
/// What hand `s`'s fast grip is listed as among what its rig carries (`Rig::carried`): `GRIPPED`
/// plus `s`, no joint the page made.
constexpr uint32_t GRIPPED = 0xFFFFFFF0u;
/// How far apart a hand and what it grabs still touch, metres: a hand resting on it, held off by
/// the contact's own margin.
constexpr float TOUCH = 0.01f;

/// What a hand reaching for a point of the world closes on: the static scenery, no sensor.
class Scenery final : public BodyFilter {
public:
  bool ShouldCollideLocked(const Body &other) const override { return other.IsStatic() && !other.IsSensor(); }
};

/// Of a reaching hand's touches, the one nearest `point` within `nearest` of it: where it touches,
/// on the end (`on`) and on the body (`at`), and that body.
class NearestTouch final : public CollideShapeCollector {
public:
  NearestTouch(Vec3 point, float nearest) : point(point), nearest(nearest) {}
  void AddHit(const CollideShapeResult &result) override {
    float off = (Vec3(result.mContactPointOn2) - point).Length();
    if (off > nearest) return;
    nearest = off;
    on = Vec3(result.mContactPointOn1);
    at = Vec3(result.mContactPointOn2);
    body = result.mBodyID2;
    found = true;
  }
  Vec3 point, on = Vec3::sZero(), at = Vec3::sZero();
  float nearest;
  BodyID body;
  bool found = false;
};

/// Where hand `s`'s grab point stands in the world now, and its velocity there; false when its
/// body is gone.
bool grabPoint(const Targets &t, int s, Vec3 &point, Vec3 &velocity) {
  point = t.grab[s];
  velocity = Vec3::sZero();
  if (t.grabBody[s].IsInvalid()) return true;
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), t.grabBody[s]);
  if (!lock.Succeeded()) return false;
  const Body &body = lock.GetBody();
  point = Vec3(body.GetWorldTransform() * t.grab[s]);
  velocity = body.GetPointVelocity(RVec3(point));
  return true;
}

/// Whether hand `s`'s grip holds fast a body that moves with the hand (a fixed joint), rather than
/// hanging from what holds it in place (a point joint).
bool gripsFast(const Targets &t, int s) { return t.grip[s]->GetSubType() == EConstraintSubType::Fixed; }

/// The turn of the trunk `arm` hangs from, as `pose` reads it.
Quat trunkTurn(const Rig &rig, const Arm &arm, Pose pose) {
  const RagdollPartState &trunk = rig.parts[rig.parts[arm.upper].parent];
  return pose == Pose::Aimed ? trunk.aimTurn : trunk.nowTurn;
}

/// Whether `body` moves with a hand of `rig` that grips it: free — dynamic, held by no joint of the
/// page, and no ragdoll's part, which its own joints move — and no heavier than the body.
bool movesWithHand(const Rig &rig, const Body &body) {
  if (!body.IsDynamic() || body.GetMotionPropertiesUnchecked()->GetInverseMass() * rig.reflexes.mass < 1) return false;
  uint32_t slot = world().engineOf[body.GetID().GetIndex()] & INDEX_MASK;
  return !world().slots[slot].part && !jointHolds(slot);
}

/// Grips: joins part `h` of `rig`, the end of arm `s`, at `on` to `body` (the world for none) at `at`
/// — the joint closes the hand there, what is left between the two gone over a few steps —, its
/// pull felt from none, solved after the body's own joints. A body that moves with the hand
/// (`movesWithHand`) is held fast as the two stand, its place and its turn in the hand kept — closed
/// on, the hand would snatch a light thing up to it —, and carried (`Rig::carried`) where the wrist
/// stands as it closes, before its trunk; anything else by a point the hand turns about. The
/// end passes into what it grips from then on (`ragdollHolds`). A part of a ragdoll the level of
/// detail paused is not closed on: it waits as it is.
void grip(Rig &rig, int s, int h, Vec3 on, Vec3 at, BodyID body) {
  Targets &t = rig.reflexes.targets;
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  Body *hand = locks.TryGetBody(rig.ragdoll->GetBodyID(h));
  Body *held = body.IsInvalid() ? &Body::sFixedToWorld : locks.TryGetBody(body);
  if (!hand || !held || (!body.IsInvalid() && ragdollPaused(world().engineOf[body.GetIndex()] & INDEX_MASK))) return;
  bool fast = movesWithHand(rig, *held);
  auto joined = [&](auto settings) {
    settings.mSpace = EConstraintSpace::WorldSpace;
    settings.mPoint1 = RVec3(fast ? at : on);
    settings.mPoint2 = RVec3(at);
    settings.mConstraintPriority = HOLD_PRIORITY;
    settings.mNumPositionStepsOverride = HOLD_POSITION_STEPS;
    return settings.Create(*hand, *held);
  };
  const Arm &arm = rig.reflexes.arms[s];
  const RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
  t.gripped[s] = trunkTurn(rig, arm, Pose::Loose).Conjugated() * (nowAt(lower, lower.tip) - nowAt(upper, upper.joint));
  t.grip[s] = fast ? joined(FixedConstraintSettings()) : joined(PointConstraintSettings());
  t.strain[s] = 0;
  world().system->AddConstraint(t.grip[s]);
  if (fast) rig.carried.push_back({held->GetID(), GRIPPED + uint32_t(s)});
  countHeld(held->GetID(), true);
  meetAnew(rig, s);
}

/// Whether part `h`, the end of hand `s`'s arm, touches what the hand grabs: the body named,
/// wherever on it — while its bounds and the end's are apart, it is asked nothing —; else the static scenery
/// its parts meet within `within` of `point` — its capsule farther from the point than that asks
/// the scene nothing. Where it touches nearest the point, on the end (`on`) and on that body
/// (`at`), and the body.
bool touched(const Rig &rig, int s, int h, Vec3 point, float within, Vec3 &on, Vec3 &at, BodyID &body) {
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  BodyLockRead lock(locks, rig.ragdoll->GetBodyID(h));
  if (!lock.Succeeded()) return false;
  const Body &part = lock.GetBody();
  CollideShapeSettings settings;
  settings.mMaxSeparationDistance = TOUCH;
  NearestTouch touch(point, within);
  BodyID named = rig.reflexes.targets.grabBody[s];
  if (named.IsInvalid()) {
    const RagdollPartState &end = rig.parts[h];
    Vec3 from = nowAt(end, end.endA), way = nowAt(end, end.endB) - from;
    float along = Clamp((point - from).Dot(way) / std::max(way.LengthSq(), 1e-9f), 0.0f, 1.0f);
    if ((from + way * along - point).Length() - end.radius > within) return false;
    MetByParts meets(rig.settings->mParts[0].mObjectLayer);
    world().system->GetNarrowPhaseQueryNoLock().CollideShape(part.GetShape(), Vec3::sReplicate(1.0f),
                                                             part.GetCenterOfMassTransform(), settings, RVec3::sZero(),
                                                             touch, {}, meets, Scenery());
  } else {
    // The page's body, whatever its layer.
    BodyLockRead other(locks, named);
    AABox bounds = part.GetWorldSpaceBounds();
    bounds.ExpandBy(Vec3::sReplicate(TOUCH));
    if (!other.Succeeded() || !bounds.Overlaps(other.GetBody().GetWorldSpaceBounds())) return false;
    const Body &held = other.GetBody();
    held.GetTransformedShape().CollideShape(part.GetShape(), Vec3::sReplicate(1.0f), part.GetCenterOfMassTransform(),
                                            settings, RVec3::sZero(), touch);
  }
  if (!touch.found) return false;
  on = touch.on;
  at = touch.at;
  body = touch.body;
  return true;
}

/// Where hand `s`, reaching from `shoulder` for `point`, lays its end, of radius `radius`: its cap's
/// centre `radius` off the surface its way to the point first meets of what it grabs — the body
/// named, whatever its layer; else the static scenery its parts meet —, the way going on `radius`
/// past the point so a point on that surface meets it (true), and the way out of that surface there
/// (`off`); else nowhere — nor from a shoulder inside what it grabs —: its tip goes to the point, in
/// the open (false). Its hold, critically damped, rests the cap there, pressing nothing in.
bool laidAt(const Rig &rig, int s, Vec3 shoulder, Vec3 point, float radius, Vec3 &centre, Vec3 &off) {
  BodyID body = rig.reflexes.targets.grabBody[s];
  bool named = !body.IsInvalid();
  Vec3 out = point - shoulder, way = out + out.NormalizedOr(Vec3::sZero()) * radius;
  RRayCast ray(RVec3(shoulder), way);
  RayCastResult hit;
  if (named) ++sceneCasts;
  else if (!castStatic(rig, shoulder, way, hit)) return false;
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), named ? body : hit.mBodyID);
  if (!lock.Succeeded()) return false;
  TransformedShape met = lock.GetBody().GetTransformedShape();
  if ((named && !met.CastRay(ray, hit)) || hit.mFraction <= 0) return false;
  RVec3 at = ray.GetPointOnRay(hit.mFraction);
  off = met.GetWorldSpaceSurfaceNormal(hit.mSubShapeID2, at);
  centre = Vec3(at) + off * radius;
  return true;
}

/// Poses `arm` from `shoulder` so its hand's tip reaches `point` — `back` short of it along its
/// end: the centre of its end's cap, for `back` its radius —, its elbow toward `pole`: the forearm
/// and the hand reach as one bone, the wrist on the way from the elbow to the point; aimed, the
/// hand is turned from the wrist onto the point.
void reachTip(Rig &rig, const Arm &arm, Vec3 shoulder, Vec3 point, Vec3 pole, Pose pose, float back) {
  float hand = arm.handLength;
  Vec3 elbow = middleJoint(shoulder, point, arm.upperLength, arm.lowerLength + hand - back, pole);
  Vec3 way = (point - elbow).NormalizedOr(Vec3::sAxisY());
  Vec3 wrist = wristFrom(rig, arm, shoulder, elbow + way * arm.lowerLength, pole, pose, 0.98f);
  if (hand <= 0 || pose != Pose::Aimed) return;
  RagdollPartState &part = rig.parts[arm.hand];
  aimAt(part, wrist, pointed(part, part.aimTurn, point - wrist));
}

/// The arm of hand `s`, which grips, its shoulder at `shoulder`: it opens once its pull — held fast,
/// its twist too, which the fingers hold across the hand's width —, felt over the body's reaction
/// time — a jerk spread as the fingers and the arm give —, passes its strength, none felt with no
/// strength set; its ends parted past twice `grab.near`, it opens and reaches again; else it is
/// posed toward where its hand is held — on a body that moves with it, where its wrist stood as it
/// closed, before its trunk —, bent by its pull to bring its shoulder to the hand — what
/// lifts the body or what it holds —, its elbow toward `pole`. Hanging from what holds it in place, its muscles
/// and the grip alone carry it: no hold draws it to the animation; holding fast what moves with
/// it, its hold carries it, and what it holds, where it gripped it.
void holdGrip(Rig &rig, int s, Vec3 shoulder, Vec3 pole, float dt, Pose pose) {
  Targets &t = rig.reflexes.targets;
  const Arm &arm = rig.reflexes.arms[s];
  // Its two ends parted — moved apart while it waited paused or asleep, or one put elsewhere at
  // once —, it opens and the hand reaches again, rather than the joint yanking them together; what
  // the ragdolls hold is read anew (`noteHeld`).
  const TwoBodyConstraint &joint = *t.grip[s];
  RVec3 on = joint.GetBody1()->GetCenterOfMassTransform() * joint.GetConstraintToBody1Matrix().GetTranslation();
  RVec3 at = joint.GetBody2()->GetCenterOfMassTransform() * joint.GetConstraintToBody2Matrix().GetTranslation();
  if (joint.GetEnabled() && Vec3(on - at).Length() > 2 * rig.tuned[TUNE_GRAB_NEAR]) {
    openGrips(rig, handBit(s));
    return noteHeld();
  }
  bool fast = gripsFast(t, s);
  if (t.grabStrength[s] > 0) {
    float felt = dt / std::max(reactionOf(rig), dt);
    float width = 2 * rig.parts[endOf(arm)].radius;
    float pull = fast ? jointPull(t.grip[s], FIXED) + jointTwist(t.grip[s], FIXED) / width : jointPull(t.grip[s], POINT);
    t.strain[s] += (pull / dt - t.strain[s]) * felt;
    if (t.strain[s] > t.grabStrength[s]) return releaseGrips(rig, handBit(s));
  }
  const RagdollPartState &lower = rig.parts[arm.lower];
  Vec3 wrist = fast ? shoulder + trunkTurn(rig, arm, pose) * t.gripped[s] : nowAt(lower, lower.tip);
  armFrom(rig, arm, shoulder, shoulder + (wrist - shoulder) * (1 - PULL_SHARE * t.pull[s]), pole, pose, 0.98f);
  float hang = rig.tuned[TUNE_GRAB_HANG] * t.pull[s];
  toneArm(rig, arm, hang, hang);
  if (fast) return;
  for (int i : {arm.upper, arm.lower, arm.hand})
    if (i >= 0) rig.parts[i].driveHold = 0;
}

/// Closes hand `s` on what it reaches for at `point`, moving at `moving`, its end laid toward `goal`
/// (`laidAt`), once stopped there — its tip slower than would carry it `grab.near` in a reaction
/// time —: where its end touches what it grabs (`touched`) — wherever on the body named; for a point
/// of the world, the static scenery within its hand's length, its end's radius and `grab.near` of
/// the point —; a point of the world in the open, on the point once its tip is `grab.near` of it.
/// Touching nothing, it asks the scene nothing again till its end or its goal has moved half a
/// `TOUCH`.
void closeOn(Rig &rig, int s, Vec3 point, Vec3 moving, Vec3 goal) {
  Targets &t = rig.reflexes.targets;
  const Arm &arm = rig.reflexes.arms[s];
  int h = endOf(arm);
  const RagdollPartState &end = rig.parts[h];
  float near = rig.tuned[TUNE_GRAB_NEAR];
  Vec3 tip = handTip(rig, arm), speed = end.speed + end.spin.Cross(tip - end.nowCentre) - moving;
  if (speed.Length() * reactionOf(rig) > near) return;
  constexpr float STILL = 0.25f * TOUCH * TOUCH;
  bool still = t.missed[s] && (end.nowCentre - t.missedEnd[s]).LengthSq() < STILL &&
               (goal - t.missedGoal[s]).LengthSq() < STILL;
  bool named = !t.grabBody[s].IsInvalid();
  float within = named ? FLT_MAX : arm.handLength + end.radius + near;
  Vec3 on = tip, at = point;
  BodyID body = t.grabBody[s];
  bool touches = !still && touched(rig, s, h, point, within, on, at, body);
  if (!still) {
    t.missed[s] = !touches;
    t.missedEnd[s] = end.nowCentre;
    t.missedGoal[s] = goal;
  }
  if (!touches && (named || (tip - point).Length() > near)) return;
  grip(rig, s, h, on, at, body);
}

}  // namespace

bool handHeld(const Rig &rig, int s) {
  const Targets &t = rig.reflexes.targets;
  if (rig.reflexes.arms[s].lower < 0) return false;
  return t.grip[s] ? !gripsFast(t, s) : (t.grabs & handBit(s)) && !t.far[s];
}

void releaseGrips(Rig &rig, uint32_t hands) {
  Targets &t = rig.reflexes.targets;
  bool held = false;
  for (int s = 0; s < 2; ++s) {
    if (!(hands & handBit(s))) continue;
    // What its grip closed on — a point of the world's grips the static body it touched —, counted
    // held as it closed (`countHeld`).
    held = held || (t.grip[s] && !t.grip[s]->GetBody2()->GetID().IsInvalid());
    if (!(t.grabs & handBit(s))) continue;
    held = held || !t.grabBody[s].IsInvalid();
    t.grabs &= ~handBit(s);
  }
  openGrips(rig, hands);
  // A grab let go of on a body, or a grip on one: whether a ragdoll still holds, grabs or carries
  // one.
  if (held) noteHeld();
}

void openGrips(Rig &rig, uint32_t hands) {
  Reflexes &r = rig.reflexes;
  Targets &t = r.targets;
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (int s = 0; s < 2; ++s) {
    if (!(hands & handBit(s)) || !t.grip[s]) continue;
    // What it held moves on its own again, asleep or not; so does the hand: each but under the level
    // of detail, which pauses it.
    const Body &held = *t.grip[s]->GetBody2();
    if (held.IsDynamic() && !ragdollPaused(uint32_t(held.GetUserData()) & INDEX_MASK))
      bodies.ActivateBody(held.GetID());
    if (rig.mode != RAGDOLL_ASLEEP) bodies.ActivateBody(t.grip[s]->GetBody1()->GetID());
    countHeld(held.GetID(), false);
    world().system->RemoveConstraint(t.grip[s]);
    t.grip[s] = nullptr;
    // Its arm reaches or aims anew from where it is (`sweepArm`).
    t.aiming[s] = false;
    meetAnew(rig, s);
    for (size_t i = rig.carried.size(); i-- > 0;)
      if (rig.carried[i].joint == GRIPPED + uint32_t(s)) rig.carried.erase(rig.carried.begin() + ptrdiff_t(i));
  }
}

float carriedLoad(const Rig &rig, BodyID body, float mass, Vec3 up, float weight) {
  const Targets &t = rig.reflexes.targets;
  // What a grip bore in the last step: the upward impulse it gave the body, over its weight's.
  float borne = 0;
  for (const Carried &carried : rig.carried) {
    if (carried.body != body) continue;
    if (carried.joint < GRIPPED || weight <= 0) return mass;
    const auto &fast = static_cast<const FixedConstraint &>(*t.grip[carried.joint - GRIPPED]);
    borne += std::max(fast.GetTotalLambdaPosition().Dot(up), 0.0f) / weight;
  }
  return std::min(borne, mass);
}

void meetAnew(Rig &rig, int s) {
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (int i : {rig.reflexes.arms[s].lower, rig.reflexes.arms[s].hand})
    if (i >= 0) bodies.InvalidateContactCache(rig.ragdoll->GetBodyID(i));
}

bool hangs(const Rig &rig) {
  const Targets &t = rig.reflexes.targets;
  bool gripping = false;
  for (int s = 0; s < 2; ++s) {
    if (t.grip[s] && gripsFast(t, s)) return false;
    gripping = gripping || t.grip[s];
  }
  return gripping;
}

uint32_t handStatus(const Rig &rig) {
  const Targets &t = rig.reflexes.targets;
  uint32_t bits = t.reachedAt == world().step ? uint32_t(RAGDOLL_STATUS_REACHING) : 0u;
  if (t.grip[0]) bits |= RAGDOLL_STATUS_GRIPPING | RAGDOLL_STATUS_LEFT_GRIPPING;
  if (t.grip[1]) bits |= RAGDOLL_STATUS_GRIPPING | RAGDOLL_STATUS_RIGHT_GRIPPING;
  return bits;
}

void pauseGrips(Rig &rig, bool paused) {
  Targets &t = rig.reflexes.targets;
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  // A part of a ragdoll paused: enabled, a joint on it would have Jolt wake it.
  auto pausedPart = [](const Body &body) {
    return !body.GetID().IsInvalid() && ragdollPaused(world().engineOf[body.GetID().GetIndex()] & INDEX_MASK);
  };
  for (int s = 0; s < 2; ++s) {
    bool on = t.grip[s] && !paused && !pausedPart(*t.grip[s]->GetBody2());
    if (!t.grip[s] || t.grip[s]->GetEnabled() == on) continue;
    t.grip[s]->SetEnabled(on);
    // What it holds fast is paused with it.
    if (paused && gripsFast(t, s)) bodies.DeactivateBody(t.grip[s]->GetBody2()->GetID());
  }
  // The joints on its parts wait with it: the page's, and another ragdoll's grips.
  bool held = false;
  for (const RagdollPartState &part : rig.parts) {
    pauseJointsOn(part.slot);
    held = held || world().slots[part.slot].held;
  }
  if (!held) return;
  for (Rig &other : allRigs())
    for (int s = 0; other.ragdoll && &other != &rig && other.mode != RAGDOLL_ASLEEP && s < 2; ++s)
      if (const Ref<TwoBodyConstraint> &grip = other.reflexes.targets.grip[s]; grip)
        grip->SetEnabled(!pausedPart(*grip->GetBody2()));
}

void redriveHolders(BodyID body) {
  for (Rig &rig : allRigs())
    for (int s = 0; rig.ragdoll && s < 2; ++s)
      if (const Ref<TwoBodyConstraint> &grip = rig.reflexes.targets.grip[s]; grip && grip->GetBody2()->GetID() == body)
        rig.redrive = true;
}

bool grabStep(Rig &rig, float dt, Pose pose) {
  Reflexes &r = rig.reflexes;
  Targets &t = r.targets;
  if (!t.grabs && !t.grip[0] && !t.grip[1]) return false;
  const RagdollPartState &pelvis = rig.parts[r.pelvis];
  Vec3 right = (pose == Pose::Aimed ? pelvis.aimTurn : pelvis.nowTurn) * r.right, up = upward();
  float reach = rig.tuned[TUNE_GRAB_REACH];
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    if (arm.lower < 0 || (!t.grip[s] && !(t.grabs & handBit(s)))) continue;
    Vec3 shoulder = shoulderOf(rig, arm, pose), pole = right * (s ? 0.5f : -0.5f) - up;
    if (t.grip[s]) {
      holdGrip(rig, s, shoulder, pole, dt, pose);
      continue;
    }
    Vec3 point, moving;
    if (!grabPoint(t, s, point, moving)) continue;
    // A point out of reach is reached for along its way, never gripped: the arm stretched toward it
    // goes with the body (`handHeld`). Within reach, the end is laid on what it grabs (`laidAt`).
    Vec3 out = point - shoulder, goal = point, off = Vec3::sZero();
    bool within = out.Length() <= reach;
    t.far[s] = !within;
    if (within) t.reachedAt = world().step;
    float radius = rig.parts[endOf(arm)].radius;
    bool laid = within && laidAt(rig, s, shoulder, point, radius, goal, off);
    // The arm sweeps there about its shoulder at its own speed (`sweepArm`) — put there at once, its
    // hold threw its end at what it grabs and knocked it away —, and its end comes onto a surface
    // from off it: held `HOVER` of its width off along the surface's way out while the arm sweeps,
    // let down `LET_DOWN` times as fast as the sweep closes, its speed gone as it lands. On its
    // feet it takes `LAND_TIME` at least to come down that far: what its swing carried its arm past
    // its place is spent by then, and it lands where it was asked.
    Vec3 to = (within ? goal : shoulder + out.Normalized() * reach) - shoulder;
    float length = to.Length(), high = HOVER * 2 * radius;
    Vec3 want = to.NormalizedOr(-up);
    float lowest = laid && pose == Pose::Aimed && t.aiming[s] ? t.hover[s] - high * dt / LAND_TIME : 0.0f;
    if (!sweepArm(rig, s, want, dt)) t.settled = false;
    t.hover[s] = std::max(std::min(high, LET_DOWN * (t.aimWay[s] - want).Length() * length), lowest);
    Vec3 held = to + off * t.hover[s];
    reachTip(rig, arm, shoulder, shoulder + Quat::sFromTo(want, t.aimWay[s]) * held, pole, pose, laid ? radius : 0.0f);
    toneArm(rig, arm, GRAB_ARM, GRAB_ELBOW);
    if (!within) continue;
    closeOn(rig, s, point, moving, goal);
    // Closed, its arm is its grip's from this step: left as it reached, the stance would move it
    // whole with the body (`centreStance`) and jerk what it has just closed on by as far.
    if (t.grip[s]) holdGrip(rig, s, shoulder, pole, dt, pose);
  }
  return t.grip[0] || t.grip[1];
}

}  // namespace trillion
