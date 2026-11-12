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

/// RIDE's ask: its seat — the act's point on the body it is about, that body's origin with none
/// given — within `ride.seat` of its pelvis, it sits there (seated); asked away from it, it takes it
/// — off its feet, it lets itself down into it — within `ride.sit`. Seated, its pelvis gone past
/// `ride.seat` of its seat, or its seat gone with its body — or not taken in time —, it is thrown
/// out, for as long as it is asked: its fall begins anew and its fall's own reflexes take it — it
/// braces, guards its head, rolls if trained, lands. Riding, its seat bears it off its feet: it
/// neither balances, lands nor braces (`Acts::borne`), and has not fallen.
void takeSeat(Rig &rig, Act &act) {
  Reflexes &r = rig.reflexes;
  // Asked anew, it takes its seat anew, whatever stage the ride it eased out of had reached.
  if (act.time == 0) toStage(act, SITTING);
  int stage = stageOf(act);
  if (stage == THROWN) return;
  Vec3 seat;
  bool in = pointOf(act, seat) && (rig.parts[r.pelvis].nowCentre - seat).Length() <= rig.tuned[TUNE_RIDE_SEAT];
  if (in && stage == SITTING) toStage(act, SEATED);
  else if (!in && (stage == SEATED || sinceStage(act) > rig.tuned[TUNE_RIDE_SIT])) {
    toStage(act, THROWN);
    fallAgain(rig);
    return;
  }
  // Off its feet it leaves them, nothing lost — no fall's reactions —; lying, it is borne off again.
  if (r.phase == Phase::Standing) leaveFeet(rig);
  else if (r.phase != Phase::Falling) fallAgain(rig);
  r.acts.borne = true;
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
/// page's — unaware, its head and limbs loll with each jolt, as far as its joints let them — toward
/// `ride.tense` of it — braced, it tenses —; its hips and knees folded `ride.hips` and
/// `ride.knees`, seated; its free hands on its thighs, its elbows out.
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
  if (kind == ACT_RIDE) takeSeat(rig, act);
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
