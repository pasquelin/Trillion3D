// Up from lying by its own muscles (`ragdollActs.h`, law 14): `act('rise')` — what the get-up does
// with no clip for the side it lies on (`ragdollGetUp.ts`) —, stage by stage: over onto its front,
// up on its arms, its knees under it, its trunk up on them, its leading foot forward; then its
// balance takes it the rest of the way up, as out of a roll (`standUp`, `ragdollRoll.cpp`). Its
// trunk comes up before its foot comes forward: on its hands, its trunk some 20° up at most, a hip
// that folds 115° at most cannot bring that foot down ahead of it — a person's neither: from all
// fours they kneel up, then step a foot forward. Each stage is its
// joints' motors turned toward the stage's pose, eased there over `rise.pace` from where they
// stand, each no stronger than its share of the body's weight on its bone's own length
// (`rise.strength`): what lifts it is what its hands, knees and feet press on the ground — no hold,
// no push of its own. A body too weak for a stage, not through it within `rise.give`, lies back.
// Shared with the crawl (`ragdollCrawl.cpp`): when a body moves lying, kept from rest as it does,
// the turn onto its front and the side it lies lower on, the ground under it. Word layouts:
// `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "ragdollArms.h"
#include "ragdollStep.h"

#include <cfloat>

using namespace JPH;

namespace trillion {

namespace {

/// A rise's stages (`stageOf`): over onto its front, up on its arms, its knees under it, its trunk
/// up on them, its leading foot forward; lain back, too weak for it.
enum Stage : int { TURN, PUSH, KNEES, UP, FOOT, LAIN };

/// How far `leg`'s ankle stands ahead of its hip along the way it rises (`headWay`), across `up`.
float footAhead(const Rig &rig, const Leg &leg, Vec3 up) {
  const RagdollPartState &thigh = rig.parts[leg.thigh];
  return flat(ankleNow(rig, leg) - nowAt(thigh, thigh.joint), up).Dot(headWay(rig, up));
}

/// Whether `leg`'s sole stands on the ground at `ground`, `rise.foot` ahead of its hip.
bool footDown(const Rig &rig, const Leg &leg, float ground, Vec3 up) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  return lowestNow(sole, up) - ground < rig.tuned[TUNE_BODY_TOUCH_GAP] && footAhead(rig, leg, up) > rig.tuned[TUNE_RISE_FOOT];
}

/// Whether `rig`'s knees stand under its hips along the way it rises (`headWay`): neither hip ahead
/// of its knee by more than the knee's own round (its shin's radius), where the weight its thigh
/// brings down passes through what the knee rests on. A knee on the ground holds up no weight ahead
/// of it: the turn of the knee that would hold it lifts its shin off the ground, which bears its
/// own weight alone. Its pelvis `rise.hips` up read alone, the test humanoid knocked down onto its
/// face was on its knees in 0.22 s, its hips still 0.40 and 0.33 m ahead of them on its arms' push,
/// its knees folded 0.7 and 0.6 rad of `rise.kneel`'s 1.6; its hips straightened from there laid
/// its thighs flat, its pelvis down from 0.32 to 0.17 m.
bool kneesUnder(const Rig &rig, Vec3 up) {
  Vec3 ahead = headWay(rig, up);
  for (const Leg &leg : rig.reflexes.legs) {
    const RagdollPartState &thigh = rig.parts[leg.thigh], &calf = rig.parts[leg.calf];
    Vec3 hip = nowAt(thigh, thigh.joint), knee = nowAt(calf, calf.joint);
    if (flat(hip - knee, up).Dot(ahead) > calf.radius) return false;
  }
  return true;
}

/// Whether `rig` is through `stage`, its leading leg `lead`: on its front; its shoulders `rise.arms`
/// over the ground it lies on (`groundLain`, read past the turn alone); its pelvis `rise.hips` over
/// it, its hips over its knees (`kneesUnder`); its trunk within `rise.upright` of upright; that,
/// its leading foot down ahead of its hip.
bool through(const Rig &rig, int stage, const Leg &lead, Vec3 up) {
  if (stage == TURN) return prone(rig, up);
  const Reflexes &r = rig.reflexes;
  float ground = groundLain(rig, up), upright = std::cos(rig.tuned[TUNE_RISE_UPRIGHT]);
  switch (stage) {
    case PUSH: return shouldersOf(rig, Pose::Loose).Dot(up) >= ground + rig.tuned[TUNE_RISE_ARMS];
    case KNEES: return rig.parts[r.pelvis].nowCentre.Dot(up) - ground >= rig.tuned[TUNE_RISE_HIPS] && kneesUnder(rig, up);
    case UP: return uprightOf(rig, up) >= upright;
    default: return uprightOf(rig, up) >= upright && footDown(rig, lead, ground, up);
  }
}

/// Whether `rig` rises at this step for `act`: it moves on the ground (`movesLying`), not lain back.
bool rises(const Rig &rig, const Act &act) { return movesLying(rig, act) && stageOf(act) != LAIN; }

/// How high along `up` the middle of `rig`'s free arms' shoulders (`armFree`) stands now: the one
/// height a rise's arms press both its shoulders to (`armsDown`).
float shouldersLevel(const Rig &rig, Vec3 up) {
  float sum = 0, arms = 0;
  for (int s = 0; s < 2; ++s) {
    if (!armFree(rig, s)) continue;
    sum += shoulderOf(rig, rig.reflexes.arms[s], Pose::Loose).Dot(up);
    arms += 1;
  }
  return arms > 0 ? sum / arms : 0.0f;
}

/// Where a rise's hand is brought at this step (`armsDown`): `share` of the way from its tip `tip`
/// to its goal `goal`; a hand that lies behind its shoulder at `shoulder` along the way it rises,
/// `ahead` — beside its hip, under its chest —, no lower than its goal stands. The arm of its
/// higher shoulder, whose goal stands over the ground, so carries it forward over the ground, never
/// along it: an arm stretched back along its side, swung forward with its hand on the ground,
/// levers its shoulder up, and the higher one's rolls its trunk on onto its lower side. The lower
/// shoulder's, whose goal is under the ground, is brought along it as before: what it presses lifts
/// the shoulder its push is to lift. Brought along the ground, the test humanoid knocked down onto
/// its face at 2.9 m/s, come to lie rolled onto its left forearm — its shoulders 0.08 and 0.26 m up,
/// its right hand 0.61 m behind its shoulder, its left forearm under its chest —, came up 0.17 m
/// on its right shoulder in 0.2 s, that hand its part pressed deepest into the ground, its trunk
/// rolled 0.3 rad on onto its left side and its body sent up at 0.5 m/s — lying square, at 0.3 m/s
/// slowed within 0.2 s —; its pelvis, off the ground from 0.3 s, rolled on over its left side, its
/// front level at 0.55 s and facing up at 0.95 s.
Vec3 broughtOver(Vec3 tip, Vec3 goal, float share, Vec3 shoulder, Vec3 ahead, Vec3 up) {
  Vec3 way = tip + (goal - tip) * share;
  if (flat(tip - shoulder, up).Dot(ahead) >= 0) return way;
  return way + up * std::max(0.0f, (goal - way).Dot(up));
}

/// Each free arm of `rig` brought onto the ground `rise.hand` ahead of its shoulder, then pressed
/// straight down from its shoulder there, its elbow back and out — what pushes its trunk up off the
/// ground —: its goal its hand as far under its shoulder as its shoulders' middle stands over the
/// ground (`shouldersLevel`) — just over the ground there, as a crawl's reaching hand's, with its
/// shoulders level —, `press` of the way from there to a whole arm under its shoulder — an arm left
/// stretched out ahead along the ground would press at its whole length's lever, past what lifts
/// the trunk —; `share` of the way there from where its hand stands — from behind its shoulder,
/// no lower than its goal (`broughtOver`) —, its joints at `w` of what lifts `lift` of its weight
/// on their bones. Lying rolled toward a side, the arm under its lower shoulder presses it up to
/// that height and the other's folds, its shoulder let down to it: its
/// trunk comes up square across the ground. Each pressed from its own shoulder's height, the test
/// humanoid knocked down onto its face at 2.9 m/s, come to lie rolled onto its left side — its
/// shoulders 0.08 and 0.26 m up —, was pushed up on its right arm, its hand swept forward along
/// the ground from beside its hip: its shoulders 0.29 and 0.59 m up as its knees came under it, its
/// right hand 0.24 m off the ground; folded about its tilted right, its thighs swept ahead of its
/// hips along the ground, and it sat on its hip, its pelvis 0.18 to 0.20 m up for a second —
/// `rise.hips` 0.315 m —, then lay back.
void armsDown(Rig &rig, float lift, float share, float press, float w, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  Vec3 ahead = headWay(rig, up), right = rightNow(rig);
  float farthest = rig.tuned[TUNE_AIM_FARTHEST], ground = groundLain(rig, up), level = shouldersLevel(rig, up);
  for (int s = 0; s < 2; ++s) {
    if (!armFree(rig, s)) continue;
    const Arm &arm = r.arms[s];
    Vec3 plant = shoulderOf(rig, arm, Pose::Loose) + ahead * rig.tuned[TUNE_RISE_HAND];
    float hand = ground + rig.parts[endOf(arm)].radius;
    float under = (level - hand) * (1 - press) + armReach(arm) * press;
    Vec3 tip = handTip(rig, arm), goal = plant - up * under;
    // Its hand's tip brought there, the wrist short of it by the hand (`wristFor`): the wrist put
    // on the hand's goal reached the hand its length past it, into the ground ahead. Nearer its
    // shoulder than its elbow folds, along the ground out to the fold, never pushed deeper.
    Vec3 shoulder = shoulderOf(rig, arm, Pose::Loose), pole = right * signOf(s) - ahead;
    Vec3 point = broughtOver(tip, goal, share, shoulder, ahead, up);
    armTo(rig, arm, wristFor(arm, shoulder, point, pole, 0, up), pole, Pose::Loose, farthest);
    bearArm(rig, arm, lift, w);
  }
}

/// Leg `s`'s pose in `stage` — the leading one's, or the other's —, folded about the body's right
/// from the animation's standing pose of it (`fold`), eased in by `w` from where it stands over the
/// stage's `paces`, its joints at `w` of what carries `lift` of its weight on their bones
/// (`bearOn`): straight, up on its arms; on its knees, hip and knee folded `rise.kneel`; its trunk up
/// on them, its hips straight, its knees `rise.kneel` — its shins along the ground behind —; its
/// leading foot forward, that hip and knee drawn up `rise.lunge` over a pace — its foot up off the
/// ground ahead of its knee —, then set down at `rise.kneel` over the next — its shin upright under
/// its knee, its foot ahead of its hip —, the other leg kneeling on.
void legAt(Rig &rig, int s, int stage, bool leading, float lift, float paces, float w) {
  const Leg &leg = rig.reflexes.legs[s];
  RagdollPartState &thigh = rig.parts[leg.thigh], &calf = rig.parts[leg.calf];
  float kneel = rig.tuned[TUNE_RISE_KNEEL], hip = 0, knee = 0;
  if (stage == KNEES) hip = knee = kneel;
  else if (stage == UP || (stage == FOOT && !leading)) knee = kneel;
  else if (stage == FOOT && paces < 1) hip = knee = rig.tuned[TUNE_RISE_LUNGE];
  // Drawn up, it is set down from there over the next pace.
  else if (stage == FOOT) hip = knee = kneel, paces -= 1;
  float share = w * smooth(paces);
  Quat thighWas = thigh.local, calfWas = calf.local;
  foldLeg(rig, leg, hip, knee);
  thigh.local = thighWas.SLERP(thigh.local, share).Normalized();
  calf.local = calfWas.SLERP(calf.local, share).Normalized();
  bearOn(rig, leg, lift, w);
}

/// `point` brought down across `up` onto the ground `rig` lies on (`groundLain`), as far over it
/// as the end of its arm `s` is thick: where that hand lies on the ground there.
Vec3 handOnGround(const Rig &rig, int s, Vec3 point, Vec3 up) {
  float hand = rig.parts[endOf(rig.reflexes.arms[s])].radius;
  return flat(point, up) + up * (groundLain(rig, up) + hand);
}

}  // namespace

bool movesLying(const Rig &rig, const Act &act) {
  const Reflexes &r = rig.reflexes;
  bool down = (r.phase == Phase::Lying || r.phase == Phase::Rested) && r.time > reactionOf(rig);
  // Nothing posing it (`unposed`), its muscles move it not: it neither stirs nor keeps awake.
  return down && (act.flags & ACT_FLAG_ON) && rig.mode == RAGDOLL_ACTIVE && !unposed(r) &&
         twoLegs(rig) && twoArms(rig);
}

void stirLying(Rig &rig) {
  rig.reflexes.acts.stirs = rig.reflexes.acts.easing = true;
  stayAwake(rig);
}

bool prone(const Rig &rig, Vec3 up) { return -frontAs(rig, Pose::Loose).Dot(up) > std::cos(rig.tuned[TUNE_RISE_PRONE]); }

Vec3 headWay(const Rig &rig, Vec3 up) {
  Vec3 front = frontAs(rig, Pose::Loose), trunk = trunkLine(rig, Pose::Loose).NormalizedOr(front);
  return flat(trunk + front, up).NormalizedOr(up.GetNormalizedPerpendicular());
}

float groundLain(const Rig &rig, Vec3 up) {
  float low = FLT_MAX;
  for (const RagdollPartState &part : rig.parts) low = std::min(low, lowestNow(part, up));
  return low;
}

int lowerSide(const Rig &rig, Vec3 up) { return rightNow(rig).Dot(up) > 0 ? 0 : 1; }

void turnOver(Rig &rig, int s, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Vec3 along = trunkLine(rig, Pose::Loose).NormalizedOr(up), front = frontAs(rig, Pose::Loose);
  // About its length toward its head, a turn of −θ brings its front toward its right.
  float side = signOf(s), twist = -side * rig.tuned[TUNE_RISE_TWIST] * w;
  Vec3 toward = rightNow(rig) * side;
  // Its trunk turned about its length toward `toward` from the animation's pose, its neck and head
  // held with it.
  holdTrunk(rig, w);
  bendTrunk(rig, along, twist, w);
  // The other side's knee drawn up and across toward it, its hip held straight: its heel pressed
  // into the ground lifts that side of its pelvis, which rolls over onto the side it turns to, its
  // joints bearing what they lift (`rise.strength` of its weight, as the rise's limbs bear theirs).
  // What a body lying on its back is turned over by is what its limbs press on the ground: its
  // knee drawn up into the air and across turns the leg about the body as much as the body about
  // the leg. So drawn, its hip folded as far as its knee, its muscle the page's, the test humanoid
  // shoved onto its back never came within `rise.prone` of its front in 1.5 s, and one lying at
  // rest moved its chest 0.08 m.
  const Leg &leg = r.legs[1 - s];
  float kneel = rig.tuned[TUNE_RISE_KNEEL] * w;
  foldLeg(rig, leg, 0, kneel);
  bendLoose(rig, rig.parts[leg.thigh], along, twist);
  bearOn(rig, leg, rig.tuned[TUNE_RISE_STRENGTH], w);
  // Its arm on that side reached over its chest, onto the ground its upper arm's length past its
  // other shoulder: its hand held there by what it presses draws that shoulder over.
  if (!armFree(rig, 1 - s)) return;
  Vec3 past = shoulderOf(rig, r.arms[s], Pose::Loose) + toward * r.arms[1 - s].upperLength;
  Vec3 goal = handOnGround(rig, 1 - s, past, up);
  handTo(rig, 1 - s, goal, front - toward, 1, Pose::Loose, w, w, rig.tuned[TUNE_AIM_FARTHEST]);
}

namespace {

/// What a rise (`act('rise')`) asks of this step, at `w`: its stage moved on as its body comes up,
/// standing at last, or lying back.
void askRise(Rig &rig, Act &act, float w, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  // On its feet — never down, or risen —, or falling still, it begins anew once it lies.
  if (act.time == 0 || r.phase == Phase::Standing || r.phase == Phase::Falling) {
    toStage(act, TURN);
    return;
  }
  if (w <= 0 || !rises(rig, act)) {
    // Kept from moving — at no weight, limp or nothing posing it (`unposed`), or just landed —, its
    // stage's clock waits: `rise.give` counts as it rises.
    if (stageOf(act) != LAIN) toStage(act, stageOf(act));
    return;
  }
  // A stage not through in time: too weak for it, it lies back.
  if (sinceStage(act) > rig.tuned[TUNE_RISE_GIVE]) {
    toStage(act, LAIN);
    return;
  }
  stirLying(rig);
  int stage = stageOf(act);
  if (!through(rig, stage, r.legs[namedSide(act, 1)], up)) return;
  if (stage == FOOT) {
    standUp(rig, dt, up);
    // On its feet, it has fallen no more: its balance holds it from this very step (`reflexControl`).
    rig.status &= ~uint32_t(RAGDOLL_STATUS_FALLEN);
    return;
  }
  toStage(act, stage + 1);
}

/// Poses a rise's stage, off its feet, by `w`: its turn toward the side named, else toward the side
/// it lies lower on (`lowerSide`); its leading leg the side named, else its right.
void poseRise(Rig &rig, const Act &act, float w, Vec3 up) {
  if (!rises(rig, act)) return;
  float paces = sinceStage(act) / rig.tuned[TUNE_RISE_PACE], share = w * smooth(paces);
  int lead = namedSide(act, 1), stage = stageOf(act);
  if (stage == TURN) return turnOver(rig, namedSide(act, lowerSide(rig, up)), share, up);
  // Each limb's share of its weight — each joint's motor no stronger.
  float lift = rig.tuned[TUNE_RISE_STRENGTH];
  holdTrunk(rig, w);
  // Up on its arms, its hands come onto the ground over a pace, then press over another; on its
  // hands already, they press — its trunk coming up on its knees, till they hang off the ground
  // under its shoulders. Its foot coming forward, they are off the ground.
  if (stage != FOOT) armsDown(rig, lift, share, stage == PUSH ? smooth(paces - 1) : 1.0f, w, up);
  for (int s = 0; s < 2; ++s) legAt(rig, s, stage, s == lead, lift, paces, w);
}

}  // namespace

void askGround(Rig &rig, uint32_t kind, Act &act, float w, float dt, Vec3 up) {
  if (kind == ACT_RISE) askRise(rig, act, w, dt, up);
  else askCrawl(rig, act, w, up);
}

void poseGround(Rig &rig, Pose pose, Vec3 up) {
  // On the ground, off its feet: its limbs loose.
  if (pose != Pose::Loose) return;
  const Acts &a = rig.reflexes.acts;
  if (float w = shareOf(a, ACT_RISE); w > 0) poseRise(rig, a.all[ACT_RISE], w, up);
  if (float w = shareOf(a, ACT_CRAWL); w > 0) poseCrawl(rig, a.all[ACT_CRAWL], w, up);
}

}  // namespace trillion
