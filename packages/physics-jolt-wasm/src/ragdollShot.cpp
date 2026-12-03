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

/// The twitch is over past this many times its peak's time (`shot.snapTime`): its pulse x·e^(1−x)
/// is then under a fiftieth of its peak.
constexpr float SNAP_OVER = 6.0f;
/// Standing, the spin is given over this many times `shot.spinTime` — all but a fiftieth of it —;
/// its stance then turns back to the animation's heading (`shot.turnBack`).
constexpr float SPIN_OVER = 4.0f;
/// How far the head looks toward the shooter, metres: a point along the way the bullet came, far
/// enough that the look's own lead toward it is none.
constexpr float SHOOTER_FAR = 10.0f;

/// Turns the aims of part `i` and of every part hanging from it by `turn`, a turn of the world,
/// about `pivot`.
void turnAims(Rig &rig, int i, Vec3 pivot, Quat turn) {
  std::vector<RagdollPartState> &parts = rig.parts;
  for (int j = i; j < int(parts.size()); ++j) {
    if (!hangsFrom(parts, j, i)) continue;
    parts[j].aim = pivot + turn * (parts[j].aim - pivot);
    parts[j].aimTurn = (turn * parts[j].aimTurn).Normalized();
  }
}

/// Twitches part `i`'s joint by `angle` about the axis across the bullet and its limb — the body
/// folds about the wound —, its muscle raised to `muscle` of the page's: falling, by its motor's
/// target; standing, by its aim and those hanging from it.
void twitch(Rig &rig, int i, float angle, float muscle, Pose pose) {
  Reflexes &r = rig.reflexes;
  RagdollPartState &part = rig.parts[i];
  Vec3 limb = turnAs(part, pose) * (part.tip - part.joint);
  Vec3 axis = limb.Cross(r.shot.from).NormalizedOr(r.shot.from.GetNormalizedPerpendicular());
  if (pose == Pose::Loose) bendLoose(rig, part, axis, angle);
  else {
    turnAims(rig, i, aimedAt(part, part.joint), Quat::sRotation(axis, angle));
    r.reposed = true;
  }
  tone(part, muscle);
}

/// The first part of the spine hanging from `root`: its trunk's first joint (-1: none).
int spineFrom(const Rig &rig, int root) {
  for (size_t i = 0; i < rig.parts.size(); ++i)
    if (rig.parts[i].parent == root && (rig.parts[i].role == ROLE_SPINE || rig.parts[i].role == ROLE_CHEST)) return int(i);
  return -1;
}

/// The snap: a twitch of the joints from the struck part up to the root, the struck one's by
/// `shot.snapAngle`·snap at its peak, each next one `shot.snapFade` of the one below, the other
/// way, its muscle `shot.snapTone` more than the page's at the peak; the root struck, its trunk's
/// first joint's alone (`Shot::twitchFrom`). It peaks `shot.snapTime` after the bullet and dies
/// away; a planted leg, carrying the body, keeps still.
void poseSnap(Rig &rig, Pose pose) {
  const Reflexes &r = rig.reflexes;
  const Shot &shot = r.shot;
  float x = shot.time / rig.tuned[TUNE_SHOT_SNAP_TIME];
  if (shot.snap <= 0 || x > SNAP_OVER || shot.twitchFrom < 0) return;
  float pulse = x * std::exp(1 - x), angle = rig.tuned[TUNE_SHOT_SNAP_ANGLE] * shot.snap * pulse;
  float fade = rig.tuned[TUNE_SHOT_SNAP_FADE], muscle = 1 + rig.tuned[TUNE_SHOT_SNAP_TONE] * pulse;
  for (int i = shot.twitchFrom; rig.parts[i].parent >= 0; i = rig.parts[i].parent, angle *= -fade) {
    int leg = rig.parts[i].leg;
    if (leg < 0 || !r.legs[leg].planted) twitch(rig, i, angle, muscle, pose);
  }
}

/// Whether `leg`'s sole stands on the ground: planted by the balance; standing on its holds, as
/// the animation holds it (`standsOn`); or found there — the lowest end of its foot, else of its
/// shin, within `body.touchGap` over what the ragdoll collides with.
bool soleDown(const Rig &rig, const Leg &leg, Vec3 up) {
  if (leg.planted) return true;
  if (leg.calf < 0) return false;
  if (rig.reflexes.phase == Phase::Standing && standsOn(rig, leg, up)) return true;
  return groundUnder(rig, leg, up);
}

/// Whether a foot of `rig` stands on the ground.
bool footDown(const Rig &rig, Vec3 up) {
  return soleDown(rig, rig.reflexes.legs[0], up) || soleDown(rig, rig.reflexes.legs[1], up);
}

/// The turn about up, rad/s, the bullet's `impulse` at `point` gives the body were it one piece:
/// its moment about the centre over the body's inertia about up there — each part's mass at its
/// distance across up, and its own body's turning about up; a part torn off is none of it.
float spinOf(const Rig &rig, Vec3 point, Vec3 impulse, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  float inertia = 0;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    if (part.torn) continue;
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
/// behind its middle by more than `shot.backDepth` of its radius —, out of a hand's reach from the
/// front: the snap arches the body over it.
int woundHand(const Rig &rig, int struck, Vec3 wound) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &part = rig.parts[struck];
  float behind = -(wound - part.nowCentre).Dot(frontAs(rig, Pose::Loose));
  if (ofTrunk(part) && behind > rig.tuned[TUNE_SHOT_BACK_DEPTH] * part.radius) return -1;
  auto free = [&](int s) { return !ofArm(r.arms[s], struck) && handFree(rig, s); };
  int near = (wound - r.own).Dot(rightNow(rig)) > 0 ? 1 : 0;
  if (ofArm(r.arms[near], struck)) near = 1 - near;
  return free(near) ? near : free(1 - near) ? 1 - near : -1;
}

/// The share of their reaction the shot's arms take `since` seconds past the body's reaction:
/// coming in over `shot.armsIn` — from that reaction, a hand that takes the wound over later from
/// when it was given it (`Shot::handFrom`) —, going over the last `shot.armsOut` of
/// `shot.holdWound`. Falling, they yield to the brace over the last `shot.armsYield` before the
/// impact, gone once a hand is down; on its knees there is none.
float armsWeight(const Rig &rig, float since, Pose pose) {
  const Reflexes &r = rig.reflexes;
  float hold = rig.tuned[TUNE_SHOT_HOLD_WOUND], in = rig.tuned[TUNE_SHOT_ARMS_IN], out = rig.tuned[TUNE_SHOT_ARMS_OUT];
  float weight = smooth((since - r.shot.handFrom) / in) * (1 - smooth((since - (hold - out)) / out));
  if (pose == Pose::Aimed || r.inFall.brace <= 0 || r.shot.kneel >= 0) return weight;
  if (r.bits & RAGDOLL_STATUS_BRACED) return 0;
  return r.impactTime >= 0 ? weight * smooth(r.impactTime / rig.tuned[TUNE_SHOT_ARMS_YIELD]) : weight;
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

/// Poses `arm` from `shoulder` to `wrist`, its elbow toward `pole` (`poseArm`), by `weight`
/// (`blendArm`), as stiff as the world's step resolves a joint's spring (`shot.woundTone`): what
/// holds the arm there by itself where no hold carries its weight — falling, on its knees.
void poseWoundArm(Rig &rig, const Arm &arm, Vec3 shoulder, Vec3 wrist, Vec3 pole, float weight, Pose pose) {
  float muscle = rig.tuned[TUNE_SHOT_WOUND_TONE] / world().fixedStep, farthest = rig.tuned[TUNE_AIM_FARTHEST];
  blendArm(rig, arm, weight, [&] {
    (void)poseArm(rig, arm, shoulder, wrist, pole, pose, farthest);
    toneArm(rig, arm, muscle, muscle);
  });
}

/// Lays arm `s`'s palm's middle at `palm`, a point clear of the body (`palmOn`), by `weight`, on a
/// surface whose way out is `outward`: moved along that surface out to where its arm folds, nearer
/// its shoulder than that (`folded`), then, where that moved it, out of the body again along that
/// way where the move leaves it in a part of its own (`outOfBody`); a palm the fold leaves where it
/// was is clear already. That walk takes it farther from a shoulder standing behind the surface;
/// from one standing before it, `h` from its plane, it may bring it nearer, by span − √(span² − h²)
/// at most — the fold's span (`foldedSpan`) down to how near the walk passes the shoulder —, and
/// `reach`'s own fold (`folded`) still holds the elbow within its joint. Its arm is posed to the
/// palm where it lies — its forearm and hand one link (`wristOnLink`), its elbow where `reachWound`
/// says —, never cleared of the body again (`poseArm`). Returns where the palm lies.
Vec3 layPalm(Rig &rig, int s, Vec3 palm, Vec3 outward, float weight, Vec3 up, Pose pose) {
  const Arm &arm = rig.reflexes.arms[s];
  Vec3 shoulder = shoulderOf(rig, arm, pose), pole = rightAs(rig, pose) * signOf(s) + frontAs(rig, pose) - up;
  float link = arm.palmLink;
  Vec3 laid = folded(arm, shoulder, palm, link, outward, pole);
  if (laid != palm) palm = outOfBody(rig, laid, outward, handRadius(rig, arm), pose);
  poseWoundArm(rig, arm, shoulder, wristOnLink(arm, shoulder, palm, pole, link), pole, weight, pose);
  return palm;
}

/// Draws in, by `weight`, the arm whose forearm `stump` is the stump a shot's wound moved to — its
/// hand torn off (`woundOnStump`), an arm the reflexes no longer have (`ragdollTear.cpp`
/// loseLimbs) —: its forearm's tip brought before its chest's middle, its forearm's radius off the
/// chest's front, its elbow out at its side and down (`elbowPole`), as stiffly as the hand laid on
/// it is held (`shot.woundTone`), where the hand left lays its palm on it. Held out where the
/// animation holds it, an arm's stump stands farther from the other shoulder than that arm reaches.
/// A stump that is no forearm on an upper arm — torn at the elbow or the shoulder, at the trunk
/// already — is left where it stands.
void drawStumpIn(Rig &rig, int stump, float weight, Vec3 up, Pose pose) {
  const RagdollPartState &lower = rig.parts[size_t(stump)];
  if (lower.role != ROLE_LOWER_ARM || lower.parent < 0) return;
  const RagdollPartState &upper = rig.parts[size_t(lower.parent)];
  if (upper.role != ROLE_UPPER_ARM) return;
  Arm arm;
  arm.upper = lower.parent;
  arm.lower = stump;
  arm.upperLength = (upper.tip - upper.joint).Length();
  arm.lowerLength = (lower.tip - lower.joint).Length();
  mapArm(rig, arm);
  const RagdollPartState &chest = rig.parts[size_t(rig.reflexes.chest)];
  Vec3 goal = centreAs(chest, pose) + frontAs(rig, pose) * (chest.radius + lower.radius);
  Vec3 pole = elbowPole(rig, lower.side > 0 ? 1 : 0, pose, up);
  poseWoundArm(rig, arm, shoulderOf(rig, arm, pose), goal, pole, weight, pose);
}

}  // namespace

void reachWound(Rig &rig, int s, int over, Vec3 wound, Vec3 outward, float weight, Vec3 up, Pose pose) {
  const Reflexes &r = rig.reflexes;
  const Arm &arm = r.arms[s];
  // The hand under laid on the wound, found once where its arm lays it; the hand over laid in its
  // turn on the back of it: the palm under, the hand under's radius further out.
  Vec3 palm = layPalm(rig, s, palmOn(rig, arm, wound, outward, pose), outward, weight, up, pose);
  if (over < 0) return;
  Vec3 back = palm + outward * handRadius(rig, arm);
  (void)layPalm(rig, over, palmOn(rig, r.arms[over], back, outward, pose), outward, weight, up, pose);
}

namespace {

/// Holds both arms out, by `weight`, toward where the shot body falls: from each shoulder at arm's
/// length along its way across `up` — the bullet's push while it is slower across up than
/// `shot.outSpeed`, not yet on its way — and down, elbows out and back, its shoulders and elbows
/// at `shot.outArm` and `shot.outElbow` of the page's muscle. A hand not free (`handFree`) keeps to
/// what holds it.
void armsOut(Rig &rig, float weight, Vec3 up, Pose pose) {
  Reflexes &r = rig.reflexes;
  Vec3 right = rightAs(rig, pose), front = frontAs(rig, pose), along = flat(r.velocity, up);
  if (along.Length() < rig.tuned[TUNE_SHOT_OUT_SPEED]) along = flat(-r.shot.from, up);
  Vec3 fallWay = (along.NormalizedOr(flat(front, up)) - up).NormalizedOr(-up);
  float shoulders = rig.tuned[TUNE_SHOT_OUT_ARM], elbows = rig.tuned[TUNE_SHOT_OUT_ELBOW], farthest = rig.tuned[TUNE_AIM_FARTHEST];
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    if (!handFree(rig, s)) continue;
    blendArm(rig, arm, weight, [&] {
      Vec3 shoulder = shoulderOf(rig, arm, pose), goal = shoulder + fallWay * armOf(arm);
      armFrom(rig, arm, shoulder, goal, right * signOf(s) - front, pose, farthest);
      toneArm(rig, arm, shoulders, elbows);
    });
  }
}

/// Bends a falling body's spine forward by the fold a gut shot asks (`Reflexes::fold`), shared
/// among its joints.
void foldSpine(Rig &rig, Vec3 up) {
  bendTrunk(rig, up.Cross(frontAs(rig, Pose::Loose)).NormalizedOr(Vec3::sAxisX()), rig.reflexes.fold);
}

/// How long the shot's reactions that are on last past the body's reaction, seconds: its snap's
/// twitch, its doubling over, its look to the wound then the shooter, its arms, and the wait
/// before its knees give. Its wounds keep their own clock (`Shot::woundTime`).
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

/// Whether a bullet meets bone in a part of `role`: the pelvis, the chest, a shoulder (its upper
/// arm), the neck, the head — flesh in the belly and a limb's muscle (`bullet.bone`).
bool bony(uint32_t role) {
  return role == ROLE_PELVIS || role == ROLE_CHEST || role == ROLE_UPPER_ARM || role == ROLE_NECK || role == ROLE_HEAD;
}

/// What is left of a wound `time` seconds after its shot: whole for `bullet.weak`, then back to none
/// over `bullet.recover`.
float woundAt(const Rig &rig, float time) {
  return 1 - Clamp((time - rig.tuned[TUNE_BULLET_WEAK]) / rig.tuned[TUNE_BULLET_RECOVER], 0.0f, 1.0f);
}

/// `hit` added to `was`, both shares of what a body holds, as `bullet.adds` asks: the larger of the
/// two at 0, `was` and `hit` of what it left whole at 1.
float added(const Rig &rig, float was, float hit) {
  float larger = std::max(was, hit);
  return larger + rig.tuned[TUNE_BULLET_ADDS] * (was + (1 - was) * hit - larger);
}

/// The wounds of a bullet on part `struck` — `bullet.give` on it and on all hanging from it, a
/// bone's `bone` times less — and its wear on the whole body (`bullet.wear`), each added to what
/// the shot `before` left of its own (`added`), their clock started anew (`Shot::woundTime`). A
/// bullet that wounds nothing, on a body no wound is left on, writes none.
void woundBy(Rig &rig, const Shot &before, int struck, float bone) {
  Shot &shot = rig.reflexes.shot;
  float left = woundLeft(rig, before), give = rig.tuned[TUNE_BULLET_GIVE] / bone, wear = rig.tuned[TUNE_BULLET_WEAR];
  shot.wounded = false;
  shot.woundTime = -1;
  if (give <= 0 && wear <= 0 && left <= 0) return;
  shot.worn = added(rig, before.worn * left, wear);
  bool wounded = shot.worn > 0;
  std::vector<RagdollPartState> &parts = rig.parts;
  for (int j = 0; j < int(parts.size()); ++j) {
    parts[j].wound = added(rig, parts[j].wound * left, hangsFrom(parts, j, struck) ? give : 0.0f);
    wounded = wounded || parts[j].wound > 0;
  }
  shot.wounded = wounded;
  if (wounded) shot.woundTime = 0;
}

/// The height of the ground under `rig`'s lower sole — which the animation may hold over it —: cast
/// down from its capsule's lower end as far as a sole stands over the ground (`standsOn`, four of
/// its radii), what it met in `under`; none met, the sole's own lowest point, and nothing under it.
float groundUnder(const Rig &rig, Vec3 up, Met &under) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &a = rig.parts[soleOf(r.legs[0])], &b = rig.parts[soleOf(r.legs[1])];
  const RagdollPartState &sole = lowestNow(a, up) < lowestNow(b, up) ? a : b;
  Vec3 one = nowAt(sole, sole.endA), other = nowAt(sole, sole.endB);
  Vec3 from = (one.Dot(up) < other.Dot(up) ? one : other) + up * sole.radius;
  under = Met{};
  float reach = 4 * sole.radius, met = castScene(rig, from, up * -reach, &under, up);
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
  Vec3 own = pelvis.nowTurn * r.up;
  return r.chest == r.pelvis ? own : (rig.parts[r.chest].nowCentre - pelvis.nowCentre).NormalizedOr(own);
}

/// How a kneeling leg comes down on its knee (`legDown`): how far on past flat its shin turns,
/// radians — none for a leg that comes down on its ankle —; what of it stays on the ground — the
/// end of its foot, as it stands on its shin, that meets the ground as its shin turns on past flat,
/// else its ankle —, where that stands now, and how far ahead of it the leg's knee lands, metres;
/// its foot (-1: none) and that foot's turn on its shin, laid.
struct LegDown {
  float lift = 0;
  Vec3 base = Vec3::sZero();
  float reach = 0;
  int foot = -1;
  Quat laid = Quat::sIdentity();
};

/// How leg `s` of a kneeling `rig` comes down: its shin turned on past flat, its foot held on it as
/// it stands there now, till that foot reaches the ground with its knee down — every end of the
/// foot's capsule its radius over the ground under a knee its calf's radius over it, as a knee
/// bears (`bears`), read in the shin's own frame. The end that asks the most turn stays on the
/// ground, that turn the shin's, the knee as far ahead of it as the shin so turned reaches: a foot
/// on its toes holds them near under its ankle and its shin far past flat, a foot laid back along
/// its shin sets them farther behind its knee and lets its shin down nearer flat. Its foot's
/// laid pose: laid back along its shin as far as its ankle turns — from its pose on its shin at
/// this step (`local`: the animation's, as the pose follower set it), held within its joint's own
/// limits (`withinLimits`). A leg with no foot comes down as a shin does: on its ankle, its knee a
/// shin's length ahead; so does one whose foot stays clear of the ground under a flat shin.
LegDown legDown(const Rig &rig, int s) {
  const Leg &leg = rig.reflexes.legs[s];
  LegDown down{0.0f, ankleNow(rig, leg), leg.lower};
  if (leg.foot < 0) return down;
  const RagdollPartState &calf = rig.parts[leg.calf], &foot = rig.parts[leg.foot];
  Vec3 along = (calf.tip - calf.joint).NormalizedOr(-Vec3::sAxisY());
  down.foot = leg.foot;
  down.laid = withinLimits(foot, rig.footLimits[s], pointed(foot, foot.local, along));
  // Each end from the knee in the shin's frame, its foot turned on it as it stands: `x` along the
  // shin, `y` toward the side its foot lies on; the shin turned on past flat by β, it stands
  // x·sin β − y·cos β over the knee.
  Quat stands = (calf.nowTurn.Conjugated() * foot.nowTurn).Normalized();
  Vec3 toes = stands * (foot.tip - foot.joint);
  Vec3 aside = (toes - along * toes.Dot(along)).NormalizedOr(Vec3::sZero());
  float clear = foot.radius - calf.radius, lift = 0, a = 0, b = 0;
  Vec3 end = foot.endA;
  for (Vec3 at : {foot.endA, foot.endB}) {
    Vec3 to = foot.onParent - calf.joint + stands * (at - foot.joint);
    float x = to.Dot(along), y = to.Dot(aside), span = std::sqrt(x * x + y * y);
    // An end on the knee itself asks no turn.
    if (span <= 0) continue;
    float turn = std::atan2(y, x) + std::asin(Clamp(clear / span, -1.0f, 1.0f));
    if (turn <= lift) continue;
    lift = turn;
    a = x;
    b = y;
    end = at;
  }
  if (lift <= 0) return down;
  down.lift = lift;
  down.base = nowAt(foot, end);
  down.reach = a * std::cos(lift) + b * std::sin(lift);
  return down;
}

/// The most `leg`'s knee folds from straight, radians: from its thigh's line to its calf's as its
/// joint holds them at its cone's middle (its frames, as `withinLimits` reads them), then that
/// cone's half angle on about its plane axis (`aboutPlane`) — its hard limit, as an elbow's fold is
/// read (`ragdollArms.h` mapFold).
float kneeMost(const Rig &rig, const Leg &leg) {
  const RagdollPartState &thigh = rig.parts[leg.thigh], &calf = rig.parts[leg.calf];
  const SwingTwistConstraint &knee = *calf.constraint;
  Quat middle = knee.GetConstraintToBody1() * knee.GetConstraintToBody2().Conjugated();
  Vec3 straight = thigh.tip - thigh.joint, bent = middle * (calf.tip - calf.joint);
  return std::atan2(straight.Cross(bent).Length(), straight.Dot(bent)) + calf.aboutPlane;
}

/// Folds a kneeling body's legs `fold` of the way from standing to on its knees, its thighs swung
/// `shot.kneelAhead` ahead at the fold's middle as its knees go forward, then over its knees,
/// leaned back `shot.kneelSit`. A leg that comes down on the end of its foot (`legDown`: its shin
/// turned on past flat about it), till the body is on its knees (`onKnees`), turns what each of its
/// joints holds up toward its way in the world on what it stands on, where that stands, its target
/// read anew at each step — as a falling body's hips turn its trunk on the legs that bear it
/// (`ragdollBrace.cpp` aimFallingLeg) —: its knee its thigh on its shin, its hip its pelvis by
/// `upright` on its thigh; its trunk so keeps its lean whatever its pelvis leans, and its shin,
/// which nothing turns, goes down about its foot onto its knee as its weight and the ground's push
/// take its hips over it. Any other leg — one with no foot, or whose foot stays clear of the ground
/// under a flat shin, which comes down on its ankle —, and every leg once the body is on its knees,
/// is held as it is wanted: each joint's target set from the turn the part above it is wanted at —
/// a hip's from its parent turned by `upright`, a knee's from its thigh's —, its shin turned back
/// to the ground about its end over the fold, a quarter turn and on past flat as far as its foot,
/// as it stands on its shin, asks (`legDown`), its thighs leaned back no further than such a knee
/// folds (`kneeMost`); so its hips and knees hold its trunk up against its thighs, its shins and
/// the ground under them, and the body above its shins is one piece. A leg told on its knees stands
/// where that asks it: its knee bears with its foot's end down, its shin that far past flat, and a
/// knee folded to its limit holds its thigh as upright as that bound. Its hips and knees at `tone`
/// of the page's muscle. Each foot's motor is turned `fold` of the way from the animation's pose
/// toward its laid pose, its muscle kept; `legDown` reads it as it stands on its shin, so how far
/// past flat its shin goes follows it as it is laid. How each leg comes down, in `downs`; returns
/// how far behind its knees its hips stand once its thighs lean back as asked, whatever its knees
/// fold: the ground's push brings them there (`pushHips`) as its shins come down.
float foldLegs(Rig &rig, float fold, bool onKnees, Quat upright, Vec3 front, Vec3 up, float tone,
               LegDown (&downs)[2]) {
  Reflexes &r = rig.reflexes;
  float ahead = rig.tuned[TUNE_SHOT_KNEEL_AHEAD], sit = rig.tuned[TUNE_SHOT_KNEEL_SIT];
  float asked = std::sin(JPH_PI * fold) * ahead + fold * sit, thigh = asked, shins[2];
  bool pivots[2];
  for (int s = 0; s < 2; ++s) {
    downs[s] = legDown(rig, s);
    pivots[s] = downs[s].lift > 0 && !onKnees;
    shins[s] = fold * (0.5f * JPH_PI + downs[s].lift);
    if (!pivots[s]) thigh = std::min(thigh, kneeMost(rig, r.legs[s]) - shins[s]);
  }
  Vec3 thighWay = -up * std::cos(thigh) + front * std::sin(thigh);
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    RagdollPartState &upper = rig.parts[leg.thigh], &lower = rig.parts[leg.calf];
    const RagdollPartState &parent = rig.parts[upper.parent];
    Quat hip = (upright * parent.nowTurn).Normalized();
    // From the animation's pose of each bone on the one it hangs from as that one is wanted, not
    // from where it stands: a twist a twitch gave it is not kept.
    Quat thighTurn = pointed(upper, (hip * parent.atTurn.Conjugated() * upper.atTurn).Normalized(), thighWay);
    // Coming down on its foot's end, its hip and knee read the part under them where it stands.
    Quat shinTurn = lower.nowTurn;
    if (!pivots[s]) {
      Vec3 shinWay = -up * std::cos(shins[s]) - front * std::sin(shins[s]);
      Quat wanted = (thighTurn * upper.atTurn.Conjugated() * lower.atTurn).Normalized();
      shinTurn = pointed(lower, wanted, shinWay);
    }
    upper.local = (hip.Conjugated() * (pivots[s] ? upper.nowTurn : thighTurn)).Normalized();
    lower.local = (thighTurn.Conjugated() * shinTurn).Normalized();
    upper.driveMuscle = upper.muscle * tone;
    lower.driveMuscle = lower.muscle * tone;
    if (downs[s].foot < 0) continue;
    RagdollPartState &foot = rig.parts[downs[s].foot];
    foot.local = foot.local.SLERP(downs[s].laid, fold).Normalized();
  }
  return r.legs[0].upper * std::sin(asked);
}

/// Whether a kneeling body bears on the ground at height `ground`: a sole, or a knee, within
/// `body.touchGap` of it.
bool bears(const Rig &rig, float ground, Vec3 up) {
  float touch = rig.tuned[TUNE_BODY_TOUCH_GAP];
  if (feetHeight(rig, up) - ground < touch) return true;
  for (const Leg &leg : rig.reflexes.legs) {
    const RagdollPartState &thigh = rig.parts[leg.thigh];
    if (nowAt(thigh, thigh.tip).Dot(up) - rig.parts[leg.calf].radius - ground < touch) return true;
  }
  return false;
}

/// The ground's push on a kneeling body, through its feet then its knees: its hips sped toward
/// where they stand `back` behind its knees along `front` once down — its knees as far ahead of
/// what of each leg stays on the ground as its legs come down (`legDown`, in `downs`): a shin's
/// length ahead of its ankle, or ahead of the end its foot, as it stands on its shin, sets down, a
/// long foot's toes, over which it goes as it drops onto its knees, never held up on them —, by a
/// spring of `shot.kneelPushHz` critically damped on its pelvis's speed, no more than
/// `shot.kneelPush` of its weight — every part above its thighs moved with them, each thigh turned
/// about its knee, its shins and feet given none, nor the parts torn off it. Its thighs and trunk
/// held on their way in the world as it comes down on its feet's ends, and as one piece on its
/// knees (`foldLegs`), its pelvis moves as all above its thighs does, and its knees, once down,
/// hold its thighs over them; on its toes, its knees at their limit, the push draws its hips back
/// toward where its thighs leaned back as asked would hold them, and has them there as its feet
/// are laid and its shins come down. Its weight comes forward as its knees do, from the fold's
/// start — what its feet push with moves it no faster —, and stays there as its knees lift off the
/// ground. Hips on thighs turning about their knees move across the thighs alone: what goes along
/// them would drive the knees over the ground. A force through what it kneels on (`PushOff`), no
/// speed written: that ground — one that gives (`Shot::under`) — pushed back as hard under its
/// knees.
void pushHips(Rig &rig, const LegDown (&downs)[2], float back, Vec3 front, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &left = rig.parts[r.legs[0].thigh], &right = rig.parts[r.legs[1].thigh];
  Vec3 kneeL = nowAt(left, left.tip), kneeR = nowAt(right, right.tip);
  Vec3 hipL = nowAt(left, left.joint), hipR = nowAt(right, right.joint);
  Vec3 footing = (downs[0].base + downs[1].base) * 0.5f, hips = (hipL + hipR) * 0.5f;
  Vec3 down = footing + front * (0.5f * (downs[0].reach + downs[1].reach) - back);
  float omega = 2 * JPH_PI * rig.tuned[TUNE_SHOT_KNEEL_PUSH_HZ], most = rig.tuned[TUNE_SHOT_KNEEL_PUSH] * pullOn(rig);
  Vec3 accel = flat(down - hips, up) * (omega * omega) - flat(rig.parts[r.pelvis].speed, up) * (2 * omega);
  if (float asked = accel.Length(); asked > most) accel *= most / asked;
  Vec3 thighs = ((hipL - kneeL).NormalizedOr(up) + (hipR - kneeR).NormalizedOr(up)).NormalizedOr(up);
  accel -= thighs * accel.Dot(thighs);
  PushOff push(rig);
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    bool thigh = part.leg >= 0 && int(i) == r.legs[part.leg].thigh;
    if (part.leg >= 0 && !thigh) continue;
    if (!thigh) {
      push.give(int(i), accel);
      continue;
    }
    // Its hip end moves with the hips, its knee end not at all.
    Vec3 knee = nowAt(part, part.tip), along = nowAt(part, part.joint) - knee;
    Vec3 turn = along.Cross(accel) / std::max(along.LengthSq(), 1e-6f);
    push.give(int(i), turn.Cross(part.nowCentre - knee), turn);
  }
  Vec3 knees = (kneeL + kneeR) * 0.5f;
  push.back(r.shot.under, knees + up * (r.shot.ground - knees.Dot(up)));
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
  Vec3 eye = centreAs(head, pose);
  Vec3 page = (r.targets.look - eye).NormalizedOr(Vec3::sZero()), own = (point - eye).NormalizedOr(page);
  lookAt(rig, eye + (page + (own - page) * shot.look).NormalizedOr(own), 1.0f, dt, pose);
}

/// The way out of `part`'s surface at `wound`, as `pose` reads the part: from the nearest point of
/// its capsule's axis (`nearestOnAxis`) — a bullet's point on its front, its side, a stump's end
/// past its axis —. A wound on that axis itself — within the rounding of the two points, built from
/// the part's frame within the wound's distance from the world's origin and the part's own reach:
/// its length and radius, which hold its axis's ends from any point of its capsule, and the farther
/// of those ends from the part's own origin, which holds that origin from them — a capsule may
/// stand off its frame's origin (`withinRounding`): a bullet's at a part's centre, a stump's at the
/// joint it was torn at inside a capsule that reaches past that joint —, faces `onAxis` (a unit
/// vector), as its caller reads it (`poseShot`).
Vec3 outwardOf(const RagdollPartState &part, Vec3 wound, Pose pose, Vec3 onAxis) {
  Vec3 out = wound - nearestOnAxis(part, wound, pose);
  float reach = (part.endB - part.endA).Length() + part.radius + std::max(part.endA.Length(), part.endB.Length());
  return withinRounding(out, wound.Length() + reach) ? onAxis : out.Normalized();
}

}  // namespace

void takeShot(Rig &rig, const uint32_t *w) {
  Reflexes &r = rig.reflexes;
  int struck = int(std::min(w[2], uint32_t(rig.parts.size() - 1)));
  Vec3 point = vec3(w + 3), impulse = vec3(w + 6), up = upward();
  // Shot where the animation moves it, or asleep — let go of by the level of detail —, it takes
  // nothing: the page lets go of it first. What its drive asks decides — its parts it lets go of
  // simulated from its command on (`freeParts`).
  bool simulated = rig.mode == RAGDOLL_LIMP || (rig.mode == RAGDOLL_ACTIVE && !rig.parts[struck].kinematic);
  if (impulse.IsNearZero(1e-12f) || !simulated) return;
  // A part torn off is the body's no more (`ragdollTear.cpp`): a bullet in it pushes it alone.
  bool reacts = asksReaction(w) && !rig.parts[struck].torn;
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
  shot.tornWay = Vec3::sZero();
  shot.from = -impulse.Normalized();
  float *strengths[] = {&shot.snap, &shot.spin, &shot.guts, &shot.knees, &shot.look};
  for (uint32_t k = 0; k < 5; ++k) *strengths[k] = Clamp(f32(w + 9 + k), 0.0f, 1.0f);
  if (shot.kneel >= 0) shot.knees = std::max(shot.knees, before.knees);
  shot.arms = std::min(w[14], uint32_t(SHOT_ARMS_AIM));
  float ahead = shot.from.Dot(frontAs(rig, Pose::Loose));
  shot.gut = (part.role == ROLE_PELVIS || part.role == ROLE_SPINE) && ahead > rig.tuned[TUNE_SHOT_FRONT_SHOT];
  shot.hand = woundHand(rig, struck, point);
  shot.handFrom = 0;
  // A bone stops it harder than flesh (`bullet.bone`): its muscles' jerk the more, its wound the
  // less — its push and the turn it gives are the bullet's own, whatever stops it.
  float bone = bony(part.role) ? rig.tuned[TUNE_BULLET_BONE] : 1.0f;
  shot.snap *= bone;
  woundBy(rig, before, struck, bone);
  // Startled (`bullet.flinch`), it flinches from where the bullet came as `act('flinch')` does, that
  // strongly: its guard up toward it, its trunk bent away, its knees dipped, over `flinch.time`.
  if (float startle = rig.tuned[TUNE_BULLET_FLINCH]; startle > 0) {
    Act flinch;
    flinch.flags = ACT_FLAG_ON | ACT_FLAG_POINT;
    flinch.at = point + shot.from * SHOOTER_FAR;
    flinch.weight = startle;
    startAct(rig, ACT_FLINCH, flinch);
  }
  // Standing, the ground lends the body its turn through a foot on it — its stance turns, its holds
  // carry it round (`shotStep`); off its feet — falling, kneeling, lying, in the air —, the bullet's
  // own push alone turns it, and a foot that meets the ground, by its own friction.
  float most = rig.tuned[TUNE_SHOT_SPIN_MOST], lent = rig.tuned[TUNE_SHOT_SPIN_FOOTED] * rig.tuned[TUNE_SHOT_SPIN_GAIN];
  bool stands = shot.spin > 0 && r.phase == Phase::Standing && footDown(rig, up);
  float spin = stands ? lent * shot.spin * spinOf(rig, point, impulse, up) : 0.0f;
  shot.spinLeft = Clamp(spin, -most, most);
  noteRagdollHit(part.slot, impulse);
  wakeRig(rig);
}

float woundLeft(const Rig &rig, const Shot &shot) {
  return shot.woundTime >= 0 && shot.wounded ? woundAt(rig, shot.woundTime) : 0.0f;
}

void woundOnStump(Rig &rig) {
  Shot &shot = rig.reflexes.shot;
  if (shot.time < 0) return;
  if (rig.parts[size_t(shot.part)].torn) {
    // The first part torn off on the way up from the wound — the root is never torn —, and the one
    // it hung from: the joint between them, where the stump holds it — not where the torn part's
    // end stood, which the pull that tore it drew off it —, is the stump's wound; it faces where
    // the torn part's bone went on from that joint as the body is built, in the stump's frame —
    // not as the blow that tore it swung it, which no flesh left on the stump keeps (`outwardOf`).
    int cut = shot.part;
    while (rig.parts[size_t(rig.parts[size_t(cut)].parent)].torn) cut = rig.parts[size_t(cut)].parent;
    const RagdollPartState &off = rig.parts[size_t(cut)], &stump = rig.parts[size_t(off.parent)];
    shot.part = off.parent;
    shot.twitchFrom = stump.parent < 0 ? spineFrom(rig, shot.part) : shot.part;
    shot.wound = off.onParent;
    shot.tornWay = (stump.restTurn.Conjugated() * off.restTurn * (off.tip - off.joint)).NormalizedOr(Vec3::sZero());
  } else if (shot.hand < 0 || rig.reflexes.arms[shot.hand].lower >= 0) return;
  // A wound is held by a hand the body still has: moved to a stump, or its hand's arm the one lost
  // — torn off as it held it —, its hand is chosen anew of the hands left (`woundHand`: a free one,
  // else none), never a lost arm's.
  int was = shot.hand;
  shot.hand = woundHand(rig, shot.part, nowAt(rig.parts[size_t(shot.part)], shot.wound));
  // One not on it till now — another than the hand it had, nor, on a belly's, the one on the back
  // of that hand (`poseShot`) — comes to it from now, from the body's reaction if that is still to
  // come, as the first came (`armsWeight`): thrown onto it at once, at the stiffest its joints
  // resolve (`shot.woundTone`), its arm's pull tears weak flesh. Given it late, it comes in part of
  // the way and goes out with the hold, by that weight's own coming in and going out. One on it
  // already keeps its hold.
  bool on = shot.hand == was || (shot.gut && was >= 0);
  if (shot.arms != SHOT_ARMS_WOUND || on) return;
  shot.handFrom = std::max(0.0f, shot.time - reactionOf(rig));
}

void shotStep(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  Shot &shot = r.shot;
  shot.time += dt;
  float spinTime = rig.tuned[TUNE_SHOT_SPIN_TIME];
  bool standing = r.phase == Phase::Standing;
  // Standing, the spin given, its stance turns back to the animation's heading no faster than a
  // body turns on its feet (`shot.turnBack`); off its feet, no stance is turned and nothing lends it
  // more.
  if (!standing) shot.turned = shot.spinLeft = 0;
  else if (shot.time > SPIN_OVER * spinTime) {
    float back = rig.tuned[TUNE_SHOT_TURN_BACK] * dt;
    shot.spinLeft = 0;
    shot.turned -= Clamp(shot.turned, -back, back);
  }
  // Standing, its holds would take a turn of its bodies back within a twentieth of a second: its
  // stance turns about its pelvis (`aimTrunk`), its balance on or off, as fast as the spin still to
  // give, its head and arms posed within it, its planted feet where they stand, and the holds carry
  // the body round.
  if (shot.spinLeft != 0) {
    float give = shot.spinLeft * stepShare(spinTime, dt);
    shot.turned += shot.spinLeft * dt;
    shot.spinLeft = std::abs(shot.spinLeft - give) < 1e-3f ? 0.0f : shot.spinLeft - give;
  }
  // Doubling over: it comes over `shot.gutsOnset`, fades over the last `shot.gutsFade` of its
  // time, and sinks the pelvis `shot.gutsSink` of a leg at guts 1.
  float span = rig.tuned[TUNE_SHOT_GUTS_TIME];
  if (shot.gut && shot.guts > 0 && shot.time < span) {
    float fading = rig.tuned[TUNE_SHOT_GUTS_FADE];
    float fade = 1 - smooth((shot.time - (1 - fading) * span) / (fading * span));
    float bent = shot.guts * smooth(shot.time / rig.tuned[TUNE_SHOT_GUTS_ONSET]) * fade;
    r.fold = rig.tuned[TUNE_SHOT_GUTS_BEND] * bent;
    r.crouch = rig.tuned[TUNE_SHOT_GUTS_SINK] * (r.legs[0].upper + r.legs[0].lower) * bent;
  }
  // Its knees give once it has stood long enough, if its balance was not lost before.
  if (shot.knees > 0 && shot.kneel < 0 && !shot.knelt && r.phase == Phase::Standing && shot.time >= rig.tuned[TUNE_SHOT_KNEES_AFTER])
    loseBalance(rig);
  // It lasts while a reaction is on, it kneels, or its spin turns it.
  bool spun = shot.spinLeft != 0 || shot.turned != 0;
  if (shot.time > reactionOf(rig) + shotLasts(rig) && shot.kneel < 0 && !spun) shot.time = -1;
}

void poseShot(Rig &rig, float dt, Pose pose) {
  Reflexes &r = rig.reflexes;
  Shot &shot = r.shot;
  // Gone limp on its knees, nothing poses it, tipped over and falling on as well.
  if (shot.time < 0 || shot.limp) return;
  Vec3 up = upward();
  poseSnap(rig, pose);
  float since = shot.time - reactionOf(rig), weight = armsWeight(rig, since, pose);
  // A hand on a forearm's stump: the stump drawn in to it first (`drawStumpIn`), where that hand
  // reads the wound.
  bool clutches = weight > 0 && shot.arms == SHOT_ARMS_WOUND && shot.hand >= 0;
  if (clutches && !shot.tornWay.IsNearZero()) drawStumpIn(rig, shot.part, weight, up, pose);
  // Where the wound is aimed, standing: what the hand reaches for is where the body is going.
  const RagdollPartState &struck = rig.parts[shot.part];
  Vec3 wound = posedAt(struck, shot.wound, pose);
  // From the body's reaction on, the head turns as the shot's look asks; till then it keeps to the
  // page's look (`poseTargets`).
  if (shot.look > 0 && r.head >= 0 && since >= 0) lookShot(rig, wound, since, dt, pose);
  // Falling, the trunk doubles over by its joints; standing, the stance folds (`balance`).
  if (pose == Pose::Loose && r.fold > 0) foldSpine(rig, up);
  if (weight <= 0) return;
  if (shot.arms == SHOT_ARMS_WINDMILL) return windmillArms(rig, weight, dt, pose, up);
  if (shot.arms == SHOT_ARMS_BRACE) return armsOut(rig, weight, up, pose);
  if (!clutches) return;
  // A hand on the wound, laid on it from out of the part struck — on its axis, a stump's toward
  // where its torn limb went on, turned with the stump, a bullet's toward where it came from —;
  // both on a belly's, the other on the back of the wound's hand (`reachWound`).
  int other = 1 - shot.hand;
  int over = shot.gut && handFree(rig, other) ? other : -1;
  Vec3 onAxis = shot.tornWay.IsNearZero() ? shot.from : turnAs(struck, pose) * shot.tornWay;
  reachWound(rig, shot.hand, over, wound, outwardOf(struck, wound, pose, onAxis), weight, up, pose);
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
  shot.ground = groundUnder(rig, up, shot.under);
  shot.kneel = 0;
  shot.held = -1;
  return true;
}

bool kneel(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  Shot &shot = r.shot;
  if (shot.kneel < 0) return false;
  // Let go of — limp, or taken back by the animation —, or a leg torn off under it
  // (`ragdollTear.cpp`), it kneels no more: on one leg it falls on.
  if (rig.mode != RAGDOLL_ACTIVE || !twoLegs(rig)) return (endKneel(r), false);
  shot.kneel += dt;
  if (shot.held >= 0) shot.held += dt;
  Vec3 up = upward(), front = shot.kneelFront, trunk = trunkWay(rig);
  float folding = rig.tuned[TUNE_SHOT_KNEEL_FOLD], stay = rig.tuned[TUNE_SHOT_KNEEL_TIME] * shot.knees;
  // It falls on once its trunk has tipped past `shot.kneelTilt` (a cosine) to hold, or its knees
  // never came down, or it has lain limp on them long enough: `shot.kneelLate` past each.
  float late = rig.tuned[TUNE_SHOT_KNEEL_LATE];
  bool over = shot.held < 0 ? shot.kneel > folding + late : shot.held > stay + late;
  if (over || trunk.Dot(up) < rig.tuned[TUNE_SHOT_KNEEL_TILT]) return (endKneel(r), false);
  // Its time on its knees up, it goes limp there and tips over — till an act of its own muscles
  // asked of it ends its kneel (`endLimp`).
  if (shot.held > stay) {
    for (RagdollPartState &part : rig.parts) part.driveMuscle = 0;
    shot.limp = true;
    return true;
  }
  // Its hips hold its trunk up, stooped — the more as a gut shot folds it, its trunk's line from
  // pelvis to chest turned by `shot.foldSeen` of the fold, the spine bending along its length —;
  // through its time there it sags forward, `shot.kneelSag` at least as it ends. Its muscles hold
  // it firm till they let go, as stiff as the world's step resolves a joint's spring
  // (`shot.kneelTone`): a spring's rate is over the two parts it joins alone, and on its knees a
  // knee, a hip and the spine carry the whole body above them — weaker, they would buckle.
  float spent = shot.held > 0 && stay > 0 ? shot.held / stay : 0.0f, stoop = rig.tuned[TUNE_SHOT_KNEEL_STOOP];
  stoop += (std::max(2 * stoop, rig.tuned[TUNE_SHOT_KNEEL_SAG]) - stoop) * spent + rig.tuned[TUNE_SHOT_FOLD_SEEN] * r.fold;
  Vec3 lean = up * std::cos(stoop) + front * std::sin(stoop);
  float firm = rig.tuned[TUNE_SHOT_KNEEL_TONE] / world().fixedStep;
  LegDown downs[2];
  Quat upright = Quat::sFromTo(trunk, lean);
  float back = foldLegs(rig, smooth(shot.kneel / folding), shot.held >= 0, upright, front, up,
                        firm, downs);
  for (RagdollPartState &part : rig.parts)
    if (part.role <= ROLE_HEAD) tone(part, firm);
  // The ground pushes through what bears on it.
  if (bears(rig, shot.ground, up)) pushHips(rig, downs, back, front, up);
  // Landed: both knees down — within `shot.kneelKnee` shin radii of the ground —, its pelvis
  // slower than `shot.kneelLanded` along up: its drop over.
  const RagdollPartState &left = rig.parts[r.legs[0].thigh], &right = rig.parts[r.legs[1].thigh];
  float knee = std::max(nowAt(left, left.tip).Dot(up), nowAt(right, right.tip).Dot(up)) - shot.ground;
  float near = rig.tuned[TUNE_SHOT_KNEEL_KNEE] * rig.parts[r.legs[0].calf].radius;
  if (shot.held < 0 && knee < near && std::abs(rig.parts[r.pelvis].speed.Dot(up)) < rig.tuned[TUNE_SHOT_KNEEL_LANDED]) {
    shot.held = 0;
    r.bits |= RAGDOLL_STATUS_KNEELING;
  }
  return true;
}

void endLimp(Reflexes &r) {
  if (!r.shot.limp) return;
  r.shot.limp = false;
  // Tipping over limp on its knees, nothing held it there: its kneel ends — which would make it
  // limp anew (`kneel`) — and it falls on from where it is.
  endKneel(r);
}

}  // namespace trillion
