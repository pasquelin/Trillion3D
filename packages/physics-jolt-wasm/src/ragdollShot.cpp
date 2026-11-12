// A shot (`ragdollReflexes.h`, control law 11): the bullet's impulse on the part it strikes, then
// what a body does of it — the jerk of its joints, the turn a hit off its axis gives it, doubling
// over a hit in the belly, its head to the wound then to the shooter, its arms, and its knees
// giving before it falls.
#include "ragdollArms.h"
#include "ragdollScene.h"
#include "ragdollStep.h"
#include "words.h"

#include <Jolt/Physics/Body/BodyInterface.h>
#include <Jolt/Physics/Body/BodyLock.h>

using namespace JPH;

namespace trillion {

namespace {

/// Each joint up from the struck one twitches this share of the one below, the other way; the
/// twitch is over past this many times its peak's time; its joints' muscle at the peak, this much
/// more than the page's.
constexpr float SNAP_FADE = 0.6f, SNAP_OVER = 6.0f, SNAP_TONE = 2.0f;
/// The share of the turn of the bullet's moment the ground lends the body through a foot on it.
constexpr float SPIN_FOOTED = 0.5f;
/// Standing, the spin is given over this many times `SPIN_TIME` — all but a fiftieth of it —; its
/// stance then turns back to the animation's heading (`shot.turnBack`).
constexpr float SPIN_OVER = 4.0f;
/// Doubling over: the seconds it takes to come, the share of its time it then fades over, and how
/// far the pelvis sinks at guts 1, in leg lengths.
constexpr float GUTS_ONSET = 0.15f, GUTS_FADE = 0.3f, GUTS_SINK = 0.08f;
/// A bullet from in front: the cosine between the way to the shooter and the body's front.
constexpr float FRONT_SHOT = 0.3f;
/// How far the head looks toward the shooter, metres.
constexpr float SHOOTER_FAR = 10.0f;
/// The arms' reaction: the seconds it takes to come and to go, and the seconds before a fall's
/// impact over which it yields to the brace.
constexpr float ARMS_IN = 0.2f, ARMS_OUT = 0.3f, ARMS_YIELD = 0.3f;
/// The arm's muscle with its hand on the wound, a multiple of the page's: a joint's spring is as
/// stiff as the module's 60 Hz step resolves from 4 on, what holds the arm there by itself where
/// no hold carries its weight — falling, on its knees —; a wound this share of the trunk's radius
/// behind its middle is on its back.
constexpr float WOUND_TONE = 4.0f, BACK_DEPTH = 0.5f;
/// The arms held out for the fall: their shoulders' and elbows' muscle, multiples of the page's;
/// below this speed across up, m/s, the body is not yet on its way down and they go out the way
/// the bullet pushes it.
constexpr float OUT_ARM = 2.5f, OUT_ELBOW = 1.0f, OUT_SPEED = 0.3f;
/// Kneeling: the legs' and the trunk's muscle, a multiple of the page's: the stiffest spring the
/// module's 60 Hz step resolves, from 4 on — a spring's frequency is over the two parts it joins
/// alone, and on its knees a knee, a hip and the spine carry the whole body above them —; how far
/// ahead of upright the thighs swing as the knees go forward, radians.
constexpr float KNEEL_TONE = 4.0f, KNEEL_AHEAD = 0.35f;
/// How far it has sagged forward as its time on its knees ends at least, radians; the share of a
/// gut shot's fold its trunk's line from pelvis to chest turns by, the spine bending along its
/// length.
constexpr float KNEEL_SAG = 0.15f, FOLD_SEEN = 0.5f;
/// The ground's push that brings its hips over its knees: a spring's rate, Hz, and the most it
/// gives, a share of the body's weight — what feet push with before they slip.
constexpr float KNEEL_PUSH_HZ = 1.5f, KNEEL_PUSH = 0.4f;
/// The trunk's tilt past which it falls on (cos 60°); landed: its knees within this many shin
/// radii of the ground, its pelvis slower than this, m/s; and the seconds it is given past its
/// fold to land, and limp on its knees to tip over.
constexpr float KNEEL_TILT = 0.5f, KNEEL_KNEE = 2.5f, KNEEL_LANDED = 0.5f, KNEEL_LATE = 0.8f;

/// Turns the aims of part `i` and of every part hanging from it by `turn`, a turn of the world,
/// about `pivot`.
void turnAims(Rig &rig, int i, Vec3 pivot, Quat turn) {
  std::vector<RagdollPartState> &parts = rig.parts;
  for (int j = i; j < int(parts.size()); ++j) {
    int k = j;
    while (k > i) k = parts[k].parent;
    if (k != i) continue;
    parts[j].aim = pivot + turn * (parts[j].aim - pivot);
    parts[j].aimTurn = (turn * parts[j].aimTurn).Normalized();
  }
}

/// Twitches part `i`'s joint by `angle` about the axis across the bullet and its limb — the body
/// folds about the wound —, its muscle raised by the twitch's `pulse`: falling, by its motor's
/// target; standing, by its aim and those hanging from it.
void twitch(Rig &rig, int i, float angle, float pulse, Pose pose) {
  Reflexes &r = rig.reflexes;
  RagdollPartState &part = rig.parts[i];
  Vec3 limb = (pose == Pose::Aimed ? part.aimTurn : part.nowTurn) * (part.tip - part.joint);
  Vec3 axis = limb.Cross(r.shot.from).NormalizedOr(r.shot.from.GetNormalizedPerpendicular());
  if (pose == Pose::Loose) bendLoose(rig, part, axis, angle);
  else {
    turnAims(rig, i, aimedAt(part, part.joint), Quat::sRotation(axis, angle));
    r.reposed = true;
  }
  part.driveMuscle = std::max(part.driveMuscle, part.muscle * (1 + SNAP_TONE * pulse));
}

/// The first part of the spine hanging from `root`: its trunk's first joint (-1: none).
int spineFrom(const Rig &rig, int root) {
  for (size_t i = 0; i < rig.parts.size(); ++i)
    if (rig.parts[i].parent == root && (rig.parts[i].role == ROLE_SPINE || rig.parts[i].role == ROLE_CHEST)) return int(i);
  return -1;
}

/// The snap: a twitch of the joints from the struck part up to the root, the struck one's by
/// `SNAP_ANGLE`·snap at its peak, each next one `SNAP_FADE` of the one below, the other way; the
/// root struck, its trunk's first joint's alone (`Shot::twitchFrom`). It peaks `SNAP_TIME` after
/// the bullet and dies away; a planted leg, carrying the body, keeps still.
void poseSnap(Rig &rig, Pose pose) {
  const Reflexes &r = rig.reflexes;
  const Shot &shot = r.shot;
  float x = shot.time / rig.tuned[TUNE_SHOT_SNAP_TIME];
  if (shot.snap <= 0 || x > SNAP_OVER || shot.twitchFrom < 0) return;
  float pulse = x * std::exp(1 - x), angle = rig.tuned[TUNE_SHOT_SNAP_ANGLE] * shot.snap * pulse;
  for (int i = shot.twitchFrom; rig.parts[i].parent >= 0; i = rig.parts[i].parent, angle *= -SNAP_FADE) {
    bool carrying = false;
    for (const Leg &leg : r.legs) carrying = carrying || (leg.planted && (i == leg.thigh || i == leg.calf || i == leg.foot));
    if (!carrying) twitch(rig, i, angle, pulse, pose);
  }
}

/// Whether `leg`'s sole stands on the ground: planted by the balance; standing on its holds, as
/// the animation holds it (`standsOn`); or found there — the lowest end of its foot, else of its
/// shin, within `PLANT_GAP` over what the ragdoll collides with.
bool soleDown(const Rig &rig, const Leg &leg, Vec3 up) {
  if (leg.planted) return true;
  if (leg.calf < 0) return false;
  if (rig.reflexes.phase == Phase::Standing && standsOn(rig, leg, up)) return true;
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  Vec3 a = nowAt(sole, sole.endA), b = nowAt(sole, sole.endB), low = a.Dot(up) < b.Dot(up) ? a : b;
  return castScene(rig, low, up * -(sole.radius + PLANT_GAP)) >= 0;
}

/// Whether a foot of `rig` stands on the ground.
bool footDown(const Rig &rig, Vec3 up) {
  return soleDown(rig, rig.reflexes.legs[0], up) || soleDown(rig, rig.reflexes.legs[1], up);
}

/// The turn about up, rad/s, the bullet's `impulse` at `point` gives the body were it one piece:
/// its moment about the centre over the body's inertia about up there — each part's mass at its
/// distance across up, and its own body's turning about up.
float spinOf(const Rig &rig, Vec3 point, Vec3 impulse, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  float inertia = 0;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    inertia += flat(part.nowCentre - r.own, up).LengthSq() * part.mass;
    BodyLockRead lock(locks, rig.ragdoll->GetBodyID(int(i)));
    if (!lock.Succeeded() || !lock.GetBody().IsDynamic()) continue;
    const MotionProperties &motion = *lock.GetBody().GetMotionProperties();
    // Up in the frame of its inertia's principal axes, where its inverse is the diagonal.
    Vec3 axis = (lock.GetBody().GetRotation() * motion.GetInertiaRotation()).Conjugated() * up;
    Vec3 inverse = motion.GetInverseInertiaDiagonal();
    for (int k = 0; k < 3; ++k)
      if (inverse[k] > 0) inertia += axis[k] * axis[k] / inverse[k];
  }
  return inertia > 1e-6f ? (point - r.own).Cross(impulse).Dot(up) / inertia : 0.0f;
}

/// Turns the whole body `by` rad/s about up through its centre, every simulated part but the
/// soles it stands on.
void spinBody(Rig &rig, float by, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    bool sole = false;
    for (const Leg &leg : r.legs) sole = sole || (leg.planted && int(i) == soleOf(leg));
    if (sole || part.driveKinematic) continue;
    bodies.AddLinearAndAngularVelocity(rig.ragdoll->GetBodyID(int(i)), (up * by).Cross(part.nowCentre - r.own), up * by);
  }
}

/// Makes simulated at once the parts of `rig` its drive lets go of — every one limp, those the
/// animation does not move active —, as the next step would (`applyDrive`): the bullet moves them
/// though the drive came in the same commands. Each is woken; with `all`, every part is — the
/// shot's reactions drive the whole body from this step on.
void freeParts(Rig &rig, bool all) {
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  const Array<BodyID> &ids = rig.ragdoll->GetBodyIDs();
  EActivation wake = all ? EActivation::DontActivate : EActivation::Activate;
  for (size_t i = 0; i < rig.parts.size(); ++i)
    if ((rig.mode == RAGDOLL_LIMP || !rig.parts[i].kinematic) && rig.parts[i].motion != EMotionType::Dynamic)
      bodies.SetMotionType(ids[i], rig.parts[i].motion = EMotionType::Dynamic, wake);
  if (all) bodies.ActivateBodies(ids.data(), int(ids.size()));
}

/// Whether the RAGDOLL_SHOT at `w` asks the body a reaction: a strength over 0, or arms that go to
/// the wound, brace or circle.
bool asksReaction(const uint32_t *w) {
  if (w[14] == SHOT_ARMS_WOUND || w[14] == SHOT_ARMS_BRACE || w[14] == SHOT_ARMS_WINDMILL) return true;
  for (uint32_t k = 0; k < 5; ++k)
    if (f32(w + 9 + k) > 0) return true;
  return false;
}

/// The arm whose hand goes to a wound on part `struck` at `wound`: the other arm for one on an
/// arm, else the one on its side; a hand not free (`handFree`: a weapon, a grip, a grab, a joint
/// the page made) yields to the other; -1 none. None reaches a wound on the back of the trunk —
/// behind its middle by more than `BACK_DEPTH` of its radius —, out of a hand's reach from the
/// front: the snap arches the body over it.
int woundHand(const Rig &rig, int struck, Vec3 wound) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &part = rig.parts[struck];
  float behind = -(wound - part.nowCentre).Dot(rig.parts[r.pelvis].nowTurn * r.front);
  if (part.role <= ROLE_CHEST && behind > BACK_DEPTH * part.radius) return -1;
  auto has = [&](const Arm &arm) { return struck == arm.upper || struck == arm.lower || struck == arm.hand; };
  auto free = [&](int s) { return !has(r.arms[s]) && handFree(rig, s); };
  int near = (wound - r.own).Dot(rightNow(rig)) > 0 ? 1 : 0;
  if (has(r.arms[near])) near = 1 - near;
  return free(near) ? near : free(1 - near) ? 1 - near : -1;
}

/// The share of their reaction the shot's arms take `since` seconds past the body's reaction:
/// coming in over `ARMS_IN`, going over the last `ARMS_OUT` of `HOLD_WOUND`. Falling, they yield
/// to the brace as the impact comes, gone once a hand is down; on its knees there is none.
float armsWeight(const Rig &rig, float since, Pose pose) {
  const Reflexes &r = rig.reflexes;
  float hold = rig.tuned[TUNE_SHOT_HOLD_WOUND];
  float weight = smooth(since / ARMS_IN) * (1 - smooth((since - (hold - ARMS_OUT)) / ARMS_OUT));
  if (pose == Pose::Aimed || r.brace <= 0 || r.shot.kneel >= 0) return weight;
  if (r.bits & RAGDOLL_STATUS_BRACED) return 0;
  return r.impactTime >= 0 ? weight * smooth(r.impactTime / ARMS_YIELD) : weight;
}

/// Poses `arm` by `posing` — what a reaction asks of it —, brought in by `weight` from how it was
/// driven: its bones' motor targets, aims and muscles each that share of the way there.
template <class Posing>
void blendArm(Rig &rig, const Arm &arm, float weight, Posing posing) {
  const int parts[3] = {arm.upper, arm.lower, arm.hand};
  Quat local[3], aimTurn[3];
  Vec3 aim[3];
  float muscle[3];
  for (int k = 0; k < 3; ++k) {
    if (parts[k] < 0) continue;
    const RagdollPartState &part = rig.parts[parts[k]];
    local[k] = part.local;
    aimTurn[k] = part.aimTurn;
    aim[k] = part.aim;
    muscle[k] = part.driveMuscle;
  }
  posing();
  for (int k = 0; k < 3; ++k) {
    if (parts[k] < 0) continue;
    RagdollPartState &part = rig.parts[parts[k]];
    part.local = local[k].SLERP(part.local, weight).Normalized();
    part.aimTurn = aimTurn[k].SLERP(part.aimTurn, weight).Normalized();
    part.aim = aim[k] + (part.aim - aim[k]) * weight;
    part.driveMuscle = muscle[k] + (part.driveMuscle - muscle[k]) * weight;
  }
}

/// Reaches arm `s`'s hand for `wound`, by `weight`: its elbow down, out and ahead of the trunk, as
/// a hand comes to the body's front from below — to its other side as well, the trunk not in the
/// way. `up` is the world's (`upward`).
void reachWound(Rig &rig, int s, Vec3 wound, float weight, Vec3 up, Pose pose) {
  const Reflexes &r = rig.reflexes;
  const Arm &arm = r.arms[s];
  if (arm.lower < 0) return;
  const RagdollPartState &pelvis = rig.parts[r.pelvis];
  Quat turn = pose == Pose::Aimed ? pelvis.aimTurn : pelvis.nowTurn;
  Vec3 pole = turn * (r.right * (s ? 1.0f : -1.0f) + r.front) - up;
  blendArm(rig, arm, weight, [&] {
    Vec3 shoulder = shoulderOf(rig, arm, pose);
    Vec3 goal = wound - (wound - shoulder).NormalizedOr(Vec3::sAxisY()) * arm.handLength;
    armFrom(rig, arm, shoulder, goal, pole, pose);
    toneArm(rig, arm, WOUND_TONE, WOUND_TONE);
  });
}

/// Holds both arms out, by `weight`, toward where the shot body falls: from each shoulder at arm's
/// length along its way across `up` — the bullet's push while it is not yet on its way — and down,
/// elbows out and back. A hand not free (`handFree`) keeps to what holds it.
void armsOut(Rig &rig, float weight, Vec3 up, Pose pose) {
  Reflexes &r = rig.reflexes;
  const RagdollPartState &pelvis = rig.parts[r.pelvis];
  Quat turn = pose == Pose::Aimed ? pelvis.aimTurn : pelvis.nowTurn;
  Vec3 right = turn * r.right, front = turn * r.front, along = flat(r.velocity, up);
  if (along.Length() < OUT_SPEED) along = flat(-r.shot.from, up);
  Vec3 fallWay = (along.NormalizedOr(flat(front, up)) - up).NormalizedOr(-up);
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    if (!handFree(rig, s)) continue;
    blendArm(rig, arm, weight, [&] {
      Vec3 shoulder = shoulderOf(rig, arm, pose), goal = shoulder + fallWay * (arm.upperLength + arm.lowerLength);
      armFrom(rig, arm, shoulder, goal, right * (s ? 1.0f : -1.0f) - front, pose);
      toneArm(rig, arm, OUT_ARM, OUT_ELBOW);
    });
  }
}

/// Bends a falling body's spine forward by the fold a gut shot asks (`Reflexes::fold`), shared
/// among its joints.
void foldSpine(Rig &rig, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Vec3 front = rig.parts[r.pelvis].nowTurn * r.front, over = up.Cross(front).NormalizedOr(Vec3::sAxisX());
  int spine = 0;
  for (const RagdollPartState &part : rig.parts) spine += part.role == ROLE_SPINE || part.role == ROLE_CHEST;
  float each = r.fold / float(spine);
  for (RagdollPartState &part : rig.parts)
    if (part.parent >= 0 && (part.role == ROLE_SPINE || part.role == ROLE_CHEST)) bendLoose(rig, part, over, each);
}

/// How long the shot's reactions that are on last past the body's reaction, seconds: its snap's
/// twitch, its doubling over, its look to the wound then the shooter, its arms, and the wait
/// before its knees give.
float shotLasts(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  const Shot &shot = r.shot;
  bool arms = shot.arms == SHOT_ARMS_BRACE || shot.arms == SHOT_ARMS_WINDMILL || (shot.arms == SHOT_ARMS_WOUND && shot.hand >= 0);
  return std::max({shot.snap > 0 ? SNAP_OVER * rig.tuned[TUNE_SHOT_SNAP_TIME] : 0.0f,
                   shot.gut && shot.guts > 0 ? rig.tuned[TUNE_SHOT_GUTS_TIME] : 0.0f,
                   shot.look > 0 && r.head >= 0 ? 2 * rig.tuned[TUNE_SHOT_LOOK_WOUND] : 0.0f,
                   arms ? rig.tuned[TUNE_SHOT_HOLD_WOUND] : 0.0f,
                   shot.knees > 0 && !shot.knelt ? rig.tuned[TUNE_SHOT_KNEES_AFTER] : 0.0f});
}

/// The height of the ground under `rig`'s lower sole — which the animation may hold over it —: cast
/// down from its capsule's lower end as far as a sole stands over the ground (`standsOn`, four of
/// its radii); none met, the sole's own lowest point.
float groundUnder(const Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &a = rig.parts[soleOf(r.legs[0])], &b = rig.parts[soleOf(r.legs[1])];
  const RagdollPartState &sole = lowest(a, a.now, a.nowTurn, up) < lowest(b, b.now, b.nowTurn, up) ? a : b;
  Vec3 one = nowAt(sole, sole.endA), other = nowAt(sole, sole.endB);
  Vec3 from = (one.Dot(up) < other.Dot(up) ? one : other) + up * sole.radius;
  float reach = 4 * sole.radius, met = castScene(rig, from, up * -reach);
  return met >= 0 ? from.Dot(up) - met * reach : from.Dot(up) - 2 * sole.radius;
}

/// Ends the kneel: it falls on.
void endKneel(Reflexes &r) {
  r.shot.kneel = r.shot.held = -1;
  r.shot.knelt = true;
  r.bits &= ~uint32_t(RAGDOLL_STATUS_KNEELING);
}

/// The way up a kneeling body's trunk: from its pelvis to its chest, or its pelvis's own up where
/// its chest is its pelvis.
Vec3 trunkWay(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &pelvis = rig.parts[r.pelvis];
  Vec3 own = pelvis.nowTurn * r.right.Cross(r.front);
  return r.chest == r.pelvis ? own : (rig.parts[r.chest].nowCentre - pelvis.nowCentre).NormalizedOr(own);
}

/// Folds a kneeling body's legs `fold` of the way from standing to on its knees: its shins turned
/// back to the ground about its feet, its thighs swung ahead as its knees go forward, then over
/// its knees, leaned back `KNEEL_SIT`. Each joint's target is set from the turn its parent is
/// wanted at — a hip's from its parent turned by `upright`, a knee's from its thigh's —, so its
/// hips and knees hold its trunk up against its thighs, its shins and the ground under them, at
/// `tone` of the page's muscle. Returns how far behind its knees its hips then stand.
float foldLegs(Rig &rig, float fold, Quat upright, Vec3 front, Vec3 up, float tone) {
  Reflexes &r = rig.reflexes;
  float shin = fold * 0.5f * JPH_PI, thigh = std::sin(JPH_PI * fold) * KNEEL_AHEAD + fold * rig.tuned[TUNE_SHOT_KNEEL_SIT];
  Vec3 shinWay = -up * std::cos(shin) - front * std::sin(shin), thighWay = -up * std::cos(thigh) + front * std::sin(thigh);
  for (const Leg &leg : r.legs) {
    RagdollPartState &upper = rig.parts[leg.thigh], &lower = rig.parts[leg.calf];
    const RagdollPartState &parent = rig.parts[upper.parent];
    Quat hip = (upright * parent.nowTurn).Normalized();
    // From the animation's pose of each bone on the one it hangs from as that one is wanted, not
    // from where it stands: a twist a twitch gave it is not kept.
    Quat thighTurn = pointed(upper, (hip * parent.atTurn.Conjugated() * upper.atTurn).Normalized(), thighWay);
    Quat shinTurn = pointed(lower, (thighTurn * upper.atTurn.Conjugated() * lower.atTurn).Normalized(), shinWay);
    upper.local = (hip.Conjugated() * thighTurn).Normalized();
    lower.local = (thighTurn.Conjugated() * shinTurn).Normalized();
    upper.driveMuscle = upper.muscle * tone;
    lower.driveMuscle = lower.muscle * tone;
  }
  return r.legs[0].upper * std::sin(thigh);
}

/// Whether a kneeling body bears on the ground at height `ground`: a sole, or a knee, within
/// `PLANT_GAP` of it.
bool bears(const Rig &rig, float ground, Vec3 up) {
  if (feetHeight(rig, up) - ground < PLANT_GAP) return true;
  for (const Leg &leg : rig.reflexes.legs) {
    const RagdollPartState &thigh = rig.parts[leg.thigh];
    if (nowAt(thigh, thigh.tip).Dot(up) - rig.parts[leg.calf].radius - ground < PLANT_GAP) return true;
  }
  return false;
}

/// The ground's push on a kneeling body, through its feet then its knees: its hips sped toward
/// where they stand `back` behind its knees along `front` once down — its shins flat back from its
/// knees to where their lower ends stand, the knees a shin's length ahead of them —, by a spring of
/// `KNEEL_PUSH_HZ` critically damped, no more than `KNEEL_PUSH` of its weight — every part above
/// its thighs moved with them, each thigh turned about its knee, its shins and feet given none.
/// Its weight comes forward as its knees do, from the fold's start — what its feet push with moves
/// it no faster —, and stays there as its knees lift off the ground. Hips on thighs turning about
/// their knees move across the thighs alone: what goes along them would drive the knees over the
/// ground.
void pushHips(Rig &rig, float back, Vec3 front, Vec3 up, float dt) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &left = rig.parts[r.legs[0].thigh], &right = rig.parts[r.legs[1].thigh];
  Vec3 kneeL = nowAt(left, left.tip), kneeR = nowAt(right, right.tip);
  Vec3 hipL = nowAt(left, left.joint), hipR = nowAt(right, right.joint);
  Vec3 ankles = (ankleNow(rig, r.legs[0]) + ankleNow(rig, r.legs[1])) * 0.5f, hips = (hipL + hipR) * 0.5f;
  Vec3 down = ankles + front * (0.5f * (r.legs[0].lower + r.legs[1].lower) - back);
  float omega = 2 * JPH_PI * KNEEL_PUSH_HZ, most = KNEEL_PUSH * world().system->GetGravity().Length();
  Vec3 push = flat(down - hips, up) * (omega * omega) - flat(rig.parts[r.pelvis].speed, up) * (2 * omega);
  if (float asked = push.Length(); asked > most) push *= most / asked;
  Vec3 thighs = ((hipL - kneeL).NormalizedOr(up) + (hipR - kneeR).NormalizedOr(up)).NormalizedOr(up);
  Vec3 change = push * dt;
  change -= thighs * change.Dot(thighs);
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    bool shin = false, thigh = false;
    for (const Leg &leg : r.legs) {
      shin = shin || int(i) == leg.calf || int(i) == leg.foot;
      thigh = thigh || int(i) == leg.thigh;
    }
    if (shin || part.driveKinematic) continue;
    BodyID id = rig.ragdoll->GetBodyID(int(i));
    if (!thigh) {
      bodies.AddLinearVelocity(id, change);
      continue;
    }
    // Its hip end moves with the hips, its knee end not at all.
    Vec3 knee = nowAt(part, part.tip), along = nowAt(part, part.joint) - knee;
    Vec3 turn = along.Cross(change) / std::max(along.LengthSq(), 1e-6f);
    bodies.AddLinearAndAngularVelocity(id, turn.Cross(part.nowCentre - knee), turn);
  }
}

/// The shot's look, `since` seconds past the body's reaction: the head to `wound`, unless the wound
/// is its own, for `shot.lookWound`, then to where the bullet came from, by the shot's `look` —
/// from the way the page's look turns it (`Targets::look`), else from the animation's.
void lookShot(Rig &rig, Vec3 wound, float since, float dt, Pose pose) {
  const Reflexes &r = rig.reflexes;
  const Shot &shot = r.shot;
  const RagdollPartState &head = rig.parts[r.head];
  auto role = rig.parts[shot.part].role;
  bool atWound = role != ROLE_HEAD && role != ROLE_NECK && since < rig.tuned[TUNE_SHOT_LOOK_WOUND];
  Vec3 point = atWound ? wound : head.nowCentre + shot.from * SHOOTER_FAR;
  if (!r.targets.looks || shot.look >= 1) {
    lookAt(rig, point, shot.look, dt, pose);
    return;
  }
  Vec3 eye = pose == Pose::Aimed ? aimedAt(head, head.centre) : head.nowCentre;
  Vec3 page = (r.targets.look - eye).NormalizedOr(Vec3::sZero()), own = (point - eye).NormalizedOr(page);
  lookAt(rig, eye + (page + (own - page) * shot.look).NormalizedOr(own), 1.0f, dt, pose);
}

}  // namespace

void takeShot(Rig &rig, const uint32_t *w) {
  Reflexes &r = rig.reflexes;
  int struck = int(std::min(w[2], uint32_t(rig.parts.size() - 1)));
  Vec3 point = vec3(w + 3), impulse = vec3(w + 6), up = upward();
  // Shot where the animation moves it, or asleep — let go of by the level of detail —, it takes
  // nothing: the page lets go of it first. What its drive asks decides, though its bodies take
  // their motion at the next step.
  bool simulated = rig.mode == RAGDOLL_LIMP || (rig.mode == RAGDOLL_ACTIVE && !rig.parts[struck].kinematic);
  if (impulse.IsNearZero(1e-12f) || !simulated) return;
  bool reacts = asksReaction(w);
  freeParts(rig, reacts);
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  BodyID body = rig.ragdoll->GetBodyID(struck);
  // A shot that asks no reaction is a plain hit (`IMPULSE_AT`): the bullet's push, the body struck
  // kept from sleeping as a hit keeps it, the stagger it gives; no reflex runs for it, and a shot
  // it is taking goes on.
  if (!reacts) {
    bodies.AddImpulse(body, impulse, RVec3(point));
    bodies.ResetSleepTimer(body);
    return noteRagdollHit(rig.parts[struck].slot, impulse);
  }
  // Where its parts stand as the bullet lands: a ragdoll at rest was not measured this step.
  rig.measured = false;
  measureParts(rig);
  rig.measured = false;
  bodies.AddImpulse(body, impulse, RVec3(point));
  // Shot again on its knees, it kneels on.
  Shot before = r.shot;
  Shot &shot = r.shot = Shot{};
  if (before.kneel >= 0) shot = before;
  // Standing, it stays turned as the last shot turned it.
  if (before.time >= 0) shot.turned = before.turned;
  shot.time = 0;
  shot.limp = false;
  shot.part = struck;
  shot.twitchFrom = rig.parts[struck].parent < 0 ? spineFrom(rig, struck) : struck;
  const RagdollPartState &part = rig.parts[struck];
  shot.wound = part.nowTurn.Conjugated() * (point - part.now);
  shot.from = -impulse.Normalized();
  float *strengths[] = {&shot.snap, &shot.spin, &shot.guts, &shot.knees, &shot.look};
  for (uint32_t k = 0; k < 5; ++k) *strengths[k] = Clamp(f32(w + 9 + k), 0.0f, 1.0f);
  if (shot.kneel >= 0) shot.knees = std::max(shot.knees, before.knees);
  shot.arms = std::min(w[14], uint32_t(SHOT_ARMS_AIM));
  Vec3 front = rig.parts[r.pelvis].nowTurn * r.front;
  shot.gut = (part.role == ROLE_PELVIS || part.role == ROLE_SPINE) && shot.from.Dot(front) > FRONT_SHOT;
  shot.hand = woundHand(rig, struck, point);
  // The ground lends the body its turn through a foot on it; in the air, the bullet's own push
  // alone turns it.
  float most = rig.tuned[TUNE_SHOT_SPIN_MOST];
  float spin = shot.spin > 0 && footDown(rig, up) ? SPIN_FOOTED * rig.tuned[TUNE_SHOT_SPIN_GAIN] * shot.spin * spinOf(rig, point, impulse, up) : 0.0f;
  shot.spinLeft = Clamp(spin, -most, most);
  noteRagdollHit(part.slot, impulse);
  wakeRig(rig);
}

void shotStep(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  Shot &shot = r.shot;
  shot.time += dt;
  float spinTime = rig.tuned[TUNE_SHOT_SPIN_TIME];
  bool standing = r.phase == Phase::Standing;
  // Standing, the spin given, its stance turns back to the animation's heading no faster than a
  // body turns on its feet (`shot.turnBack`); off its feet, no stance is turned.
  if (!standing) shot.turned = 0;
  else if (shot.time > SPIN_OVER * spinTime) {
    float back = rig.tuned[TUNE_SHOT_TURN_BACK] * dt;
    shot.spinLeft = 0;
    shot.turned -= Clamp(shot.turned, -back, back);
  }
  if (shot.spinLeft != 0) {
    float give = shot.spinLeft * std::min(1.0f, dt / spinTime);
    // Standing, its holds would take a turn of its bodies back within a twentieth of a second: its
    // stance turns about its pelvis (`aimTrunk`), its balance on or off, as fast as the spin still to
    // give, its head and arms posed within it, its planted feet where they stand, and the holds
    // carry the body round.
    if (standing) shot.turned += shot.spinLeft * dt;
    else spinBody(rig, give, upward());
    shot.spinLeft = std::abs(shot.spinLeft - give) < 1e-3f ? 0.0f : shot.spinLeft - give;
  }
  float span = rig.tuned[TUNE_SHOT_GUTS_TIME];
  if (shot.gut && shot.guts > 0 && shot.time < span) {
    float fade = 1 - smooth((shot.time - (1 - GUTS_FADE) * span) / (GUTS_FADE * span));
    float bent = shot.guts * smooth(shot.time / GUTS_ONSET) * fade;
    r.fold = rig.tuned[TUNE_SHOT_GUTS_BEND] * bent;
    r.crouch = GUTS_SINK * (r.legs[0].upper + r.legs[0].lower) * bent;
  }
  // Its knees give once it has stood long enough, if its balance was not lost before.
  if (shot.knees > 0 && shot.kneel < 0 && !shot.knelt && r.phase == Phase::Standing && shot.time >= rig.tuned[TUNE_SHOT_KNEES_AFTER])
    loseBalance(rig);
  // It lasts while a reaction is on, it kneels, or its spin turns it.
  bool spun = shot.spinLeft != 0 || shot.turned != 0;
  if (shot.time > rig.tuned[TUNE_BODY_REACTION] + shotLasts(rig) && shot.kneel < 0 && !spun) shot.time = -1;
}

void poseShot(Rig &rig, float dt, Pose pose) {
  Reflexes &r = rig.reflexes;
  Shot &shot = r.shot;
  // Gone limp on its knees, nothing poses it, tipped over and falling on as well.
  if (shot.time < 0 || shot.limp) return;
  Vec3 up = upward();
  poseSnap(rig, pose);
  float since = shot.time - rig.tuned[TUNE_BODY_REACTION];
  // Where the wound is aimed, standing: what the hand reaches for is where the body is going.
  const RagdollPartState &struck = rig.parts[shot.part];
  Vec3 wound = pose == Pose::Aimed ? aimedAt(struck, shot.wound) : nowAt(struck, shot.wound);
  // From the body's reaction on, the head turns as the shot's look asks; till then it keeps to the
  // page's look (`poseTargets`).
  if (shot.look > 0 && r.head >= 0 && since >= 0) lookShot(rig, wound, since, dt, pose);
  // Falling, the trunk doubles over by its joints; standing, the stance folds (`balance`).
  if (pose == Pose::Loose && r.fold > 0) foldSpine(rig, up);
  float weight = armsWeight(rig, since, pose);
  if (weight <= 0) return;
  if (shot.arms == SHOT_ARMS_WINDMILL) return windmillArms(rig, weight, dt, pose);
  if (shot.arms == SHOT_ARMS_BRACE) return armsOut(rig, weight, up, pose);
  if (shot.arms != SHOT_ARMS_WOUND || shot.hand < 0) return;
  // A hand on the wound; both on a belly's.
  reachWound(rig, shot.hand, wound, weight, up, pose);
  int other = 1 - shot.hand;
  if (shot.gut && handFree(rig, other)) reachWound(rig, other, wound, weight, up, pose);
}

bool beginKneel(Rig &rig) {
  Reflexes &r = rig.reflexes;
  Shot &shot = r.shot;
  if (shot.time < 0 || shot.knees <= 0 || shot.kneel >= 0 || shot.knelt) return false;
  // It kneels where a foot stands: in the air there is nothing to kneel on, and its knees gave
  // for this shot all the same.
  Vec3 up = upward();
  if (r.legs[0].calf < 0 || r.legs[1].calf < 0 || !footDown(rig, up)) {
    shot.knelt = true;
    return false;
  }
  shot.kneelFront = flat(rig.parts[r.pelvis].nowTurn * r.front, up).NormalizedOr(Vec3::sAxisZ());
  shot.ground = groundUnder(rig, up);
  shot.kneel = 0;
  shot.held = -1;
  return true;
}

bool kneel(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  Shot &shot = r.shot;
  if (shot.kneel < 0) return false;
  // Let go of — limp, or taken back by the animation —, it kneels no more.
  if (rig.mode != RAGDOLL_ACTIVE) return (endKneel(r), false);
  shot.kneel += dt;
  if (shot.held >= 0) shot.held += dt;
  Vec3 up = upward(), front = shot.kneelFront, trunk = trunkWay(rig);
  float folding = rig.tuned[TUNE_SHOT_KNEEL_FOLD], stay = rig.tuned[TUNE_SHOT_KNEEL_TIME] * shot.knees;
  // It falls on once its trunk has tipped too far to hold, or its knees never came down, or it
  // has lain limp on them long enough.
  bool late = shot.held < 0 ? shot.kneel > folding + KNEEL_LATE : shot.held > stay + KNEEL_LATE;
  if (late || trunk.Dot(up) < KNEEL_TILT) return (endKneel(r), false);
  // Its time on its knees up, it goes limp there and tips over.
  if (shot.held > stay) {
    for (RagdollPartState &part : rig.parts) part.driveMuscle = 0;
    shot.limp = true;
    return true;
  }
  // Its hips hold its trunk up, stooped — the more as a gut shot folds it —; through its time
  // there it sags forward. Its muscles hold it firm till they let go: weaker, the springs of its
  // knees, hips and spine would buckle under the body they carry.
  float spent = shot.held > 0 && stay > 0 ? shot.held / stay : 0.0f, stoop = rig.tuned[TUNE_SHOT_KNEEL_STOOP];
  stoop += (std::max(2 * stoop, KNEEL_SAG) - stoop) * spent + FOLD_SEEN * r.fold;
  Vec3 lean = up * std::cos(stoop) + front * std::sin(stoop);
  float back = foldLegs(rig, smooth(shot.kneel / folding), Quat::sFromTo(trunk, lean), front, up, KNEEL_TONE);
  for (RagdollPartState &part : rig.parts)
    if (part.role <= ROLE_HEAD) part.driveMuscle = std::max(part.driveMuscle, part.muscle * KNEEL_TONE);
  // The ground pushes through what bears on it.
  if (bears(rig, shot.ground, up)) pushHips(rig, back, front, up, dt);
  // Landed: both knees down, its drop over.
  const RagdollPartState &left = rig.parts[r.legs[0].thigh], &right = rig.parts[r.legs[1].thigh];
  float knee = std::max(nowAt(left, left.tip).Dot(up), nowAt(right, right.tip).Dot(up)) - shot.ground;
  if (shot.held < 0 && knee < KNEEL_KNEE * rig.parts[r.legs[0].calf].radius && std::abs(rig.parts[r.pelvis].speed.Dot(up)) < KNEEL_LANDED) {
    shot.held = 0;
    r.bits |= RAGDOLL_STATUS_KNEELING;
  }
  return true;
}

}  // namespace trillion
