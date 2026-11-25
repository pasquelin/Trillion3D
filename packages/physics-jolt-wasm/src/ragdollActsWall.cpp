// The acts of a ragdoll by a wall (`ragdollActs.h`, law 13): driven back against one, it takes it
// with its back and slides down it to sit; staggering toward one, it puts its hands on it, its
// elbows giving, stops itself on them and pushes itself back onto its feet with its arms. Each
// finds its wall by the over-wall reflex's own cast (`wallAlong`, `ragdollWall.cpp`), made only while
// it is asked and its body is driven across the ground, once as it is driven and again only once it
// has gone its reach on (`findWall`) — none for a body standing still, whatever stands near. Its
// muscles alone move it, against the wall and the ground: no push of its own.
// Word layouts: `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "ragdollArms.h"
#include "ragdollStep.h"

using namespace JPH;

namespace trillion {

namespace {

/// The wall each act by a wall keeps (`Acts::walls`): a slide's, behind it; a push's, ahead.
enum Which : int { SLIDE, PUSH };
/// The stages of an act by a wall (`stageOf`): looking for its wall; met — a slide leaning on it off
/// its feet (`Act::kept`'s z how high its seat's lowest point, `seatLowest`, stood over its soles'
/// ground as its back met the wall, m), a push's wall found (`Act::kept`'s z the speed it came at
/// it, m/s), its hands bearing on it once one touches it (`Faced::bearing`).
enum Stage : int { LOOKING, MET };

/// How far `part` stands off `faced`'s wall: from its face to its capsule's nearest point, metres.
float gapOf(const RagdollPartState &part, const Faced &faced) {
  return lowestNow(part, faced.normal) - faced.point.Dot(faced.normal);
}

/// How fast `rig` is driven across `up`, m/s: its centre's velocity over the floor it stands on.
Vec3 drivenOf(const Rig &rig, Vec3 up) { return flat(rig.reflexes.velocity - rig.reflexes.floorVelocity, up); }

/// Looks for the wall `rig` is driven toward — faster than `slowest` across `up`, its back to it
/// when `behind`, else its front —: a cast from its chest along its way, `reach` metres and as far
/// again as its speed carries it over a reaction (`body.reaction`), made as it is first driven so,
/// then again only once it has gone `reach` on from where it looked: a stagger looks once or twice,
/// whatever it meets. Found, it is kept in `faced`, its normal level; whether it was.
bool findWall(const Rig &rig, Faced &faced, float reach, float slowest, bool behind, Vec3 up) {
  Vec3 driven = drivenOf(rig, up), from = rig.parts[rig.reflexes.chest].nowCentre;
  float fast = driven.LengthSq();
  if (fast < Square(slowest)) {
    faced.looked = false;
    return false;
  }
  float speed = std::sqrt(fast);
  Vec3 way = driven / speed, normal;
  if ((way.Dot(frontOf(rig, up)) < 0) != behind) return false;
  if (faced.looked && flat(from - faced.from, up).Length() < reach) return false;
  faced.looked = true;
  faced.from = from;
  float far = reach + speed * reactionOf(rig), met = wallAlong(rig, from, way * far, normal);
  if (met < 0) return false;
  faced.point = from + way * (far * met);
  faced.normal = flat(normal, up).NormalizedOr(-way);
  faced.found = true;
  return true;
}

/// The lowest point of `rig`'s seat across `up`: its pelvis's lowest point, or its thighs' under
/// its hips where they reach lower — what comes to sit on the ground, a leg torn off left out.
float seatLowest(const Rig &rig, Vec3 up) {
  float seat = lowestNow(rig.parts[rig.reflexes.pelvis], up);
  for (const Leg &leg : rig.reflexes.legs) {
    if (leg.calf < 0) continue;
    const RagdollPartState &thigh = rig.parts[leg.thigh];
    seat = std::min(seat, nowAt(thigh, thigh.joint).Dot(up) - thigh.radius);
  }
  return seat;
}

/// SLIDE's ask: on its feet, its wall behind it found as it is driven back (`findWall`), and once its
/// back — its chest or its pelvis — touches it, it gives its balance up to it (`loseBalance`): what
/// holds it up then is the wall, its feet on the ground and its legs giving, its seat brought
/// down from where it met the wall (`Act::kept`'s z). Stopped short of the wall, it forgets it.
/// Leaning on it, it slides: not at rest while it falls.
void askSlide(Rig &rig, Act &act, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Faced &faced = r.acts.walls[SLIDE];
  if (act.time == 0) {
    act.kept = Vec3::sZero();
    faced = Faced{};
  }
  if (r.phase != Phase::Standing) {
    if (stageOf(act) == MET && r.phase == Phase::Falling) r.acts.easing = true;
    return;
  }
  // On its feet again — got up, put back —, it leans on no wall: the one it slid down is forgotten,
  // and looked for anew only as it is driven back.
  if (stageOf(act) != LOOKING) {
    toStage(act, LOOKING);
    faced = Faced{};
  }
  const RagdollPartState &chest = rig.parts[r.chest], &pelvis = rig.parts[r.pelvis];
  if (!(act.flags & ACT_FLAG_ON) || w <= 0 || !twoLegs(rig)) return;
  float slowest = rig.tuned[TUNE_WALL_SLIDE_DRIVEN];
  if (!faced.found && !findWall(rig, faced, rig.tuned[TUNE_WALL_SLIDE_REACH], slowest, true, up)) return;
  if (std::min(gapOf(chest, faced), gapOf(pelvis, faced)) > rig.tuned[TUNE_BODY_TOUCH_GAP]) {
    if (drivenOf(rig, up).LengthSq() < Square(slowest)) faced.found = false;
    else r.acts.easing = true;
    return;
  }
  toStage(act, MET);
  act.kept.SetZ(seatLowest(rig, up) - feetHeight(rig, up));
  loseBalance(rig);
}

/// How far `way` is pitched from straight down toward `front` across `up`, radians: the fold of a
/// thigh pointing so off a pelvis held upright.
float pitchOf(Vec3 way, Vec3 front, Vec3 up) { return std::atan2(way.Dot(front), -way.Dot(up)); }

/// The most `leg`'s knee bends from straight, radians, its calf found — read as `mapFold` reads an
/// elbow's, from its joint as it now stands: the turn from its thigh's line to its cone's middle
/// (its twist axis on the thigh), then as far on as that cone lets its shin swing about the same
/// hinge (`swingMost`) — that turn's own hinge, else its joint's plane axis where its middle is
/// straight (`HINGE_SET`, the tolerance an elbow's cone is read within) —; a half turn at most.
/// Its joint's hard limit: no knee folds past it.
float kneeStop(const Rig &rig, const Leg &leg) {
  const auto &knee =
      static_cast<const SwingTwistConstraintSettings &>(*rig.settings->mParts[leg.calf].mToParent);
  const RagdollPartState &thigh = rig.parts[leg.thigh];
  Vec3 straight = (thigh.tip - thigh.joint).NormalizedOr(Vec3::sAxisY()), middle = knee.mTwistAxis1;
  Vec3 bent = straight.Cross(middle), normal = knee.mPlaneAxis1.Cross(middle);
  Vec3 hinge = bent.Length() > HINGE_SET ? bent.Normalized() : knee.mPlaneAxis1;
  float half = swingMost(rig.parts[leg.calf], hinge.Dot(normal), hinge.Dot(knee.mPlaneAxis1));
  return std::min(std::atan2(bent.Length(), straight.Dot(middle)) + half, JPH_PI);
}

/// Where a slide down its wall stands at a step (`poseSlide`): how much lower its seat's lowest
/// point (`seatLowest`) is asked to be than it stands, metres — where it met the wall
/// (`Act::kept`'s z) brought down to its soles' ground over `wallSlide.time`, that point's height
/// on the way less its height now —; how far it is sat, 0 to 1 — that point within
/// `body.touchGap` of its soles' ground (`feetHeight`), sat whole.
struct Lowering {
  float drop = 0, sat = 0;
};

/// Folds `leg` as its pelvis comes down its wall as `at` says, by `w` of its way, its back upright
/// on it and its ankle where it stands, `front` its wall's way out: its hip asked down by `w` of
/// what its seat is (`Lowering::drop`) from where it stands, no lower than its leg reaches folded
/// to its knee's stop (`kneeStop`) with its ankle where it stands, and never higher than it stands
/// — met, its legs give from where they are, and gone down faster than asked, they hold it there:
/// they never straighten under it, which pushes it up the wall, swings its soles back toward it
/// and, its centre ahead of them, tips it forward off it —; its knee bent toward `front` and its
/// hip folded as that chain, closed by the wall and the ground, asks (`middleJoint`) — its pelvis
/// upright over its thigh where the chain puts it, so that its hip comes down with its knee, never
/// held back while its knee folds its shin back under it —, whole, whatever share the slide has
/// come to: blended with the animation's standing legs, a slide met before it had come on whole
/// asked them straighter than they stood. Its soles too near the wall for its seat, it stays as
/// low as its knee's stop lets it, its leg a strut on its sole: past its friction its sole slides
/// out under it, and it comes on down. Sat (`Lowering::sat`), its hip folds no further than
/// `wallSlide.hips` and its knee than `wallSlide.knees`: bearing nothing, its legs stretch out.
void slideLeg(Rig &rig, const Leg &leg, const Lowering &at, float w, Vec3 front, Vec3 up) {
  const RagdollPartState &thigh = rig.parts[leg.thigh];
  Vec3 hip = nowAt(thigh, thigh.joint), ankle = ankleNow(rig, leg);
  float a = leg.upper, b = leg.lower, out = (ankle - hip).Dot(front), now = (hip - ankle).Dot(up);
  float folded = a * a + b * b + 2 * a * b * std::cos(kneeStop(rig, leg));
  float least = std::sqrt(std::max(folded - Square(out), 0.0f));
  float high = std::min(std::max(now - at.drop * w, least), now);
  Vec3 to = hip + up * (high - now);
  float span = (ankle - to).Length();
  float kneeFold = std::acos(std::clamp((span * span - a * a - b * b) / (2 * a * b), -1.0f, 1.0f));
  Vec3 knee = middleJoint(to, ankle, a, b, front);
  float hipFold = pitchOf(knee - to, front, up);
  hipFold -= at.sat * std::max(hipFold - rig.tuned[TUNE_WALL_SLIDE_HIPS], 0.0f);
  kneeFold -= at.sat * std::max(kneeFold - rig.tuned[TUNE_WALL_SLIDE_KNEES], 0.0f);
  foldLeg(rig, leg, hipFold, kneeFold);
}

/// Has `rig`'s neck and head bear what hangs from them by `w` (`RagdollPartState::bearing`).
void bearNeck(Rig &rig, float w) {
  for (RagdollPartState &part : rig.parts) {
    bool head = part.parent >= 0 && (part.role == ROLE_NECK || part.role == ROLE_HEAD);
    if (head) part.bearing = std::max(part.bearing, w);
  }
}

/// SLIDE's guard by `w`, on its feet and driven back toward the wall it found behind it: its chin
/// tucked `wallSlide.chin` and its neck bearing its head at `wallSlide.tone` before its back meets
/// the wall — as its trunk stops on it its head stops with it, never thrown back against it.
void tuckChin(Rig &rig, float w) {
  bearNeck(rig, w);
  bowHead(rig, rig.tuned[TUNE_WALL_SLIDE_CHIN] * w, rig.tuned[TUNE_WALL_SLIDE_TONE] * w);
}

/// SLIDE's pose, leaning on its wall off its feet, by `w`: its trunk kept along the wall as the
/// animation holds it on its pelvis, each of its joints bearing what hangs from it (`bearTrunk`),
/// and its head bowed `wallSlide.chin` off it, at `wallSlide.tone`; its trunk within
/// `balance.upright` of up (`uprightOf`), its seat's lowest point (`seatLowest`) brought down from
/// where it met the wall (`Act::kept`'s z) to its soles' ground over `wallSlide.time`, by `w` of
/// that way, by its legs' folds that keep its back upright on it (`slideLeg`) — its front its
/// wall's way out, level —; tilted further — lying, the slide still asked —, no chain closes on
/// the wall and its legs fold toward its seat's, `wallSlide.hips` and `wallSlide.knees`, over that
/// time. At the muscle that carries `wallSlide.give` of its weight on each leg: they give under it,
/// and its back on the wall and its feet on the ground hold what they bear as far as their friction
/// does — where its feet slip, its legs go out. A leg torn off, the one left keeps its seat.
void poseSlide(Rig &rig, const Act &act, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  float seat = smooth(sinceStage(act) / rig.tuned[TUNE_WALL_SLIDE_TIME]);
  float tone = rig.tuned[TUNE_WALL_SLIDE_TONE] * w;
  holdTrunk(rig, tone);
  bowHead(rig, rig.tuned[TUNE_WALL_SLIDE_CHIN] * w, tone);
  bearTrunk(rig, w);
  Vec3 front = r.acts.walls[SLIDE].normal;
  bool upright = uprightOf(rig, up) >= rig.tuned[TUNE_BALANCE_UPRIGHT];
  float low = seatLowest(rig, up) - feetHeight(rig, up);
  Lowering at;
  at.drop = low - act.kept.GetZ() * (1 - seat);
  at.sat = 1 - std::clamp(low / rig.tuned[TUNE_BODY_TOUCH_GAP], 0.0f, 1.0f);
  float hips = rig.tuned[TUNE_WALL_SLIDE_HIPS] * seat * w;
  float knees = rig.tuned[TUNE_WALL_SLIDE_KNEES] * seat * w;
  for (const Leg &leg : r.legs) {
    if (leg.calf < 0) continue;
    if (upright) slideLeg(rig, leg, at, w, front, up);
    else foldLeg(rig, leg, hips, knees);
    bearOn(rig, leg, rig.tuned[TUNE_WALL_SLIDE_GIVE], w);
  }
}

/// How many arms `rig` has to take a wall on.
int armCount(const Rig &rig) { return int(rig.reflexes.arms[0].lower >= 0) + int(rig.reflexes.arms[1].lower >= 0); }

/// Whether `rig`, pushing at `w`, meets its wall `act` found faster than its arms stop it over their
/// give: v² past 2·a·`wallPush.give`, v the speed it came at it, a what its arms push with together.
bool tooFast(const Rig &rig, const Act &act, float w) {
  float most = rig.tuned[TUNE_WALL_PUSH_STRENGTH] * float(armCount(rig)) * pullOn(rig) * w;
  return Square(act.kept.GetZ()) > 2 * most * rig.tuned[TUNE_WALL_PUSH_GIVE];
}

/// Whether an end of `rig`'s arms — a hand, or a forearm guarding its head — touches `faced`'s wall.
bool armsOn(const Rig &rig, const Faced &faced) {
  float touch = rig.tuned[TUNE_BODY_TOUCH_GAP];
  for (const Arm &arm : rig.reflexes.arms)
    for (int i : {arm.lower, arm.hand})
      if (i >= 0 && gapOf(rig.parts[i], faced) <= touch) return true;
  return false;
}

/// Whether `rig` still leans on `faced`'s wall across `up`: coming on toward it, or its centre past
/// the middle of its planted soles toward it — or none planted, mid-step.
bool leaning(const Rig &rig, const Faced &faced, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  if (drivenOf(rig, up).Dot(faced.normal) < 0) return true;
  Vec3 home = Vec3::sZero();
  int planted = 0;
  for (const Leg &leg : r.legs)
    if (leg.planted) home += flat(leg.ankle, up), ++planted;
  return !planted || (flat(r.centre, up) - home / float(planted)).Dot(faced.normal) < 0;
}

/// PUSH's ask, on its feet with arms: its wall ahead found as it is driven toward it (`findWall`),
/// the speed it comes at it kept; a reaction after (`body.reaction`), met faster than its arms take
/// (`tooFast`), its forearms go between its head and the wall — a guard toward it (`Acts::guard`,
/// `guardStanding`) —. Once a hand or a forearm touches the wall it bears on it (`Faced::bearing`,
/// in its support while it touches: `wallSupport`) until its arms have it back over its feet,
/// coming on no more (`leaning`): it lets the wall go. Clear of the wall by its reach and driven
/// toward it no more before it touched it, it forgets it.
void askPush(Rig &rig, Act &act, float w, Vec3 up, float dt) {
  Reflexes &r = rig.reflexes;
  Faced &faced = r.acts.walls[PUSH];
  if (act.time == 0) {
    act.kept = Vec3::sZero();
    faced = Faced{};
  }
  if (r.phase != Phase::Standing || !(act.flags & ACT_FLAG_ON) || w <= 0 || !armCount(rig) || !twoLegs(rig)) {
    faced.bearing = false;
    if (stageOf(act) != LOOKING) toStage(act, LOOKING);
    return;
  }
  const RagdollPartState &chest = rig.parts[r.chest];
  float reach = rig.tuned[TUNE_WALL_PUSH_REACH], slowest = rig.tuned[TUNE_WALL_SLIDE_DRIVEN];
  if (stageOf(act) == LOOKING) {
    if (!findWall(rig, faced, reach, slowest, false, up)) return;
    toStage(act, MET);
    act.kept.SetZ(std::max(0.0f, -drivenOf(rig, up).Dot(faced.normal)));
  }
  faced.bearing = faced.bearing || armsOn(rig, faced);
  bool gone = faced.bearing ? !leaning(rig, faced, up) : gapOf(chest, faced) > reach && -drivenOf(rig, up).Dot(faced.normal) < slowest;
  if (gone) {
    faced.bearing = false;
    toStage(act, LOOKING);
    return;
  }
  r.acts.easing = true;
  faced.fast = tooFast(rig, act, w);
  if (sinceStage(act) >= reactionOf(rig) && faced.fast) guardFrom(rig, -faced.normal, w, dt);
}

/// PUSH's pose, on its feet, by `w`, a reaction after its wall was met, coming over `body.ease`:
/// each free hand reached its whole arm's length from its shoulder toward the wall, its elbow down
/// and out, each joint of the arm at the muscle that pushes `wallPush.strength` of its weight on its
/// bone's length — short of the wall, its arms reach out to it; on it (`Faced::bearing`), no hold
/// on them, the wall stops its hands, its elbows give under what its body brings on and, it
/// stopped, straighten and push it back off by their muscles alone. Met too fast (`tooFast`), its
/// forearms are the guard's (`guardStanding`), its head turned `wallPush.turn` away from the wall,
/// to its right.
void posePush(Rig &rig, const Act &act, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  const Faced &faced = r.acts.walls[PUSH];
  float since = sinceStage(act) - reactionOf(rig);
  if (stageOf(act) != MET || since < 0) return;
  float share = w * smooth(since / rig.tuned[TUNE_BODY_EASE]);
  if (faced.fast) {
    if (r.head >= 0) aimHead(rig, Quat::sRotation(up, rig.tuned[TUNE_WALL_PUSH_TURN] * share) * rig.parts[r.head].aimTurn, share);
    return;
  }
  Vec3 right = rightAs(rig, Pose::Aimed);
  float farthest = rig.tuned[TUNE_AIM_FARTHEST];
  for (int s = 0; s < 2; ++s) {
    if (!armFree(rig, s)) continue;
    const Arm &arm = r.arms[s];
    handTo(rig, s, shoulderOf(rig, arm, Pose::Aimed) - faced.normal * armReach(arm), right * signOf(s) - up, share, Pose::Aimed, 0, 0,
           farthest);
    bearArm(rig, arm, rig.tuned[TUNE_WALL_PUSH_STRENGTH], share);
    if (faced.bearing) looseArm(rig, arm);
  }
}

}  // namespace

void askWall(Rig &rig, uint32_t kind, Act &act, float w, float dt, Vec3 up) {
  if (kind == ACT_WALL_SLIDE) askSlide(rig, act, w, up);
  else askPush(rig, act, w, up, dt);
}

void poseWall(Rig &rig, Pose pose, Vec3 up) {
  const Acts &a = rig.reflexes.acts;
  if (float w = shareOf(a, ACT_WALL_PUSH); w > 0 && pose == Pose::Aimed) posePush(rig, a.all[ACT_WALL_PUSH], w, up);
  const Act &slide = a.all[ACT_WALL_SLIDE];
  float share = shareOf(a, ACT_WALL_SLIDE);
  if (share <= 0) return;
  if (pose == Pose::Loose && stageOf(slide) == MET) poseSlide(rig, slide, share, up);
  // Driven back on its feet toward the wall it found behind it, its chin tucked before its back
  // meets the wall.
  bool coming = stageOf(slide) == LOOKING && a.walls[SLIDE].found;
  if (pose == Pose::Aimed && coming) tuckChin(rig, share);
}

bool handsOnWall(const Rig &rig) {
  const Faced &faced = rig.reflexes.acts.walls[PUSH];
  return faced.bearing && shareOf(rig.reflexes.acts, ACT_WALL_PUSH) > 0 && armsOn(rig, faced);
}

// A wall pushes back what the body leans on it, no more. Felt as a steady push of all its arms give,
// whatever they bore, its capture point was read 0.27 m back while a hand touched it (`lean.into`)
// and that far on again as none did: staggered into a wall an arm off, a body caught itself seven
// times in place, then gave up.
void wallSupport(const Rig &rig, Vec3 up, Polygon &support) {
  if (!handsOnWall(rig)) return;
  const Faced &faced = rig.reflexes.acts.walls[PUSH];
  float touch = rig.tuned[TUNE_BODY_TOUCH_GAP];
  for (const Arm &arm : rig.reflexes.arms)
    for (int i : {arm.lower, arm.hand}) {
      if (i < 0 || support.n >= Polygon::MOST || gapOf(rig.parts[i], faced) > touch) continue;
      // Where it touches: the end of its capsule nearest the face, on the face.
      const RagdollPartState &part = rig.parts[i];
      Vec3 a = nowAt(part, part.endA), b = nowAt(part, part.endB), end = a.Dot(faced.normal) < b.Dot(faced.normal) ? a : b;
      support.at[support.n++] = flat(end - faced.normal * (end - faced.point).Dot(faced.normal), up);
    }
}

}  // namespace trillion
