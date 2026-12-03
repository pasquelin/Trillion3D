// The grab (`ragdollReflexes.h`, control law 10): a hand reaches for a point of a body or of the
// world — its arm swept there about its shoulder at the arm's speed, as one that aims — and lays its
// end on the surface its way there meets of what it grabs, come onto it from off it and slowing as
// a person lays a hand on a thing — or its tip on the point in the open —, reaches on while it
// rests short of it touching nothing, grips once it has stopped where its end touches what it
// grabs by a joint that closes the hand there, lets go when it is pulled past what the hand holds
// — its body's weight's share as `grip.load` says, none as made; tiring at `grip.tire` —, or past
// the page's strength, and its arm, held by its muscles and the grip alone, bends to lift the body
// — or what it holds — by its pull. The end of the arm passes into what it grips, closed around it
// (`ragdollHolds`).
#include "ragdollArms.h"
#include "ragdollScene.h"

#include <Jolt/Physics/Body/BodyInterface.h>
#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Collision/CollideShape.h>
#include <Jolt/Physics/Collision/CollisionCollectorImpl.h>
#include <Jolt/Physics/Collision/Shape/SphereShape.h>
#include <Jolt/Physics/Collision/ShapeCast.h>
#include <Jolt/Physics/Constraints/FixedConstraint.h>
#include <Jolt/Physics/Constraints/PointConstraint.h>

using namespace JPH;

namespace trillion {

namespace {

/// What hand `s`'s fast grip is listed as among what its rig carries (`Rig::carried`): `GRIPPED`
/// plus `s`, no joint the page made.
constexpr uint32_t GRIPPED = 0xFFFFFFF0u;
/// How far apart a hand and what it grabs still touch, metres: a hand resting on it, held off by
/// the contact's own margin.
constexpr float TOUCH = 0.01f;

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

/// The turn of the trunk `arm` hangs from, as `pose` reads it.
Quat trunkTurn(const Rig &rig, const Arm &arm, Pose pose) { return turnAs(rig.parts[rig.parts[arm.upper].parent], pose); }

/// Whether `id` is a part of a ragdoll the level of detail pauses: enabled, a joint on it would
/// have Jolt wake it.
bool pausedBody(BodyID id) { return !id.IsInvalid() && ragdollPaused(slotIndexOf(id)); }

/// Whether hand `s` of `rig`, gripping `body`, holds it fast: a free body — dynamic, held by no
/// joint of the page, and no ragdoll's part, which its own joints move — no heavier than the body;
/// for a grab an act took to bear what it closes on (`Targets::carries`), whatever it weighs: what
/// the hand moves of it is its arm's strength's to say (`bearsAtMost`, its muscles), a load past it
/// strained on. A page's grab of a heavier one hangs from it (`standsFirm`).
bool holdsFast(const Rig &rig, int s, const Body &body) {
  if (!body.IsDynamic()) return false;
  bool bears = (rig.reflexes.targets.carries & handBit(s)) != 0;
  if (!bears && standsFirm(rig, body)) return false;
  uint32_t slot = slotIndexOf(body.GetID());
  return !world().slots[slot].part && !jointHolds(slot);
}

/// Rests a hand's `endurance` over `seconds` (none for less): whole again from spent over
/// `grip.rest` (law 10).
void restHand(const Rig &rig, float &endurance, float seconds) {
  endurance = std::min(1.0f, endurance + std::max(seconds, 0.0f) / std::max(rig.tuned[TUNE_GRIP_REST], 1e-3f));
}

/// The lever a weight hanging at `hand` turns the joint at the start of `part` by: how far that
/// joint stands from it across `up`.
float leverOf(const RagdollPartState &part, Vec3 hand, Vec3 up) { return flat(hand - nowAt(part, part.joint), up).Length(); }

/// Loads the shoulder and the elbow of `arm` with what its grip bears, `borne` kg hanging at its
/// hand: each joint's muscle at least what gives that weight's torque about it (`muscleFor`, its
/// lever `leverOf`), no more than the page's — past it the arm gives and the load sinks —, weakened
/// as its body is (`weaken`, `yieldHits`); those joints bear it, their motors giving their torque
/// within `muscle.give` of their targets (`RagdollPartState::bearing`). Its hand's hold keeps its
/// own stiffness: the arm carries.
void bearLoad(Rig &rig, const Arm &arm, float borne, Vec3 up) {
  float weight = borne * world().system->GetGravity().Length();
  Vec3 hand = handTip(rig, arm);
  for (int i : {arm.upper, arm.lower}) {
    RagdollPartState &part = rig.parts[i];
    part.driveMuscle = std::max(part.driveMuscle, std::min(muscleFor(rig, part, weight * leverOf(part, hand, up)), part.muscle));
    part.bearing = 1;
  }
}

/// Has the contacts of arm `s`'s forearm and hand found anew: what its end grips it passes into,
/// what it lets go of it meets again (`ragdollHolds`).
void meetAnew(Rig &rig, int s) {
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (int i : {rig.reflexes.arms[s].lower, rig.reflexes.arms[s].hand})
    if (i >= 0) bodies.InvalidateContactCache(rig.ragdoll->GetBodyID(i));
}

/// The impulse hand `s`'s grip of `t` — fast or by a point (`Targets::fast`) — gave what it grips at
/// the last step, N·s: what the hand was given back, the other way.
Vec3 gripImpulse(const Targets &t, int s) {
  if (t.fast[s]) return static_cast<const FixedConstraint &>(*t.grip[s]).GetTotalLambdaPosition();
  return static_cast<const PointConstraint &>(*t.grip[s]).GetTotalLambdaPosition();
}

/// Poses the gripping arm `s`, its shoulder at `shoulder`, toward where its hand is held — on a body
/// that moves with it, or on another ragdoll's part an act holds so at this step (`Acts::steer`),
/// where its wrist stood as it closed, before its trunk; else where it is —, bent by `pull` from 0
/// to 1 to bring its shoulder `grab.pullShare` of the way to the hand at 1 — what lifts the body or
/// what it holds —, its elbow toward `pole`.
void pullArm(Rig &rig, int s, Vec3 shoulder, Vec3 pole, float pull, Pose pose) {
  const Targets &t = rig.reflexes.targets;
  const Arm &arm = rig.reflexes.arms[s];
  bool held = t.fast[s] || (rig.reflexes.acts.steer & handBit(s));
  Vec3 wrist = held ? shoulder + trunkTurn(rig, arm, pose) * t.gripped[s] : wristNow(rig, arm);
  armFrom(rig, arm, shoulder, shoulder + (wrist - shoulder) * (1 - rig.tuned[TUNE_GRAB_PULL_SHARE] * pull), pole, pose,
          rig.tuned[TUNE_AIM_STRAIGHT]);
}

/// Grips: joins part `h` of `rig`, the end of arm `s`, at `on` to `body` (the world for none) at `at`
/// — the joint closes the hand there, what is left between the two gone over a few steps —, its
/// pull felt from none, solved after the body's own joints. A body it holds fast (`holdsFast`) is
/// held as the two stand, its place and its turn in the hand kept — closed on, the hand would
/// snatch a light thing up to it —, and carried (`Rig::carried`) where the wrist
/// stands as it closes, before its trunk; anything else by a point the hand turns about. The
/// end alone passes into what it grips from then on (`ragdollHolds`) — what it carries meets its
/// chest and its forearms —, and the hand rested for as long as it gripped nothing
/// (`Targets::freed`). A part of a ragdoll the level of detail paused is not closed on: it waits
/// as it is.
void grip(Rig &rig, int s, int h, Vec3 on, Vec3 at, BodyID body) {
  Targets &t = rig.reflexes.targets;
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  Body *hand = locks.TryGetBody(rig.ragdoll->GetBodyID(h));
  Body *held = body.IsInvalid() ? &Body::sFixedToWorld : locks.TryGetBody(body);
  if (!hand || !held || pausedBody(body)) return;
  bool fast = holdsFast(rig, s, *held);
  auto joined = [&](auto settings) {
    settings.mSpace = EConstraintSpace::WorldSpace;
    settings.mPoint1 = RVec3(fast ? at : on);
    settings.mPoint2 = RVec3(at);
    settings.mConstraintPriority = HOLD_PRIORITY;
    settings.mNumPositionStepsOverride = HOLD_POSITION_STEPS;
    return settings.Create(*hand, *held);
  };
  holdWristAt(rig, s, wristNow(rig, rig.reflexes.arms[s]), Pose::Loose);
  t.grip[s] = fast ? joined(FixedConstraintSettings()) : joined(PointConstraintSettings());
  t.fast[s] = fast;
  t.strain[s] = t.borne[s] = 0;
  restHand(rig, t.endurance[s], float(world().time - t.freed[s]));
  world().system->AddConstraint(t.grip[s]);
  countHeld(held->GetID(), true);
  meetAnew(rig, s);
  // What it holds fast it carries; a part of another ragdoll it holds by a point is a load as well:
  // what its grip bears of that body is counted in its balance where it holds it (`carriedLoad`),
  // and the other lists the hand that holds it (`Rig::holders`) — but for a part torn off it, a
  // free limb (`ragdollTear.cpp`).
  uint32_t slot = body.IsInvalid() ? 0u : slotIndexOf(body);
  Rig *other = body.IsInvalid() ? nullptr : rigOfSlot(slot);
  if (other == &rig || (other && other->parts[size_t(rankOfSlot(*other, slot))].torn)) other = nullptr;
  if (!fast && !other) return;
  rig.carried.push_back({held->GetID(), GRIPPED + uint32_t(s), h, other ? rigIndex(*other) : NO_RIG});
  if (other) other->holders.push_back({rigIndex(rig), s});
}

/// Whether part `h`, the end of a hand's arm, touches what the hand grabs: the body `named`,
/// wherever on it — while its bounds and the end's are apart, it is asked nothing —; else (none) the
/// static scenery its parts meet (`StaticOfScene`), the one it is laid on (`laidAt`), within `within`
/// of `point` — its capsule farther from the point than that asks the scene nothing. Where it
/// touches nearest the point, on the end (`on`) and on that body (`at`), and the body.
bool touched(const Rig &rig, int h, BodyID named, Vec3 point, float within, Vec3 &on, Vec3 &at, BodyID &body) {
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  BodyLockRead lock(locks, rig.ragdoll->GetBodyID(h));
  if (!lock.Succeeded()) return false;
  const Body &part = lock.GetBody();
  CollideShapeSettings settings;
  settings.mMaxSeparationDistance = TOUCH;
  NearestTouch touch(point, within);
  if (named.IsInvalid()) {
    const RagdollPartState &end = rig.parts[h];
    if ((nearestOnAxis(end, point, Pose::Loose) - point).Length() - end.radius > within) return false;
    MetByParts meets(rig.settings->mParts[0].mObjectLayer);
    world().system->GetNarrowPhaseQueryNoLock().CollideShape(part.GetShape(), Vec3::sReplicate(1.0f),
                                                             part.GetCenterOfMassTransform(), settings, RVec3::sZero(),
                                                             touch, {}, meets, StaticOfScene(rig));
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

/// Body `id`'s shape as it stands, whatever its layer, in `met`; false for a body gone.
bool shapeAt(BodyID id, TransformedShape &met) {
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), id);
  if (lock.Succeeded()) met = lock.GetBody().GetTransformedShape();
  return lock.Succeeded();
}

/// Casts `ray` at `met`, one body's shape as it stands (`shapeAt`), alone (`sceneCasts`): whether
/// it meets it past its start — where, in `hit`.
bool castBody(const TransformedShape &met, const RRayCast &ray, RayCastResult &hit) {
  ++sceneCasts;
  return met.CastRay(ray, hit) && hit.mFraction > 0;
}

/// Where hand `s`, reaching from `shoulder` for `point`, lays its end, of radius `radius`: its cap's
/// centre `radius` off the surface its way to the point first meets of what it grabs — the body
/// named, whatever its layer; else the static scenery its parts meet (`castStatic`), the one it
/// closes on (`touched`) —, the way going on `radius` past the point so a point on that surface
/// meets it (true), and the way out of that surface there (`off`); else nowhere — nor from a
/// shoulder inside what it grabs —: its tip goes to the point, in the open (false). Its hold,
/// critically damped, rests the cap there, pressing nothing in.
bool laidAt(const Rig &rig, int s, Vec3 shoulder, Vec3 point, float radius, Vec3 &centre, Vec3 &off) {
  BodyID body = rig.reflexes.targets.grabBody[s];
  Vec3 out = point - shoulder, way = out + out.NormalizedOr(Vec3::sZero()) * radius;
  RRayCast ray(RVec3(shoulder), way);
  RayCastResult hit;
  TransformedShape met;
  bool named = !body.IsInvalid();
  if (!named && !castStatic(rig, shoulder, way, hit)) return false;
  if (!shapeAt(named ? body : hit.mBodyID, met)) return false;
  if (named ? !castBody(met, ray, hit) : hit.mFraction <= 0) return false;
  RVec3 at = ray.GetPointOnRay(hit.mFraction);
  off = met.GetWorldSpaceSurfaceNormal(hit.mSubShapeID2, at);
  centre = Vec3(at) + off * radius;
  return true;
}

/// The cap a hand's end is swept along its way as (`meetsElsewhere`): a sphere of unit radius, its
/// scale that end's radius; made once.
const Shape &capShape() {
  static const RefConst<Shape> cap = new SphereShape(1.0f);
  return *cap;
}

/// Whether hand `s`, its end of radius `radius`, reaching from `shoulder` for `point` on the body
/// it grabs, would come onto that body elsewhere than at its point: its end's cap, swept from the
/// shoulder along its way there, first touches the body farther from the point than the point
/// stands within it, by more than that radius — how deep it stands read under the face its way
/// leaves the body by, a cast back along that way from past the body's bounds; none for a point on
/// that face, out of it, or off a way that passes the body by. A cap that touches the body nowhere
/// on its way, at its point, or on the surface over a point deeper in it — over another's belt —,
/// comes onto nothing else; nor does one reaching for a point of the world.
bool meetsElsewhere(const Rig &rig, int s, Vec3 shoulder, Vec3 point, float radius) {
  BodyID body = rig.reflexes.targets.grabBody[s];
  TransformedShape met;
  if (body.IsInvalid() || !shapeAt(body, met)) return false;
  Vec3 out = point - shoulder, way = out.NormalizedOr(Vec3::sZero());
  RMat44 from = RMat44::sTranslation(RVec3(shoulder));
  RShapeCast sweep(&capShape(), Vec3::sReplicate(radius), from, out);
  ClosestHitCollisionCollector<CastShapeCollector> first;
  ++sceneCasts;
  met.CastShape(sweep, ShapeCastSettings(), RVec3::sZero(), first);
  if (!first.HadHit() || first.mHit.mFraction <= 0) return false;
  float off = (Vec3(first.mHit.mContactPointOn2) - point).Length(), deep = 0;
  if (off <= radius) return false;
  float past = met.GetWorldSpaceBounds().GetSize().Length() + radius;
  RRayCast back(RVec3(point + way * past), way * -(past + out.Length()));
  RayCastResult hit;
  if (castBody(met, back, hit)) {
    RVec3 leaves = back.GetPointOnRay(hit.mFraction);
    deep = (Vec3(leaves) - point).Dot(met.GetWorldSpaceSurfaceNormal(hit.mSubShapeID2, leaves));
  }
  return off > std::max(deep, 0.0f) + radius;
}

/// Poses `arm` from `shoulder` so its hand's tip reaches `point` — `back` short of it along its
/// end: the centre of its end's cap, for `back` its radius —, its elbow toward `pole`: the forearm
/// and the hand reach as one bone, the wrist on the way from the elbow to the point; aimed, the
/// hand is turned from the wrist onto the point.
void reachTip(Rig &rig, const Arm &arm, Vec3 shoulder, Vec3 point, Vec3 pole, Pose pose, float back) {
  Vec3 wrist = wristFrom(rig, arm, shoulder, wristFor(arm, shoulder, point, pole, back), pole, pose, rig.tuned[TUNE_AIM_STRAIGHT]);
  if (arm.handLength <= 0 || pose != Pose::Aimed) return;
  RagdollPartState &part = rig.parts[arm.hand];
  aimAt(part, wrist, pointed(part, part.aimTurn, point - wrist));
}

/// The arm of hand `s`, which grips, its shoulder at `shoulder`: it opens once its pull passes what
/// it holds (`gripGives`); its ends parted past `grab.parted` of `grab.near`, it opens and reaches again; else
/// it is posed toward where its hand is held, bent by its pull (`pullArm`), its elbow toward `pole`,
/// its muscles raised to `grab.hang` of the page's by that pull. Hanging from what holds it in place, its muscles and the grip
/// alone carry it: no hold draws it to the animation; holding fast what moves with it, its hold
/// keeps it where it gripped it. What its grip bore at the last step (`Targets::borne`: what it
/// holds fast, another ragdoll's part) hangs at its hand, borne by its arm's joints (`bearLoad`):
/// past what they give, the arm sinks. An arm an act drives by its joints at this step
/// (`Acts::posed`: a throw's, a swing's) is the act's: its grip only holds. `up` against gravity.
void holdGrip(Rig &rig, int s, Vec3 shoulder, Vec3 pole, float dt, Pose pose, Vec3 up) {
  Targets &t = rig.reflexes.targets;
  const Arm &arm = rig.reflexes.arms[s];
  // Its two ends parted past `grab.parted` of `grab.near` — moved apart while it waited paused or
  // asleep, or one put elsewhere at once —, it opens and the hand reaches again, rather than the
  // joint yanking them together.
  if (const TwoBodyConstraint &joint = *t.grip[s]; joint.GetEnabled()) {
    RVec3 on = joint.GetBody1()->GetCenterOfMassTransform() * joint.GetConstraintToBody1Matrix().GetTranslation();
    if (Vec3(on - gripPoint(joint)).Length() > rig.tuned[TUNE_GRAB_PARTED] * rig.tuned[TUNE_GRAB_NEAR]) return openGrips(rig, handBit(s));
  }
  if (gripGives(rig, s, dt) || (rig.reflexes.acts.posed & handBit(s))) return;
  pullArm(rig, s, shoulder, pole, t.pull[s], pose);
  float hang = rig.tuned[TUNE_GRAB_HANG] * t.pull[s];
  toneArm(rig, arm, hang, hang);
  if (t.borne[s] > 0) bearLoad(rig, arm, t.borne[s], up);
  if (!t.fast[s]) looseArm(rig, arm);
}

/// Closes hand `s` on what it reaches for at `point`, moving at `moving`, its end laid toward `goal`
/// — on a surface its way there met, when `laid` (`laidAt`) —, once stopped there — its tip slower
/// than would carry it `grab.near` in a reaction time —: where its end touches what it grabs
/// (`touched`) — wherever on the body named; for a point of the world, the static scenery within its
/// hand's length, its end's radius and `grab.near` of the point —; a point of the world in the open
/// — its way there met nothing —, on the point once its tip is `grab.near` of it. Laid on a surface,
/// it grips only where it touches it: closed on the point near it, the hand would hold the air in
/// what lies there — a bar's middle, its tip drawn into the bar and pushed out by it at once, that
/// push borne by its grip — and hold on to nothing once that body went. Touching nothing, it asks
/// the scene nothing again till its end or its goal has moved half a `TOUCH`: whether it rests so,
/// unmoved where it last touched nothing — what reaches it on (`reachOn`).
bool closeOn(Rig &rig, int s, Vec3 point, Vec3 moving, Vec3 goal, bool laid) {
  Targets &t = rig.reflexes.targets;
  const Arm &arm = rig.reflexes.arms[s];
  int h = endOf(arm);
  const RagdollPartState &end = rig.parts[h];
  float near = rig.tuned[TUNE_GRAB_NEAR];
  Vec3 tip = handTip(rig, arm), speed = speedAt(end, tip) - moving;
  if (speed.Length() * reactionOf(rig) > near) return false;
  constexpr float STILL = 0.25f * TOUCH * TOUCH;
  bool still = t.missed[s] && (end.nowCentre - t.missedEnd[s]).LengthSq() < STILL &&
               (goal - t.missedGoal[s]).LengthSq() < STILL;
  bool named = !t.grabBody[s].IsInvalid();
  float within = named ? FLT_MAX : arm.handLength + end.radius + near;
  Vec3 on = tip, at = point;
  BodyID body = t.grabBody[s];
  bool touches = !still && touched(rig, h, t.grabBody[s], point, within, on, at, body);
  if (!still) {
    t.missed[s] = !touches;
    t.missedEnd[s] = end.nowCentre;
    t.missedGoal[s] = goal;
  }
  if (!touches && (named || laid || (tip - point).Length() > near)) return still;
  grip(rig, s, h, on, at, body);
  return false;
}

/// Reaches hand `s` on, its arm swept and its end let down (`Targets::hover` within half a
/// `TOUCH`), at rest where it last touched nothing (`closeOn`): its end — the centre of its cap
/// laid on a surface (`laid`), else its tip — is posed past `goal` by what it still lacks of it
/// (`Targets::beyond`), no faster than it would still close — `grab.near` in a reaction time —
/// and no farther than `grab.reach` from `shoulder`. An arm its own weight, its joints or its
/// trunk hold short of its pose reaches on, as a hand that feels nothing under it does, till it
/// touches.
void reachOn(Rig &rig, int s, Vec3 shoulder, Vec3 goal, bool laid, float dt) {
  Targets &t = rig.reflexes.targets;
  if (2 * t.hover[s] >= TOUCH) return;
  const Arm &arm = rig.reflexes.arms[s];
  const RagdollPartState &end = rig.parts[endOf(arm)];
  Vec3 tip = handTip(rig, arm), lacks = goal - (laid ? tip + (end.nowCentre - tip).NormalizedOr(Vec3::sZero()) * end.radius : tip);
  float most = rig.tuned[TUNE_GRAB_NEAR] * dt / std::max(reactionOf(rig), dt), far = lacks.Length();
  Vec3 on = goal + t.beyond[s] + (far > most ? lacks * (most / far) : lacks) - shoulder;
  float reach = rig.tuned[TUNE_GRAB_REACH];
  t.beyond[s] = shoulder + (on.Length() > reach ? on.Normalized() * reach : on) - goal;
}

}  // namespace

float bearsAtMost(const Rig &rig, int s, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  const Arm &arm = r.arms[s];
  Vec3 hand = handTip(rig, arm);
  float most = FLT_MAX;
  for (int i : {arm.upper, arm.lower}) {
    const RagdollPartState &part = rig.parts[i];
    most = std::min(most, torqueAt(rig, part, part.muscle) / std::max(leverOf(part, hand, up), arm.lowerLength));
  }
  return most * strengthOf(rig) * r.acts.arm[s] / std::max(world().system->GetGravity().Length(), 1e-3f);
}

namespace {

/// Gives part `i` of `rig` its muscle's turn against `moment` about its joint, ahead of its motor,
/// and its parent the other way — no turn the body gives itself —, no more than its muscle gives
/// (`torqueAt`), that much taken from its motor's limit (`RagdollPartState::borne`). `toGround`:
/// what turns the part goes down it to the ground, which takes it — its parent alone is turned.
void bearMoment(Rig &rig, size_t i, Vec3 moment, BodyInterface &bodies, bool toGround = false) {
  RagdollPartState &part = rig.parts[i];
  float size = moment.Length(), given = std::min(size, torqueAt(rig, part, part.driveMuscle));
  if (given <= 0) return;
  Vec3 torque = moment * (-given / size);
  part.borne = given;
  // Asleep, it bears its load still: nothing to turn.
  if (!toGround) bodies.AddTorque(rig.ragdoll->GetBodyID(int(i)), torque, EActivation::DontActivate);
  bodies.AddTorque(rig.ragdoll->GetBodyID(part.parent), -torque, EActivation::DontActivate);
}

/// Gives the shoulder and the elbow of `rig`'s arm `s` their muscles' turn against what the free
/// bodies its hand holds weigh about them (`bearMoment`), ahead of their motors, as its trunk's are
/// given theirs: of each — gripped, or jointed by the page —, an even share among what holds it to
/// the body (`Rig::carried`) of what its trunk bears of it (`Carried::felt`, no more than its
/// `load`), hanging at its centre of mass (`Carried::at`). Left to their motors, which give their
/// torque only as they are bent from their pose, a 10 kg crate's stand taken away, each shoulder
/// gave 18 N·m of the 33 the crate asked a second on — its arm's holds bore the rest, as no muscle
/// does —: the crate sank 5.7 cm, the trunk, given the whole load, bowed 0.09 rad, and a 5 kg crate
/// in one hand, sinking, strained its grip to 173 N, past the 140 its weight and twist ask held.
void bearOnArm(Rig &rig, int s, Vec3 gravity, BodyInterface &bodies) {
  const Arm &arm = rig.reflexes.arms[s];
  float mass = 0;
  Vec3 held = Vec3::sZero();
  for (const Carried &carried : rig.carried) {
    if (carried.rig != NO_RIG || !ofArm(arm, carried.part)) continue;
    // What it weighs is read on the first that holds that body (`measureParts`).
    const Carried *first = nullptr;
    int holders = 0;
    for (const Carried &other : rig.carried) {
      if (other.body != carried.body) continue;
      if (!first) first = &other;
      holders += other.part >= 0 ? 1 : 0;
    }
    float share = std::min(first->felt, first->load) / float(holders);
    mass += share;
    held += first->at * share;
  }
  if (mass <= 0) return;
  for (int i : {arm.upper, arm.lower}) {
    if (i < 0) continue;
    const RagdollPartState &part = rig.parts[size_t(i)];
    if (part.torn || part.driveKinematic) continue;
    bearMoment(rig, size_t(i), (held - nowAt(part, part.joint) * mass).Cross(gravity), bodies);
  }
}

}  // namespace

void bearOnTrunk(Rig &rig) {
  Vec3 gravity = world().system->GetGravity();
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  // What the weight of every load on the parts `on` names turns about `joint`, as far as its hands
  // feel it (`Carried::felt`): a muscle bears a load as it comes onto it, never ahead of it. Borne
  // whole from the step it is read — a box welded to its hands at once, a crate the step its stand
  // is taken away —, it turns the trunk back, as hard as the load would turn it forward, as its
  // arms' muscles turn them back from it (`bearOnArm`).
  auto momentOf = [&](Vec3 joint, auto on) {
    Vec3 moment = Vec3::sZero();
    for (const Carried &carried : rig.carried) {
      float felt = std::min(carried.felt, carried.load);
      if (felt > 0 && carried.part >= 0 && on(carried.part)) moment += (carried.at - joint).Cross(gravity * felt);
    }
    return moment;
  };
  // Each joint of its trunk a load hangs from: what the load turns there turns what hangs from it.
  for (size_t i = 1; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    if (!ofTrunk(part) || part.torn || part.driveKinematic) continue;
    bearMoment(rig, i, momentOf(nowAt(part, part.joint), [&](int k) { return hangsFrom(rig.parts, k, int(i)); }), bodies);
  }
  // Its planted legs bear it at their hips, each its share: the load turns the pelvis on them — a
  // load before the chest pitches it forward —, each hip's muscle turning it back. What that turns
  // the thigh by goes down the planted leg to the ground under its sole, which takes it as it takes
  // every turn its holds hold its pose at (`takeBack`): no part of the leg is turned by it. On its
  // feet each part's hold carries that part's own weight (`holdBody`, `RagdollPartState::carry`):
  // no push of its weight comes down its thighs to make the couple that would stand against such a
  // turn, and the balance alone stands its loaded centre over its soles, by the ground's push
  // (`pushStance`, `Reflexes::centre`). Left on the thighs, that turn pitched them forward on their
  // knees and drove its hips forward against its soles' grip — a push no stance asked, growing with
  // the load: on feet, 10 kg welded before its chest stood its pelvis 2.1 cm before where it stands
  // empty, where its loaded centre over its soles puts it back; on calves' ends, a 5 kg crate's
  // stand taken away, its centre was carried forward past its soles while its stance pushed it back.
  // Fed to the knees and ankles too, a knee spent its muscle against it (`borne`), and the sole
  // under it was turned by a moment no ground takes at a point: a calf on its round end, with no
  // foot.
  const Reflexes &r = rig.reflexes;
  float planted = float(r.legs[0].planted) + float(r.legs[1].planted);
  for (const Leg &leg : r.legs) {
    if (!leg.planted || leg.thigh < 0) continue;
    const RagdollPartState &thigh = rig.parts[size_t(leg.thigh)];
    if (thigh.torn || thigh.driveKinematic) continue;
    Vec3 above = momentOf(nowAt(thigh, thigh.joint), [&](int k) { return !hangsFrom(rig.parts, k, leg.thigh); });
    bearMoment(rig, size_t(leg.thigh), above * (-1.0f / planted), bodies, true);
  }
  // Its arms bear what their hands hold as its trunk bears it, ahead of their motors.
  for (int s = 0; s < 2; ++s) bearOnArm(rig, s, gravity, bodies);
}

BodyID heldFast(const Rig &rig, int s) {
  const Targets &t = rig.reflexes.targets;
  return t.grip[s] && t.fast[s] ? t.grip[s]->GetBody2()->GetID() : BodyID();
}

BodyID carriedBy(const Rig &rig, int s) {
  const Arm &arm = rig.reflexes.arms[s];
  for (const Carried &carried : rig.carried)
    if (carried.rig == NO_RIG && carried.part >= 0 && (carried.part == arm.hand || carried.part == arm.lower)) return carried.body;
  return BodyID();
}

uint32_t gripsRagdoll(const Rig &rig, int s) {
  for (const Carried &carried : rig.carried)
    if (carried.joint == GRIPPED + uint32_t(s)) return carried.rig;
  return NO_RIG;
}

Vec3 wristBefore(const Rig &rig, int s, Vec3 local) {
  const Arm &arm = rig.reflexes.arms[s];
  return shoulderOf(rig, arm, Pose::Aimed) + trunkTurn(rig, arm, Pose::Aimed) * local;
}

void holdWristAt(Rig &rig, int s, Vec3 wrist, Pose pose) {
  const Arm &arm = rig.reflexes.arms[s];
  rig.reflexes.targets.gripped[s] = trunkTurn(rig, arm, pose).Conjugated() * (wrist - shoulderOf(rig, arm, pose));
}

bool gripOnTouch(Rig &rig, int s, BodyID body) {
  Targets &t = rig.reflexes.targets;
  const Arm &arm = rig.reflexes.arms[s];
  if (arm.lower < 0 || t.grip[s] || body.IsInvalid()) return false;
  int h = endOf(arm);
  Vec3 on, at;
  BodyID met = body;
  // Named as what it reaches for, the touch is looked for on that body alone (`touched`), the one
  // nearest its tip.
  if (!touched(rig, h, body, handTip(rig, arm), FLT_MAX, on, at, met)) return false;
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), body);
  if (!lock.Succeeded()) return false;
  grabAt(rig, s, body, Vec3(lock.GetBody().GetWorldTransform().Inversed() * RVec3(at)));
  // A catch's grab: it bears what it closes on (`Targets::carries`).
  t.carries = uint8_t(t.carries | handBit(s));
  grip(rig, s, h, on, at, body);
  return t.grip[s] != nullptr;
}

bool gripGives(Rig &rig, int s, float dt) {
  Reflexes &r = rig.reflexes;
  Targets &t = r.targets;
  // What a body's weight takes of a fresh hand's hold (`grip.load`): none, no page strength and the
  // hand whole, nothing it bears opens it nor tires it — nothing to feel.
  float &left = t.endurance[s], give = rig.tuned[TUNE_GRIP_LOAD];
  if (give <= 0 && t.grabStrength[s] <= 0 && left >= 1) return false;
  // Its pull — held fast, its twist too, which the fingers hold across the hand's width —, felt over
  // the body's reaction time: a jerk spread as the fingers and the arm give.
  uint32_t kind = t.fast[s] ? FIXED : POINT;
  float width = 2 * rig.parts[endOf(r.arms[s])].radius;
  float pull = jointPull(t.grip[s], kind) + jointTwist(t.grip[s], kind) / width;
  t.strain[s] += (pull / dt - t.strain[s]) * reactionShare(rig, dt);
  // What the hand holds as its body leaves it, of what it holds fresh: its body's strength
  // (`strengthOf`, its arm's own) times what is left of its endurance.
  float strength = strengthOf(rig) * r.acts.arm[s], state = strength * left;
  // The share of a fresh hand's hold its pull takes, a body's weight under standard gravity taking
  // `grip.load` of it; tired by it past a light hold at `grip.tire`, rested by less (law 10).
  float weight = r.mass * STANDARD_GRAVITY, taken = t.strain[s] * give;
  float tire = rig.tuned[TUNE_GRIP_TIRE];
  if (tire > 0 || left < 1) {
    float light = rig.tuned[TUNE_GRIP_LIGHT], f = taken / std::max(weight * strength, 1e-3f);
    if (f <= light || tire <= 0) {
      restHand(rig, left, dt);
    } else {
      left = std::max(0.0f, left - tire * dt * (f - light) / std::max(1 - light, 1e-3f));
      // Draining, it does not sleep: what it bears is felt. One body of its island kept from sleep
      // keeps them all.
      t.grip[s]->GetBody1()->ResetSleepTimer();
    }
  }
  // It opens past what the hand holds, and past the page's strength — as its body leaves it once a
  // hand feels its load (`grip.load`); as made, the page's strength whole.
  float page = give > 0 ? state : 1.0f;
  bool past = taken > weight * state || (t.grabStrength[s] > 0 && t.strain[s] > t.grabStrength[s] * page);
  if (!past) return false;
  releaseGrips(rig, handBit(s));
  return true;
}

bool handHeld(const Rig &rig, int s) {
  const Targets &t = rig.reflexes.targets;
  if (rig.reflexes.arms[s].lower < 0) return false;
  return t.grip[s] ? !t.fast[s] : (t.grabs & handBit(s)) && !t.far[s];
}

bool reachingFor(const Rig &rig, int s, Vec3 &point) {
  const Targets &t = rig.reflexes.targets;
  const Arm &arm = rig.reflexes.arms[s];
  // An act that bears what it closes on leans not toward it: a carry or a push walks and comes
  // down toward it (`ragdollActs.h` law 12), a hand held out to another's (`holdHands`) waits.
  if (arm.lower < 0 || !(t.grabs & handBit(s)) || t.far[s] || (t.carries & handBit(s))) return false;
  // Closed on it, what it holds on to by a point still asks its reach — what it holds fast moves
  // with its hand (`hangsBy`): let go of as it closes, the lean that brought it there would go,
  // and its body come back from its grip.
  if (t.grip[s] && !hangsBy(t, s)) return false;
  Vec3 moving;
  if (!grabPoint(t, s, point, moving)) return false;
  // Within its reach from where its shoulder stands now (`grab.reach`), as `grabStep` reads it: a
  // grab asked at this step has not been read there yet.
  return (point - shoulderOf(rig, arm, Pose::Loose)).Length() <= rig.tuned[TUNE_GRAB_REACH];
}

void releaseGrips(Rig &rig, uint32_t hands) {
  Targets &t = rig.reflexes.targets;
  bool held = false;
  for (int s = 0; s < 2; ++s) {
    if (!(hands & handBit(s)) || !(t.grabs & handBit(s))) continue;
    held = held || !t.grabBody[s].IsInvalid();
    t.grabs &= ~handBit(s);
    t.carries = uint8_t(t.carries & ~handBit(s));
  }
  openGrips(rig, hands);
  // A grab let go of on a body: whether a ragdoll still holds, grabs or carries one.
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
    if (held.IsDynamic() && !pausedBody(held.GetID())) bodies.ActivateBody(held.GetID());
    if (rig.mode != RAGDOLL_ASLEEP) bodies.ActivateBody(t.grip[s]->GetBody1()->GetID());
    countHeld(held.GetID(), false);
    world().system->RemoveConstraint(t.grip[s]);
    t.grip[s] = nullptr;
    t.borne[s] = 0;
    // From now on its hand rests (`grip`).
    t.freed[s] = world().time;
    // Its arm reaches or aims anew from where it is (`sweepArm`), posed where its end is laid.
    t.aiming[s] = false;
    t.beyond[s] = Vec3::sZero();
    meetAnew(rig, s);
    for (size_t i = rig.carried.size(); i-- > 0;) {
      const Carried &carried = rig.carried[i];
      if (carried.joint != GRIPPED + uint32_t(s)) continue;
      // Another ragdoll's part: that one no longer lists this hand among what holds it.
      if (Rig *other = rigAt(carried.rig)) {
        std::vector<Holder> &holders = other->holders;
        uint32_t mine = rigIndex(rig);
        holders.erase(std::remove_if(holders.begin(), holders.end(), [&](const Holder &h) { return h.rig == mine && h.hand == s; }),
                      holders.end());
      }
      rig.carried.erase(rig.carried.begin() + ptrdiff_t(i));
    }
  }
}

void letGoTorn(Rig &rig) {
  Reflexes &r = rig.reflexes;
  Targets &t = r.targets;
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  auto torn = [&](int i) { return i >= 0 && rig.parts[size_t(i)].torn; };
  bool dropped = false;
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    if (!torn(arm.upper) && !torn(arm.lower) && !torn(arm.hand)) continue;
    releaseGrips(rig, handBit(s));
    t.aims &= ~handBit(s);
    // What it aimed with leaves with the hand, and meets the body again (`ragdollHolds`).
    if (BodyID weapon = t.weapons[s].body; !weapon.IsInvalid()) {
      countHeld(weapon, false);
      bodies.InvalidateContactCache(weapon);
      t.weapons[s] = Weapon{};
      dropped = true;
    }
  }
  if (torn(r.head)) {
    t.looks = false;
    t.lookYaw = t.lookPitch = 0;
  }
  // Another's hand on a part torn off holds a free limb: what it holds is no more this body.
  for (size_t k = rig.holders.size(); k-- > 0;) {
    const Holder holder = rig.holders[k];
    Rig *other = rigAt(holder.rig);
    if (!other || !other->reflexes.targets.grip[holder.hand]) continue;
    uint32_t slot = slotIndexOf(other->reflexes.targets.grip[holder.hand]->GetBody2()->GetID());
    if (rigOfSlot(slot) != &rig || !rig.parts[size_t(rankOfSlot(rig, slot))].torn) continue;
    std::vector<Carried> &carried = other->carried;
    uint32_t joint = GRIPPED + uint32_t(holder.hand);
    carried.erase(std::remove_if(carried.begin(), carried.end(), [&](const Carried &c) { return c.joint == joint; }), carried.end());
    // Its arm bears this body no more (`bearLoad`): what the free limb weighs is its grip's alone.
    other->reflexes.targets.borne[holder.hand] = 0;
    rig.holders.erase(rig.holders.begin() + ptrdiff_t(k));
    dropped = true;
  }
  if (dropped) noteHeld();
}

namespace {

/// What `body` — a free body; a part of `other`, that whole ragdoll but what is torn off it —
/// moves at along `up`: its momentum along up, N·s; its mass, kg (`moving`), and that mass as the
/// world's gravity pulls it, each body by its own share of it (`weighs`). A body the animation or
/// the page moves is none of it.
float riseOf(BodyID body, const Rig *other, Vec3 up, float &moving, float &weighs) {
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  float rise = moving = weighs = 0;
  auto add = [&](BodyID id) {
    BodyLockRead lock(locks, id);
    if (!lock.Succeeded() || !lock.GetBody().IsDynamic()) return;
    const MotionProperties &motion = *lock.GetBody().GetMotionPropertiesUnchecked();
    float mass = 1 / motion.GetInverseMass();
    rise += mass * motion.GetLinearVelocity().Dot(up);
    moving += mass;
    weighs += mass * motion.GetGravityFactor();
  };
  if (!other) add(body);
  else
    for (size_t i = 0; i < other->parts.size(); ++i)
      if (!other->parts[i].torn) add(other->ragdoll->GetBodyID(int(i)));
  return rise;
}

}  // namespace

float carriedLoad(Rig &rig, BodyID body, float mass, Vec3 up, float weight) {
  Targets &t = rig.reflexes.targets;
  World &w = world();
  // What its grips gave it along up at the last step, N·s, each and together: signed — a grip
  // that pressed it down gave less than none —, summed before anything is weighed: counted one by
  // one, a grip lifting it beside one pressing it onto its stand weighed a crate the stand still
  // carried.
  Carried *first = nullptr;
  bool jointed = weight <= 0;
  float each[2] = {0, 0}, gave = 0;
  uint32_t hands = 0;
  int grips = 0;
  for (Carried &carried : rig.carried) {
    if (carried.body != body) continue;
    if (!first) first = &carried;
    if (carried.joint < GRIPPED) {
      jointed = true;
      continue;
    }
    int s = int(carried.joint - GRIPPED);
    gave += each[s] = gripImpulse(t, s).Dot(up);
    hands |= handBit(s);
    ++grips;
  }
  if (!first) return 0;
  // What it gained along up over that step, read at the first measure of a step after one step
  // of the world: none known — held since, or not read at the step before —, none. The world's
  // drives count from 1: a body never read was read at none.
  float moving, weighs, rise = riseOf(body, rigAt(first->rig), up, moving, weighs);
  bool known = false;
  if (first->read != w.drives) {
    known = first->read > 0 && first->read + 1 == w.drives;
    first->gained = known ? rise - first->rose : 0.0f;
    first->rose = rise;
    first->read = w.drives;
  }
  // Each grip bears what it gave less its even share of what the body gained: what moved it is no
  // weight on the arm (`Targets::borne`).
  float share = grips > 0 ? first->gained / float(grips) : 0.0f;
  for (int s = 0; s < 2; ++s)
    if (hands & handBit(s)) t.borne[s] = weight > 0 ? (each[s] - share) / weight : 0.0f;
  // What nothing else bears of it: its weight over the step less what its other supports gave it
  // — the ground, its stand, another hand —, which its momentum tells: what it gained is what its
  // grips and those supports gave it less its weight. Its stand taken away, all of it however its
  // hands move it — read as their grips' impulse alone, it swung by what they gave it to move, a
  // 5 kg crate weighing 2 kg at a step and 5 at the next, and the body bowed under it —; on its
  // stand and barely gripped, next to none. What weighs nothing nothing bears: all of it moves
  // with the hands. Jointed by the page, all of it.
  float heavy = weighs * weight;
  float load = jointed ? mass : heavy > 0 ? moving * Clamp((gave - first->gained) / heavy, 0.0f, 1.0f) : moving;
  // What holds it to the body bore of it along up over that step (`Carried::felt`, what its trunk
  // bears: `bearOnTrunk`), none to its load: its grips' impulse; jointed by the page, its gain and
  // its weight, its joints its only support — that gain unknown, as it felt: none at its first
  // step held. A box welded to its hands falls with them till its arms hold it.
  float held = jointed ? first->gained + heavy : gave;
  if (!jointed || known) first->felt = weight > 0 ? Clamp(held / weight, 0.0f, load) : load;
  return load;
}

Vec3 gripsPull(const Targets &t, uint32_t hands) {
  Vec3 pull = Vec3::sZero();
  for (int s = 0; s < 2; ++s)
    if ((hands & handBit(s)) && t.grip[s]) pull -= gripImpulse(t, s);
  return pull;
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
  for (int s = 0; s < 2; ++s) {
    bool on = t.grip[s] && !paused && !pausedBody(t.grip[s]->GetBody2()->GetID());
    if (!t.grip[s] || t.grip[s]->GetEnabled() == on) continue;
    t.grip[s]->SetEnabled(on);
    // What it holds fast is paused with it.
    if (paused && t.fast[s]) bodies.DeactivateBody(t.grip[s]->GetBody2()->GetID());
  }
  // The joints on its parts wait with it: the page's, and another ragdoll's grips (`Rig::holders`).
  for (const RagdollPartState &part : rig.parts) pauseJointsOn(part.slot);
  for (const Holder &holder : rig.holders)
    if (const Rig *other = rigAt(holder.rig); other && other->mode != RAGDOLL_ASLEEP)
      if (const Ref<TwoBodyConstraint> &grip = other->reflexes.targets.grip[holder.hand]; grip)
        grip->SetEnabled(!pausedBody(grip->GetBody2()->GetID()));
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
  Vec3 up = upward();
  float reach = rig.tuned[TUNE_GRAB_REACH], hover = rig.tuned[TUNE_GRAB_HOVER], letDown = rig.tuned[TUNE_GRAB_LET_DOWN];
  float landTime = rig.tuned[TUNE_GRAB_LAND_TIME], shoulderTone = rig.tuned[TUNE_AIM_ARM], elbowTone = rig.tuned[TUNE_AIM_ELBOW];
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    if (arm.lower < 0 || (!t.grip[s] && !(t.grabs & handBit(s)))) continue;
    Vec3 shoulder = shoulderOf(rig, arm, pose), pole = elbowPole(rig, s, pose, up);
    if (t.grip[s]) {
      holdGrip(rig, s, shoulder, pole, dt, pose, up);
      continue;
    }
    Vec3 point, moving;
    if (!grabPoint(t, s, point, moving)) continue;
    // Out of reach, a point is never gripped nor reached on past (`reachOn`): the arm stretched
    // toward it along its way goes with the body (`handHeld`) — but one of an act that bears what
    // it closes on keeps its stance's while that way would come onto what it grabs elsewhere
    // (`meetsElsewhere`), till its place comes within reach: a carry or a push walks and comes
    // down toward it, a hand held out to another's (`holdHands`) waits. Within reach, the end is
    // swept from where it hangs and laid on what it grabs (`laidAt`).
    Vec3 out = point - shoulder, goal = point, off = Vec3::sZero();
    bool within = out.Length() <= reach;
    t.far[s] = !within;
    if (within) t.reachedAt = world().step;
    else t.beyond[s] = Vec3::sZero();
    float radius = rig.parts[endOf(arm)].radius;
    if (!within && (t.carries & handBit(s)) && meetsElsewhere(rig, s, shoulder, point, radius)) {
      t.aiming[s] = false;
      continue;
    }
    bool laid = within && laidAt(rig, s, shoulder, point, radius, goal, off);
    // The arm sweeps there about its shoulder at its own speed (`sweepArm`) — put there at once, its
    // hold threw its end at what it grabs and knocked it away —, and its end comes onto a surface
    // from off it: held `grab.hover` of its width off along the surface's way out while the arm
    // sweeps, let down `grab.letDown` times as fast as the sweep closes, its speed gone as it lands.
    // On its feet it takes `grab.landTime` at least to come down that far: what its swing carried
    // its arm past its place is spent by then, and it lands where it was asked; come to rest short
    // of it, touching nothing, it is posed on past it (`reachOn`). It reaches as one that aims, at
    // the aim's muscles (`aim.arm`, `aim.elbow`).
    Vec3 to = (within ? goal : shoulder + out.Normalized() * reach) - shoulder;
    float length = to.Length(), high = hover * 2 * radius;
    Vec3 want = to.NormalizedOr(-up);
    float lowest = laid && pose == Pose::Aimed && t.aiming[s] ? t.hover[s] - high * dt / landTime : 0.0f;
    if (!sweepArm(rig, s, want, dt)) t.settled = false;
    t.hover[s] = std::max(std::min(high, letDown * (t.aimWay[s] - want).Length() * length), lowest);
    Vec3 held = to + off * t.hover[s];
    reachTip(rig, arm, shoulder, shoulder + Quat::sFromTo(want, t.aimWay[s]) * held + t.beyond[s], pole, pose, laid ? radius : 0.0f);
    toneArm(rig, arm, shoulderTone, elbowTone);
    if (!within) continue;
    if (closeOn(rig, s, point, moving, goal, laid)) reachOn(rig, s, shoulder, goal, laid, dt);
    // Closed, its arm is its grip's from this step: left as it reached, the stance would move it
    // whole with the body (`centreStance`) and jerk what it has just closed on by as far.
    if (t.grip[s]) holdGrip(rig, s, shoulder, pole, dt, pose, up);
  }
  return t.grip[0] || t.grip[1];
}

}  // namespace trillion
