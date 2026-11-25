// The acts of a ragdoll in a vehicle (`ragdollActs.h`, law 17): riding seated in what moves — a
// vehicle of the engine's, any body —, and strapped to it by a belt. What shakes it is what moves
// its seat: the seat, the floor, the frame and the straps reach it through their contacts and the
// straps' own constraints, nothing else. Word layouts:
// `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "ragdollArms.h"
#include "ragdollStep.h"

#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Constraints/DistanceConstraint.h>

using namespace JPH;

namespace trillion {

namespace {

/// A ride's stages (`stageOf`): taking its seat, seated in it, thrown out of it.
constexpr int SITTING = 0, SEATED = 1, THROWN = 2;

/// Whether `a` holds a ride at `stage`.
bool rideAt(const Acts &a, int stage) { return a.live.test(ACT_RIDE) && stageOf(a.all[ACT_RIDE]) == stage; }

/// Whether `a` rides: a ride asked, taking its seat or in it — not thrown out of it.
bool riding(const Acts &a) { return rideAt(a, SITTING) || rideAt(a, SEATED); }

/// Casts every part of `rig` along its motion over a step (`EMotionQuality::LinearCast`), as it is
/// made (`ragdoll.cpp`, its settings' part): no seat carries it.
void castAlone(Rig &rig) {
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i)
    bodies.SetMotionQuality(rig.ragdoll->GetBodyID(int(i)), rig.settings->mParts[i].mMotionQuality);
}

/// Casts each part of `rig` as it moves in the seat `act` is about, not as it moves in the world.
/// Jolt casts a part along its motion over a step from where it stood at the step's start, against
/// a body it does not cast where that body already stands at its end: in a seat gone `v · dt` on
/// over the step, a part riding in it starts its cast that far back in it — past the middle of the
/// seat back it leans on, the shortest way apart sets that seat back ahead of it, along its motion:
/// the hit is taken, the part held where it stood while its seat goes on, the position correction
/// then pushing it out behind. A part moving in its seat by more than `mLinearCastThreshold` of its
/// radius over the step of `dt` — Jolt's own measure, read in its seat — is cast, any other met
/// where it stands (`EMotionQuality::Discrete`); a part torn off rides nothing. Cast in the world,
/// the test humanoid seated in a car running up at 9.92 m/s — 0.165 m a step, its pelvis's centre
/// 0.165 m before the middle of its seat back — was put 0.039 m into it in one step at no speed of
/// its own, then on through it: thrown out behind its seat a second before its car met its wall.
/// About a point of the world, nothing is set: its parts stand as made, or as the ride it was asked
/// from left them — asked about another body, a ride ends for the one it held (`startAct`,
/// `endRide`). Its seat's body gone from the world, it is thrown out before this, its parts cast as
/// made (`takeSeat`).
void castInSeat(Rig &rig, const Act &act, float dt) {
  if (act.body.IsInvalid()) return;
  PhysicsSystem &system = *world().system;
  const Body *seat = system.GetBodyLockInterfaceNoLock().TryGetBody(act.body);
  if (!seat) return;
  BodyInterface &bodies = system.GetBodyInterfaceNoLock();
  float most = system.GetPhysicsSettings().mLinearCastThreshold;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    Vec3 moves = (part.speed - seat->GetPointVelocity(RVec3(part.nowCentre))) * dt;
    bool cast = part.torn || moves.Length() > most * part.radius;
    EMotionQuality quality = cast ? EMotionQuality::LinearCast : EMotionQuality::Discrete;
    bodies.SetMotionQuality(rig.ragdoll->GetBodyID(int(i)), quality);
  }
}

/// RIDE's ask over a step of `dt`: its seat — the act's point on the body it is about, that body's
/// origin with none given — within `ride.seat` of its pelvis, it sits there (seated); asked away
/// from it, it takes it — off its feet, it lets itself down into it — within `ride.sit`. Its seat
/// gone with its body, seated or letting itself down — a body gone from the world never comes back
/// to it —, its pelvis gone past `ride.seat` of its seat once seated, or its seat not taken in
/// time, it is thrown out, for as long as it is asked: its fall begins anew and its fall's own
/// reflexes take it — it braces, guards its head, rolls if trained, lands —, its parts cast along
/// their motion again (`castAlone`). Riding, its seat bears it off its feet: it neither balances,
/// lands nor braces (`Acts::borne`), and has not fallen; its parts are cast as they move in its
/// seat (`castInSeat`).
void takeSeat(Rig &rig, Act &act, float dt) {
  Reflexes &r = rig.reflexes;
  // Asked anew, it takes its seat anew, whatever stage the ride it eased out of had reached.
  if (act.time == 0) toStage(act, SITTING);
  int stage = stageOf(act);
  if (stage == THROWN) return;
  Vec3 seat;
  bool there = pointOf(act, seat);
  bool in = there && (rig.parts[r.pelvis].nowCentre - seat).Length() <= rig.tuned[TUNE_RIDE_SEAT];
  if (in && stage == SITTING) toStage(act, SEATED);
  else if (!in && (stage == SEATED || !there || sinceStage(act) > rig.tuned[TUNE_RIDE_SIT])) {
    toStage(act, THROWN);
    fallAgain(rig);
    castAlone(rig);
    return;
  }
  // Off its feet it leaves them, nothing lost — no fall's reactions —; lying, it is borne off again.
  if (r.phase == Phase::Standing) leaveFeet(rig);
  else if (r.phase != Phase::Falling) fallAgain(rig);
  r.acts.borne = true;
  castInSeat(rig, act, dt);
}

/// Whether arm `s` of `rig` is one a ride leaves as it is: no reflex may pose it (`armFree`) — it
/// aims, holds or is spared —, or an act poses it before a ride's seat is laid (`poseActs`): a
/// flail both arms, a circling, a clutch or a strike the arms its side names (`sided`). A rider
/// asked one keeps that arm as the act has it.
bool busyArm(const Rig &rig, int s) {
  const Acts &a = rig.reflexes.acts;
  auto poses = [&](uint32_t k) { return a.live.test(k) && sided(a.all[k], s); };
  return !armFree(rig, s) || a.live.test(ACT_FLAIL) || poses(ACT_CIRCLE_ARMS) || poses(ACT_CLUTCH) || poses(ACT_STRIKE);
}

/// RIDE's pose, riding, by `w`, as braced as `act`'s value: every joint but a busy arm's
/// (`busyArm`) toward the animation's pose on its parent, its muscle from `ride.relaxed` of the
/// page's toward `ride.tense` of it — braced, it tenses —, each bearing its load by `w`
/// (`RagdollPartState::bearing`): its trunk kept up over its pelvis by its own muscle as long as
/// what moves its seat asks no more of a joint than that muscle gives — past it, a jolt, unaware,
/// its head and limbs loll with it as far as its joints let them —; its hips and knees folded
/// `ride.hips` and `ride.knees`, seated; its free hands on its thighs, its elbows out. At its
/// muscle's own rate alone, as soft as that muscle, the test humanoid let down into its car sat
/// with its trunk folded some 1.2 rad onto its thighs; bearing, it sits back 0.3 rad from upright.
void seatedPose(Rig &rig, const Act &act, float w) {
  Reflexes &r = rig.reflexes;
  float relaxed = rig.tuned[TUNE_RIDE_RELAXED];
  float muscle = relaxed + (rig.tuned[TUNE_RIDE_TENSE] - relaxed) * Clamp(act.value, 0.0f, 1.0f);
  bool busy[2] = {busyArm(rig, 0), busyArm(rig, 1)};
  for (size_t i = 1; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    if ((busy[0] && ofArm(r.arms[0], int(i))) || (busy[1] && ofArm(r.arms[1], int(i)))) continue;
    rebase(rig, part);
    part.driveMuscle = part.muscle * muscle;
    part.bearing = std::max(part.bearing, w);
  }
  for (const Leg &leg : r.legs)
    if (leg.calf >= 0) foldLeg(rig, leg, rig.tuned[TUNE_RIDE_HIPS] * w, rig.tuned[TUNE_RIDE_KNEES] * w);
  Vec3 up = upward(), right = rightNow(rig), front = frontAs(rig, Pose::Loose);
  float farthest = rig.tuned[TUNE_AIM_FARTHEST];
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    if (busy[s] || leg.thigh < 0) continue;
    const RagdollPartState &thigh = rig.parts[leg.thigh];
    handTo(rig, s, thigh.nowCentre + up * thigh.radius, right * signOf(s) - front, w, Pose::Loose, muscle, muscle, farthest);
  }
}

/// Buckles `rig`'s strap `k` — the lap's on its pelvis, the shoulder's on its chest — to what
/// `act` is about where its part stands now: from its anchor behind the part — down behind the
/// pelvis, up behind the chest, a radius each way; to the world, at the act's point — to the part's
/// front, where the webbing lies on it, as long as it lies there plus `belt.slack`. Tied as a pull's
/// rope is (`tether`), no farther, never nearer: a strap stops what leaves the seat, and pushes
/// nothing back into it. Past its length it stretches as webbing does — `mass` on it, half the
/// body's, ringing at `rate` rad/s (`belt.hertz`) —, damped `belt.damping` of critical.
void buckle(Rig &rig, const Act &act, int k, float mass, float rate) {
  Reflexes &r = rig.reflexes;
  Belts &b = r.acts.belts;
  const RagdollPartState &part = rig.parts[k ? r.chest : r.pelvis];
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  Body *strapped = locks.TryGetBody(rig.ragdoll->GetBodyID(k ? r.chest : r.pelvis));
  bool toWorld = act.body.IsInvalid();
  Body *seat = toWorld ? &Body::sFixedToWorld : locks.TryGetBody(act.body);
  if (!strapped || !seat) return;
  Vec3 front = frontAs(rig, Pose::Loose), up = upward();
  Vec3 tie = part.nowCentre + front * part.radius;
  Vec3 anchor = toWorld && pointed(act) ? act.at : part.nowCentre - front * part.radius + up * (k ? part.radius : -part.radius);
  float length = (tie - anchor).Length() + rig.tuned[TUNE_BELT_SLACK];
  b.strap[k] = tether(*seat, *strapped, anchor, tie, length, mass, rate, rig.tuned[TUNE_BELT_DAMPING]);
  // A body it is strapped to leaves the world with its strap (`forgetBody`).
  noteHeld();
}

/// BELT's ask, by `w`: each strap buckled where none holds (`buckle`) — as it is first asked, and
/// again where the body now sits once let go of: asked about another seat (`startAct`), put
/// elsewhere at once (`dropTies`) —; each past `belt.strength` × `w` of the weight it holds — half
/// the body's — over the last step of `dt` pays out what it bears past it would stretch it by, a
/// load limiter's give: it holds on at that pull.
void askBelt(Rig &rig, const Act &act, float w, float dt) {
  const Reflexes &r = rig.reflexes;
  Belts &b = rig.reflexes.acts.belts;
  float mass = 0.5f * r.mass, rate = 2 * JPH_PI * rig.tuned[TUNE_BELT_HERTZ];
  float most = rig.tuned[TUNE_BELT_STRENGTH] * w * mass * STANDARD_GRAVITY;
  for (int k = 0; k < 2; ++k) {
    if (!b.strap[k]) {
      buckle(rig, act, k, mass, rate);
      continue;
    }
    auto &strap = static_cast<DistanceConstraint &>(*b.strap[k]);
    float over = tetherPull(strap, dt) - most;
    if (over > 0) strap.SetDistance(0, strap.GetMaxDistance() + over / (mass * rate * rate));
  }
}

}  // namespace

void askRide(Rig &rig, uint32_t kind, Act &act, float w, float dt, Vec3) {
  if (kind == ACT_RIDE) takeSeat(rig, act, dt);
  else askBelt(rig, act, w, dt);
}

void poseRide(Rig &rig, Pose pose, Vec3) {
  // Riding, seated off its feet: its limbs loose.
  if (pose != Pose::Loose) return;
  const Acts &a = rig.reflexes.acts;
  if (float w = shareOf(a, ACT_RIDE); w > 0 && riding(a)) seatedPose(rig, a.all[ACT_RIDE], w);
}

void endRide(Rig &rig, uint32_t kind) {
  if (kind == ACT_BELT) dropStraps(rig.reflexes.acts);
  else castAlone(rig);
}

bool seated(const Acts &a) { return rideAt(a, SEATED); }

void dropStraps(Acts &a, BodyID on) {
  for (Ref<TwoBodyConstraint> &strap : a.belts.strap)
    if (strap && (on.IsInvalid() || strap->GetBody1()->GetID() == on)) untie(strap);
}

void pauseStraps(Rig &rig, bool paused) {
  for (const Ref<TwoBodyConstraint> &strap : rig.reflexes.acts.belts.strap)
    if (strap) strap->SetEnabled(!paused);
}

}  // namespace trillion
