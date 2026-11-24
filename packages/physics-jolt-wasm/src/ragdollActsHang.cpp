// The acts of a ragdoll that hangs and climbs by its hands (`ragdollActs.h`, law 11): stilling its
// swing as it hangs, pulling itself up and over a ledge, a ladder climbed — each through the grab's
// own grips (`ragdollGrab.cpp`), which pull by their arms and tire as a person's hands do, its arms
// and legs posed by their muscles at what a person's give, never carried by a hold. Word layouts:
// `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "ragdollArms.h"
#include "ragdollScene.h"
#include "ragdollStep.h"

#include <Jolt/Physics/Body/Body.h>
#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Constraints/TwoBodyConstraint.h>

#include <cfloat>

using namespace JPH;

namespace trillion {

namespace {

/// How far over a top a sole's lowest point still stands on it, in its sole's rounding — and as
/// far under it as that rounding —, and how far across from its place a foot still stands on its
/// rung, in its sole's rounding (MANTLE, LADDER).
constexpr float SOLE_ON = 0.6f, FOOT_NEAR = 3.0f;
/// How far over the ladder's foot, and over a rung's top, the look for the next rung starts, a
/// share of its leg: clear of the ground, and of the rung.
constexpr float PROBE_OFF = 0.06f, PROBE_OVER = 0.006f;
/// The climb's limbs in turn (`Climb::hold`'s ranks): down, the left foot, the right hand, the
/// right foot, the left hand; up, the right hand, the left foot, the left hand, the right foot.
constexpr int TURNS[2][4] = {{2, 1, 3, 0}, {1, 2, 0, 3}};
/// A dangle's stages (`stageOf`; `Act::kept`'s z its legs' kicking turn, radians): never on its
/// feet while asked, or on them last at the stage's start.
enum DangleStage : int { HUNG, STOOD };
/// A mantle's stages (`stageOf`; `Act::kept`'s z the act's time its body last came up): not hanging
/// by both hands; pulling up to its hands, pressing over them, its legs set on the top, stood up
/// there; given up, too weak to rise, or no top to stand on.
enum MantleStage : int { UNHUNG, PULLING, PRESSING, STEPPING, ON_TOP, GIVEN_UP };
/// A ladder climb's stages (`stageOf`): its hands reaching for their first rung; on the ladder,
/// from the last limb's move on; given up, its first rung not gripped in time — it takes to it no
/// more till asked anew.
enum LadderStage : int { REACHING, CLIMBING, GIVEN };

/// What `rig` hangs by now (`Hung`).
Hung hungBy(const Rig &rig) {
  const Targets &t = rig.reflexes.targets;
  Hung hung;
  Vec3 at[2] = {Vec3::sZero(), Vec3::sZero()};
  for (int s = 0; s < 2; ++s) {
    if (!hangsBy(t, s)) continue;
    const TwoBodyConstraint &grip = *t.grip[s];
    RVec3 point = gripPoint(grip);
    at[s] = Vec3(point);
    hung.point += at[s];
    hung.speed += grip.GetBody2()->GetPointVelocity(point);
    ++hung.hands;
  }
  if (hung.hands > 1) {
    hung.point *= 0.5f;
    hung.speed *= 0.5f;
    hung.line = at[1] - at[0];
  }
  return hung;
}

/// What `rig` hangs by at this step (`Hang::hung`): read once a step, by the first act that asks.
const Hung &hungNow(Rig &rig) {
  Hang &h = rig.reflexes.acts.hang;
  if (h.read != rig.reflexes.clock) {
    h.hung = hungBy(rig);
    h.read = rig.reflexes.clock;
  }
  return h.hung;
}

/// Whether `sole`'s lowest point stands on a top at `height` along `up`: no further over it than
/// `SOLE_ON` of its rounding, nor further under it than its rounding.
bool soleOn(const RagdollPartState &sole, float height, Vec3 up) {
  float over = lowestNow(sole, up) - height;
  return over > -sole.radius && over < SOLE_ON * sole.radius;
}

// DANGLE.

/// DANGLE's ask: while it hangs by its grips, how far its legs come up at this step (`Hang::tuck`)
/// — read from what it feels as down, gravity less the acceleration of what carries its grips, and
/// from its swing's energy about them —, and how hard they kick as it has just left the ground
/// (`Hang::kick`) — `dangle.sharp` of its swing's top speed sets how sharply they switch —, their
/// turn kept (`DangleStage`).
void askDangle(Rig &rig, Act &act, float w, float dt) {
  Reflexes &r = rig.reflexes;
  Hang &h = r.acts.hang;
  if (act.time == 0) {
    act.kept = Vec3::sZero();
    h.carried = false;
  }
  h.tuck = h.kick = 0;
  if (r.phase != Phase::Falling || !hungNow(rig).hands) {
    if (r.phase == Phase::Standing) toStage(act, STOOD);
    h.carried = false;
    return;
  }
  const Hung &hung = h.hung;
  Vec3 carried = h.carried ? (hung.speed - h.carrier) / dt : Vec3::sZero();
  Vec3 felt = gravityOn(rig) - carried;
  h.carrier = hung.speed;
  h.carried = true;
  Vec3 arm = r.own - hung.point, speed = r.ownVelocity - hung.speed;
  float pull = felt.Length(), length = arm.Length();
  if (pull > 1e-3f && length > 1e-3f) {
    // Its swing's energy a kilogram: its centre's height over where it would hang, and its speed.
    Vec3 down = felt / pull;
    float swing = pull * (length - arm.Dot(down)) + 0.5f * speed.LengthSq();
    float full = pull * length * (1 - std::cos(rig.tuned[TUNE_DANGLE_SWING]));
    if (swing > 1e-6f && full > 0) {
      float falling = speed.Dot(down) / (rig.tuned[TUNE_DANGLE_SHARP] * std::sqrt(2 * swing));
      h.tuck = w * smooth(swing / full) * smooth(0.5f + 0.5f * falling);
    }
  }
  float since = sinceStage(act);
  if (stageOf(act) != STOOD || since >= act.value) return;
  h.kick = w * (1 - since / std::max(act.value, dt));
  act.kept.SetZ(std::remainder(act.kept.GetZ() + rig.tuned[TUNE_PEDAL_RATE] * dt, 2 * JPH_PI));
}

/// DANGLE's pose, by `w`, hanging by its grips: every part but the arms it hangs by at
/// `dangle.tone` of the page's muscle, from the fall's; its legs kicking as it has just left the
/// ground (`pedalLegs`), else drawn up as far as its swing asks (`Hang::tuck`) — its hips folded
/// `dangle.hips`, its knees `dangle.knees` (`foldLeg`).
void poseDangle(Rig &rig, float w) {
  Reflexes &r = rig.reflexes;
  const Hang &h = r.acts.hang;
  if (r.phase != Phase::Falling || !hangs(rig)) return;
  // The arms it hangs by keep what their grips drive them at (`holdGrip`).
  float tone = rig.tuned[TUNE_DANGLE_TONE];
  for (size_t i = 0; i < rig.parts.size(); ++i)
    if (!ofGrippingArm(rig, int(i))) easeMuscle(rig.parts[i], rig.parts[i].muscle * tone, w);
  if (h.kick > 0) return pedalLegs(rig, r.acts.all[ACT_DANGLE].kept.GetZ(), r.acts.all[ACT_DANGLE].flags, h.kick);
  if (h.tuck <= 0) return;
  for (const Leg &leg : r.legs)
    if (leg.calf >= 0) foldLeg(rig, leg, rig.tuned[TUNE_DANGLE_HIPS] * h.tuck, rig.tuned[TUNE_DANGLE_KNEES] * h.tuck);
}

// MANTLE.

/// The ledge's top past the edge at `edge`, along `way`: cast down onto it from a leg over,
/// `mantle.reach` in from the edge; false for none within `mantle.top` of a leg of the edge's height
/// — no top that way.
bool topOf(const Rig &rig, Vec3 edge, Vec3 way, Vec3 up, Vec3 &top) {
  float leg = legLength(rig.reflexes);
  Vec3 from = edge + way * rig.tuned[TUNE_MANTLE_REACH] + up * leg;
  float met = castScene(rig, from, up * (-2 * leg));
  if (met < 0) return false;
  top = from - up * (2 * leg * met);
  return std::abs((top - edge).Dot(up)) <= rig.tuned[TUNE_MANTLE_TOP] * leg;
}

/// The ledge `rig`'s two hands hold (`Hang::ledge`, `Hang::toward`): the edge their grips' line
/// lies along, and the way across it into a top near their height — the way the body faces first
/// (`topOf`), else the other —, whatever side of the edge the body hangs on; false for none either
/// way: a bar, which has no top to stand on.
bool ledgeOf(Rig &rig, const Hung &hung, Vec3 up) {
  Hang &h = rig.reflexes.acts.hang;
  Vec3 way = up.Cross(flat(hung.line, up).NormalizedOr(rightNow(rig)));
  for (Vec3 toward : {way, -way}) {
    if (!topOf(rig, hung.point, toward, up, h.ledge)) continue;
    h.toward = toward;
    return true;
  }
  return false;
}

/// Whether `leg`'s sole stands on the ledge's top (`soleOn`), its centre past the edge its hands
/// hold at `edge` (`Hang::toward`).
bool onTop(const Rig &rig, const Leg &leg, Vec3 edge, Vec3 up) {
  const Hang &h = rig.reflexes.acts.hang;
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  return soleOn(sole, h.ledge.Dot(up), up) && (sole.nowCentre - edge).Dot(h.toward) > 0;
}

/// Poses `leg` loose, `w` of the way from what drives it, its ankle reaching `ankle` from its hip at
/// `hip`, its knee toward `pole`: its joints' motors toward the turns that reach, each bone turned
/// the least from the animation's pose of it on its parent as that parent stands now — as
/// `wristFrom` poses an arm —, its foot as the animation holds it on its shin.
void legTo(Rig &rig, const Leg &leg, Vec3 hip, Vec3 ankle, Vec3 pole, float w) {
  RagdollPartState &thigh = rig.parts[leg.thigh], &calf = rig.parts[leg.calf];
  const RagdollPartState &parent = rig.parts[thigh.parent];
  Vec3 knee = middleJoint(hip, ankle, leg.upper, leg.lower, pole);
  Quat thighTurn = pointed(thigh, (parent.nowTurn * parent.atTurn.Conjugated() * thigh.atTurn).Normalized(), knee - hip);
  Quat shinTurn = pointed(calf, (thighTurn * thigh.atTurn.Conjugated() * calf.atTurn).Normalized(), ankle - knee);
  thigh.local = thigh.local.SLERP((parent.nowTurn.Conjugated() * thighTurn).Normalized(), w).Normalized();
  calf.local = calf.local.SLERP((thighTurn.Conjugated() * shinTurn).Normalized(), w).Normalized();
}

/// Brings `leg`'s thigh's and calf's muscles `w` of the way to the page's.
void easeLeg(Rig &rig, const Leg &leg, float w) {
  for (int i : {leg.thigh, leg.calf}) easeMuscle(rig.parts[i], rig.parts[i].muscle, w);
}

/// Whether `leg`'s hip has come within its thigh of the ledge's top.
bool hipUp(const Rig &rig, const Leg &leg, Vec3 up) {
  const RagdollPartState &thigh = rig.parts[leg.thigh];
  return nowAt(thigh, thigh.joint).Dot(up) >= rig.reflexes.acts.hang.ledge.Dot(up) - leg.upper;
}

/// Takes its hands' pull from the page's (`Targets::pull`), kept to give back (`Hang::page`).
void takePull(Rig &rig) {
  Hang &h = rig.reflexes.acts.hang;
  if (h.pulls) return;
  for (int s = 0; s < 2; ++s) h.page[s] = rig.reflexes.targets.pull[s];
  h.pulls = true;
}

/// Gives its hands' pull back to the page's.
void givePull(Rig &rig) {
  Hang &h = rig.reflexes.acts.hang;
  if (!h.pulls) return;
  for (int s = 0; s < 2; ++s) rig.reflexes.targets.pull[s] = h.page[s];
  h.pulls = false;
}

/// MANTLE's ask, by `w`: asked, hanging by both hands, two legs found — asked anew, or come to hang
/// anew —, it begins pulling, its hands' pull taken from the page's; its arms pull by their grips'
/// own law (`holdGrip`), the pull brought to `w` over `mantle.pull`. Its stage moved on as its body
/// comes — its chest up to its hands, its shoulders within `mantle.under` of its arm under them:
/// the ledge found (`ledgeOf`; none, a bar: it gives up); the named leg's sole — the right with
/// none — on the top (`onTop`); both soles on the top and its centre of mass past the edge: its
/// grips let go of, it stands up there (`standUp`) —; its body come no further up for
/// `mantle.give` — its shoulders and its lower sole together —, it gives up and hangs, its hands'
/// pull the page's again. Let go of, it pulls no more.
void askMantle(Rig &rig, Act &act, float w, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Hang &h = r.acts.hang;
  if (act.time == 0) toStage(act, UNHUNG);
  bool on = (act.flags & ACT_FLAG_ON) != 0;
  if (!on || r.phase != Phase::Falling || !twoLegs(rig) || hungNow(rig).hands < 2) {
    if (stageOf(act) != UNHUNG) toStage(act, UNHUNG);
    return givePull(rig);
  }
  const Hung &hung = h.hung;
  auto next = [&](MantleStage stage) {
    toStage(act, stage);
    act.kept.SetZ(act.time);
    h.best = -FLT_MAX;
  };
  if (stageOf(act) == UNHUNG) {
    next(PULLING);
    takePull(rig);
  }
  int stage = stageOf(act);
  if (stage >= ON_TOP) return;
  r.acts.easing = true;
  float most = stepShare(rig.tuned[TUNE_MANTLE_PULL], dt);
  for (int s = 0; s < 2; ++s) {
    float &pull = r.targets.pull[s];
    pull += Clamp(std::max(w, h.page[s]) - pull, -most, most);
  }
  float shoulders = shouldersOf(rig, Pose::Loose).Dot(up), came = shoulders + feetHeight(rig, up);
  // It strains on while its body comes `mantle.rises` of its leg higher within `mantle.give`.
  if (came > h.best + rig.tuned[TUNE_MANTLE_RISES] * legLength(r)) {
    h.best = came;
    act.kept.SetZ(act.time);
  } else if (act.time - act.kept.GetZ() > rig.tuned[TUNE_MANTLE_GIVE]) {
    givePull(rig);
    return toStage(act, GIVEN_UP);
  }
  const Arm &arm = r.arms[0];
  switch (stage) {
    case PULLING:
      if (hung.point.Dot(up) - shoulders > rig.tuned[TUNE_MANTLE_UNDER] * armReach(arm)) break;
      if (ledgeOf(rig, hung, up)) return next(PRESSING);
      givePull(rig);
      return next(GIVEN_UP);
    case PRESSING:
      if (onTop(rig, r.legs[namedSide(act, 1)], hung.point, up)) next(STEPPING);
      break;
    case STEPPING:
      if (!onTop(rig, r.legs[0], hung.point, up) || !onTop(rig, r.legs[1], hung.point, up) ||
          (r.own - hung.point).Dot(h.toward) <= 0)
        break;
      releaseGrips(rig, BOTH_HANDS);
      givePull(rig);
      standUp(rig, dt, up);
      next(ON_TOP);
      break;
    default: break;
  }
}

/// Sets `rig`'s legs on the ledge's top as a mantle's `stage` asks: pressing, the leg named once
/// its hip is up (`hipUp`); stepping, both — each ankle over the top as far in as `mantle.reach`,
/// beside its hip, its knee up and over the edge, at the page's muscle.
void legsOnTop(Rig &rig, const Act &act, int stage, float w, Vec3 right, Vec3 up) {
  Reflexes &r = rig.reflexes;
  const Hang &h = r.acts.hang;
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    if (stage != STEPPING && (s != namedSide(act, 1) || !hipUp(rig, leg, up))) continue;
    const RagdollPartState &thigh = rig.parts[leg.thigh];
    Vec3 hip = nowAt(thigh, thigh.joint);
    Vec3 goal = h.ledge + right * right.Dot(hip - rig.parts[r.pelvis].nowCentre) + up * ankleOver(rig, leg, up);
    legTo(rig, leg, hip, goal, up + h.toward, w);
    easeLeg(rig, leg, w);
  }
}

/// MANTLE's pose, by `w`, hanging by both hands past its pull — pulling, its arms are their grips'
/// own (`holdGrip`) —: its arms pressing, its shoulders wanted over its hands by as much of its arm
/// as `mantle.press` has gone, its elbows out `mantle.elbow` of its right and back from the ledge,
/// at what their grips' pull drives them at; its trunk leant `mantle.lean` over the ledge
/// (`foldTrunk`), its legs set on the top (`legsOnTop`).
void poseMantle(Rig &rig, const Act &act, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  const Hang &h = r.acts.hang;
  int stage = stageOf(act);
  if (stage <= PULLING || stage >= ON_TOP) return;
  Vec3 right = rightNow(rig);
  float press = stage == STEPPING ? 1.0f : smooth(sinceStage(act) / std::max(rig.tuned[TUNE_MANTLE_PRESS], 1e-3f));
  float elbow = rig.tuned[TUNE_MANTLE_ELBOW], straight = rig.tuned[TUNE_AIM_STRAIGHT];
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    Vec3 wrist = wristNow(rig, arm), over = wrist + up * (armOf(arm) * press);
    armFrom(rig, arm, over, wrist, right * (signOf(s) * elbow) - h.toward, Pose::Loose, straight);
  }
  foldTrunk(rig, -rig.tuned[TUNE_MANTLE_LEAN] * w * press);
  legsOnTop(rig, act, stage, w, right, up);
}

// LADDER.

/// The point of the ladder's line `height` over its foot `foot`, along `up`.
Vec3 lineAt(Vec3 foot, Vec3 up, float height) { return foot + up * height; }

/// Looks for the rung over the last of `rungs` — over the ladder's foot `foot` for none —: up from
/// just over it, a leg (`leg`) at most, to the next one's bottom, then down onto that rung's top
/// from as far over its bottom as the gap under it; none met, the ladder's top is found.
bool probeRung(const Rig &rig, Rungs &rungs, Vec3 foot, Vec3 up, float leg) {
  if (rungs.topped || rungs.count == Rungs::MOST) return false;
  float over = PROBE_OVER * leg, from = rungs.count ? rungs.top[rungs.count - 1] + over : PROBE_OFF * leg;
  float met = castScene(rig, lineAt(foot, up, from), up * leg);
  if (met < 0) {
    rungs.topped = true;
    return false;
  }
  float bottom = from + leg * met, gap = std::max(bottom - from, over);
  float down = castScene(rig, lineAt(foot, up, bottom + gap), up * -gap);
  rungs.top[rungs.count++] = down >= 0 ? bottom + gap * (1 - down) : bottom;
  return true;
}

/// Whether rung `k` of the climb's ladder is found, looked for as far as it is (`probeRung`).
bool rungAt(const Rig &rig, Climb &c, int k, Vec3 up) {
  float leg = legLength(rig.reflexes);
  while (c.rungs.count <= k)
    if (!probeRung(rig, c.rungs, c.foot, up, leg)) return false;
  return true;
}

/// The seconds between one limb's move and the next — what a foot's move takes —: `ladder.pace`
/// over the speed `act` climbs at.
float paceOf(const Rig &rig, const Act &act) {
  return std::max(rig.tuned[TUNE_LADDER_PACE] / std::max(std::abs(act.value), 1e-3f), 1e-3f);
}

/// The seconds a limb has to find its hold — and its hands their first rung —: `ladder.paces`
/// moves and `ladder.reactions` of its reaction times.
float missAfter(const Rig &rig, const Act &act) {
  return rig.tuned[TUNE_LADDER_PACES] * paceOf(rig, act) + rig.tuned[TUNE_LADDER_REACTIONS] * reactionOf(rig);
}

/// The ladder's way across — its right as the body took to it — and toward it, in the world: as
/// what carries the ladder is turned at this step (`Climb::frame`).
Vec3 acrossOf(const Climb &c) { return c.frame * c.across; }
Vec3 towardOf(const Climb &c) { return c.frame * c.toward; }

/// Where hand `s` takes rung `k`: on its top's line, `ladder.apart` from the other hand.
Vec3 handPlace(const Rig &rig, const Climb &c, Vec3 up, int s, int k) {
  return lineAt(c.foot, up, c.rungs.top[k]) + acrossOf(c) * (0.5f * signOf(s) * rig.tuned[TUNE_LADDER_APART]);
}

/// Where foot `s`'s ankle stands on rung `k`: on its top's line `ladder.stance` from the other
/// foot, as high over it as the animation holds the ankle over its sole, back from it by
/// `ladder.ball` of its sole's reach; on the ground (-1), where it stood.
Vec3 footPlace(const Rig &rig, const Climb &c, Vec3 up, int s, int k) {
  if (k < 0) return c.ground[s];
  const Leg &leg = rig.reflexes.legs[s];
  Vec3 on = lineAt(c.foot, up, c.rungs.top[k]) + acrossOf(c) * (0.5f * signOf(s) * rig.tuned[TUNE_LADDER_STANCE]);
  Vec3 toward = towardOf(c);
  return on + up * ankleOver(rig, leg, up) - toward * (rig.tuned[TUNE_LADDER_BALL] * soleReach(rig, leg, toward, up));
}

/// Whether foot `s` stands on rung `k` — on the ground for -1 —: its sole on its top's height
/// (`soleOn`) — on the ground no further over it than `SOLE_ON` of its rounding, however far under:
/// no foot slips under the ground, and a sole that bears its weight there reads as much as its
/// rounding under where it stood as it took to the ladder; read off it, it was set down again and
/// again while no limb climbed —, its ankle within `FOOT_NEAR` of its sole's rounding across from
/// its place. No cast: the rungs' tops were found as the climb looked for them, the ground's as it
/// took to the ladder.
bool footOn(const Rig &rig, const Climb &c, Vec3 up, int s, int k) {
  const Leg &leg = rig.reflexes.legs[s];
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  float height = k < 0 ? c.floor[s] : lineAt(c.foot, up, c.rungs.top[k]).Dot(up);
  float off = flat(ankleNow(rig, leg) - footPlace(rig, c, up, s, k), up).Length();
  bool on = k < 0 ? lowestNow(sole, up) - height < SOLE_ON * sole.radius : soleOn(sole, height, up);
  return on && off < FOOT_NEAR * sole.radius;
}

/// Whether limb `n` of the climb holds what it is on: a hand its grip, a foot its rung.
bool limbHolds(const Rig &rig, const Climb &c, Vec3 up, int n) {
  return n < 2 ? rig.reflexes.targets.grip[n] != nullptr : footOn(rig, c, up, n - 2, c.hold[n]);
}

/// Hand `s` asked to take `point` of the ladder, in the world: its grip let go of and the point
/// reached for anew on what carries the ladder (`Climb::body`; none: the world), held where that
/// body carries it as a page's grab of a body is, at pull 0 and no page's strength — its arm keeping
/// its bend as the body moves (`holdGrip`).
void takeRung(Rig &rig, int s, Vec3 point) {
  const Climb &c = rig.reflexes.acts.hang.climb;
  releaseGrips(rig, handBit(s));
  BodyID on;
  if (!c.body.IsInvalid()) {
    BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), c.body);
    if (lock.Succeeded()) {
      on = c.body;
      point = Vec3(lock.GetBody().GetWorldTransform().Inversed() * RVec3(point));
    }
  }
  grabAt(rig, s, on, point);
  // The ladder's own grip: none of a page's strength or pull left from a grab before.
  rig.reflexes.targets.grabStrength[s] = rig.reflexes.targets.pull[s] = 0;
}

/// Off the ladder: the grabs it took for its rungs let go of (`takeRung`), its climb forgotten.
void leaveLadder(Rig &rig) {
  Climb &c = rig.reflexes.acts.hang.climb;
  uint32_t hands = handsWhere([&](int s) { return c.hold[s] >= 0; });
  if (hands) releaseGrips(rig, hands);
  c = Climb{};
}

/// Off the ladder as it climbs or takes to it — let go of, knocked off it, its ladder gone, or
/// with no two arms and two legs to climb by —: the rungs its hands took let go of
/// (`leaveLadder`); once it stands asked again, it takes to a ladder anew.
void offLadder(Rig &rig, Act &act) {
  const Climb &c = rig.reflexes.acts.hang.climb;
  if (c.hold[0] >= 0 || c.hold[1] >= 0 || c.rungs.count > 0) leaveLadder(rig);
  if (stageOf(act) != REACHING) toStage(act, REACHING);
}

/// Starts limb `n`'s move to rung `to`, its clock from now (`sinceStage`): a hand reaches for it
/// (`takeRung`), a foot goes along its way from where its ankle stands (`swingAim`).
void startMove(Rig &rig, Act &act, Vec3 up, int n, int to) {
  Climb &c = rig.reflexes.acts.hang.climb;
  c.moving = n;
  c.to = to;
  toStage(act, CLIMBING);
  if (n < 2) takeRung(rig, n, handPlace(rig, c, up, n, to));
}

/// Strikes rung `k` from the ladder, missing or broken — none holds it —: a limb that stood on it
/// stands on the one under it — a hand the lowest at least —, one over it the same rung by its new
/// rank.
void strikeRung(Climb &c, int k) {
  Rungs &rungs = c.rungs;
  for (int i = k; i + 1 < rungs.count; ++i) rungs.top[i] = rungs.top[i + 1];
  --rungs.count;
  for (int n = 0; n < 4; ++n)
    if (c.hold[n] >= k) c.hold[n] = std::max(c.hold[n] - 1, n < 2 ? 0 : -1);
}

/// Limb `n` found no hold on rung `c.to` in time: another limb holding that rung, it is there —
/// the limb, which had lost its hold on it, reaches for the one under it next —; held by none, it
/// is missing or broken (`strikeRung`). The ground is always there.
void missRung(const Rig &rig, Climb &c, Vec3 up, int n) {
  int k = c.to;
  if (k < 0) return;
  for (int m = 0; m < 4; ++m) {
    if (m == n || c.hold[m] != k || !limbHolds(rig, c, up, m)) continue;
    if (c.hold[n] == k) c.hold[n] = std::max(k - 1, n < 2 ? 0 : -1);
    return;
  }
  strikeRung(c, k);
}

/// The rung limb `n` goes to next, climbing up (`upward`) or down; -2 for none now. Of each pair,
/// up the lower goes over the other, down the higher under it — a foot to the ground at most, a
/// hand to the lowest rung —; going up a hand no more than `Climb::span` and one rungs over the
/// lower foot, a foot no fewer than `span` less one under the higher hand; down, the other way
/// about: the hands keep that span over the feet, whichever way, and the ladder's top stops them.
int targetOf(const Rig &rig, Climb &c, Vec3 up, int n, bool upward) {
  int self = c.hold[n], other = c.hold[n ^ 1];
  if (upward ? self > other : self < other) return -2;
  bool hand = n < 2;
  int to = upward ? std::max(self, other) + 1 : std::max(std::min(self, other) - 1, hand ? 0 : -1);
  if (to == self || (to >= 0 && !rungAt(rig, c, to, up))) return -2;
  int lowFoot = std::min(c.hold[2], c.hold[3]), highHand = std::max(c.hold[0], c.hold[1]);
  bool may = hand ? (upward ? to - lowFoot <= c.span + 1 : to - lowFoot >= c.span - 1)
                  : (upward ? highHand - to >= c.span - 1 : highHand - to <= c.span + 1);
  return may ? to : -2;
}

/// Takes to the ladder, on its feet and asked up: its hands reach for the highest rung within
/// `ladder.reach` over its shoulders; once both grip, it leaves its feet for its hands — its
/// balance never lost: it holds the ladder (`leaveFeet`) —, its feet on the ground where they stand,
/// its lower hand that many rungs and one over them (`Climb::span`), its first move a foot's onto
/// the lowest rung: its hands already as high as they take a rung, the next one stands at the edge
/// of their reach as long as its body stands on the ground, out of it once that body settles on its
/// legs. Both not gripping within `missAfter`, it lets go and takes to it no more till asked anew
/// (`GIVEN`). Knocked off its feet as it takes to it, it lets go of the rungs it reached for.
void startLadder(Rig &rig, Act &act, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Climb &c = r.acts.hang.climb;
  if (r.phase != Phase::Standing) {
    if (c.hold[0] >= 0) leaveLadder(rig);
    return;
  }
  if (act.value <= 0 || stageOf(act) == GIVEN) return;
  if (c.hold[0] < 0) {
    Vec3 toward = flat(c.foot - r.own, up).NormalizedOr(frontOf(rig, up));
    // Its ways kept in what carries the ladder: they turn with it.
    c.toward = c.frame.Conjugated() * toward;
    c.across = c.frame.Conjugated() * toward.Cross(up);
    float high = (shouldersOf(rig, Pose::Loose) - c.foot).Dot(up) + rig.tuned[TUNE_LADDER_REACH];
    int k = -1;
    while (rungAt(rig, c, k + 1, up) && c.rungs.top[k + 1] <= high) ++k;
    for (int s = 0; k >= 0 && s < 2; ++s) {
      c.hold[s] = k;
      takeRung(rig, s, handPlace(rig, c, up, s, k));
    }
    return toStage(act, REACHING);
  }
  if (!r.targets.grip[0] || !r.targets.grip[1]) {
    if (sinceStage(act) <= missAfter(rig, act)) return;
    leaveLadder(rig);
    return toStage(act, GIVEN);
  }
  for (int s = 0; s < 2; ++s) {
    const RagdollPartState &sole = rig.parts[soleOf(r.legs[s])];
    c.ground[s] = ankleNow(rig, r.legs[s]);
    c.floor[s] = lowestNow(sole, up);
    c.hold[2 + s] = -1;
  }
  c.span = c.hold[0] + 1;
  // Its first move a foot's: its first turn up (`TURNS[1]`) of a foot's rank (2 or 3).
  c.turn = 0;
  while (TURNS[1][c.turn] < 2) ++c.turn;
  toStage(act, CLIMBING);
  leaveFeet(rig);
}

/// The climb at this step, on the ladder: a limb on its way arrives — a hand gripping, a foot set
/// on its rung —, or, `missAfter` past, it finds its rung missing (`missRung`); a limb that lost
/// its hold — its rung broken, a foot slipped — reaches for it again, else for the one under it,
/// before any other moves (three points held); down on the ground with both feet it lets go and
/// stands (`standUp`); else, `ladder.pace` after the last move began, the next limb in turn that
/// may (`targetOf`) moves.
void stepLadder(Rig &rig, Act &act, Vec3 up, float dt) {
  Reflexes &r = rig.reflexes;
  Climb &c = r.acts.hang.climb;
  float pace = paceOf(rig, act), since = sinceStage(act);
  if (c.moving >= 0) {
    r.acts.easing = true;
    int n = c.moving;
    bool there = n < 2 ? r.targets.grip[n] != nullptr : since >= rig.tuned[TUNE_LADDER_OVER] * pace && footOn(rig, c, up, n - 2, c.to);
    if (there) c.hold[n] = c.to;
    else if (since <= missAfter(rig, act)) return;
    else missRung(rig, c, up, n);
    c.moving = -1;
    return;
  }
  for (int n = 0; n < 4; ++n) {
    if (limbHolds(rig, c, up, n)) continue;
    r.acts.easing = true;
    return startMove(rig, act, up, n, c.hold[n]);
  }
  if (act.value < 0 && c.hold[2] < 0 && c.hold[3] < 0) {
    offLadder(rig, act);
    return standUp(rig, dt, up);
  }
  if (act.value == 0) return;
  bool upward = act.value > 0;
  for (int k = 0; k < 4; ++k) {
    int n = TURNS[upward][(c.turn + k) % 4], to = targetOf(rig, c, up, n, upward);
    if (to < -1) continue;
    // A move to come keeps it from rest — its wait counts —; at the top, or on the ground, none.
    r.acts.easing = true;
    if (since < pace) return;
    c.turn = (c.turn + k + 1) % 4;
    return startMove(rig, act, up, n, to);
  }
}

/// Reads the ladder `act` is about at this step into the climb: what carries it (`Climb::body`;
/// none: the world), the turn that stands at (`Climb::frame`) and the ladder's foot in the world
/// (`Climb::foot`); false once what carries it has left the world. Asked again about another — another
/// body, or its point a leg or more from the last —, the climb on the one before is left: the rungs
/// it found are that one's.
bool readLadder(Rig &rig, Act &act) {
  Climb &c = rig.reflexes.acts.hang.climb;
  Vec3 foot = act.at;
  Quat frame = Quat::sIdentity();
  if (!act.body.IsInvalid()) {
    BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), act.body);
    if (!lock.Succeeded()) return false;
    foot = Vec3(lock.GetBody().GetWorldTransform() * RVec3(act.at));
    frame = lock.GetBody().GetRotation();
  }
  bool begun = c.hold[0] >= 0 || c.hold[1] >= 0 || c.rungs.count > 0;
  if (begun && (act.body != c.body || (act.at - c.at).LengthSq() >= Square(legLength(rig.reflexes)))) offLadder(rig, act);
  c.body = act.body;
  c.at = act.at;
  c.foot = foot;
  c.frame = frame;
  return true;
}

/// LADDER's ask: asked, with two arms and two legs, about its ladder (`readLadder`): taking to it
/// from its feet (`startLadder`), then climbing (`stepLadder`); let go of, or off it — fallen,
/// lying, a limb torn off, its ladder gone —, it lets go of the rungs (`offLadder`) and climbs no
/// more till it stands asked again.
void askLadder(Rig &rig, Act &act, float dt, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  if (act.time == 0) toStage(act, REACHING);
  if (!(act.flags & ACT_FLAG_ON) || !twoLegs(rig) || !twoArms(rig) || !readLadder(rig, act)) return offLadder(rig, act);
  if (stageOf(act) != CLIMBING) return startLadder(rig, act, up);
  if (r.phase != Phase::Falling || r.acts.hang.climb.rungs.count == 0) return offLadder(rig, act);
  stepLadder(rig, act, up, dt);
}

/// `at` drawn back off the rungs, `toward` them (`towardOf`), as far as it stands nearer their line
/// than `clear` behind it.
Vec3 clearOf(const Climb &c, Vec3 toward, Vec3 at, float clear) {
  return at - toward * std::max((at - c.foot).Dot(toward) + clear, 0.0f);
}

/// Where `leg`'s foot on its way is aimed, `to` its place on its rung, `toward` the rungs
/// (`towardOf`), `share` of its move's time gone: as far along its way as its ankle has come, each
/// part of it within its sole's rounding.
/// Its ankle not at the height `ladder.lift` over its place, it goes there behind the rungs, clear
/// of their line by its sole's reach toward them and `ladder.lift` more — straight back first while
/// it stands nearer them —; at that height, over its place; over it, `ladder.over` of its time
/// gone, onto it. Aimed by its time alone, ahead of a foot its leg is slower to carry, the foot
/// bound for the lowest rung stayed a third of a metre off its aim, under that rung's top, till the
/// rung was struck.
Vec3 swingAim(const Rig &rig, const Climb &c, const Leg &leg, Vec3 toward, Vec3 to, float share, Vec3 up) {
  float lift = rig.tuned[TUNE_LADDER_LIFT], rounding = rig.parts[soleOf(leg)].radius;
  Vec3 ankle = ankleNow(rig, leg), high = to + up * lift;
  float over = (ankle - to).Dot(up), under = (high - ankle).Dot(up);
  if (flat(ankle - to, up).Length() <= rounding && over >= -rounding && over <= lift + rounding)
    return share >= rig.tuned[TUNE_LADDER_OVER] ? to : high;
  if (std::abs(under) <= rounding) return high;
  float clear = soleReach(rig, leg, toward, up) + lift;
  bool near = (ankle - c.foot).Dot(toward) + clear > rounding;
  return clearOf(c, toward, near ? ankle : high, clear);
}

/// LADDER's pose, by `w`, on the ladder: its hips wanted `ladder.stand` of its leg over its feet's
/// places and `ladder.close` behind the rungs, each foot on its place reaching it from there — what
/// pushes the body up as a foot comes over the other, or lets it down — at what a leg bearing
/// `ladder.strength` of its weight gives; the foot on its way along its way (`swingAim`), its leg
/// as strong as one on its rung — at the page's muscle alone, its own weight sank its foot under
/// its way, short of its rung —; its trunk and head at the page's.
void poseLadder(Rig &rig, const Act &act, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  const Climb &c = r.acts.hang.climb;
  if (stageOf(act) != CLIMBING || r.phase != Phase::Falling || c.rungs.count == 0) return;
  float pace = paceOf(rig, act);
  Vec3 places[2], hips[2], toward = towardOf(c);
  for (int s = 0; s < 2; ++s) {
    bool moving = c.moving == s + 2;
    Vec3 to = footPlace(rig, c, up, s, moving ? c.to : c.hold[s + 2]);
    places[s] = moving ? swingAim(rig, c, r.legs[s], toward, to, sinceStage(act) / pace, up) : to;
    const RagdollPartState &thigh = rig.parts[r.legs[s].thigh];
    hips[s] = nowAt(thigh, thigh.joint);
  }
  Vec3 middle = (places[0] + places[1]) * 0.5f, between = (hips[0] + hips[1]) * 0.5f;
  Vec3 wanted = lineAt(c.foot, up, (middle - c.foot).Dot(up) + rig.tuned[TUNE_LADDER_STAND] * legLength(r)) -
                toward * rig.tuned[TUNE_LADDER_CLOSE];
  // Each hip wanted as far from their middle as it stands; the foot on its way from its hip now.
  for (int s = 0; s < 2; ++s) {
    const Leg &limb = r.legs[s];
    bool moving = c.moving == s + 2;
    legTo(rig, limb, moving ? hips[s] : wanted + hips[s] - between, places[s], toward + up, w);
    bearOn(rig, limb, rig.tuned[TUNE_LADDER_STRENGTH], w);
  }
  for (RagdollPartState &part : rig.parts)
    if (part.role <= ROLE_HEAD) tone(part, w);
}

}  // namespace

void askHang(Rig &rig, uint32_t kind, Act &act, float w, float dt, Vec3 up) {
  switch (kind) {
    case ACT_DANGLE: askDangle(rig, act, w, dt); break;
    case ACT_MANTLE: askMantle(rig, act, w, dt, up); break;
    case ACT_LADDER: askLadder(rig, act, dt, up); break;
    default: break;
  }
}

void poseHang(Rig &rig, Pose pose, Vec3 up) {
  // What it hangs and climbs by is off its feet: its limbs loose, their motors' alone.
  if (pose != Pose::Loose) return;
  const Acts &a = rig.reflexes.acts;
  if (float w = shareOf(a, ACT_DANGLE); w > 0) poseDangle(rig, w);
  if (float w = shareOf(a, ACT_MANTLE); w > 0) poseMantle(rig, a.all[ACT_MANTLE], w, up);
  if (float w = shareOf(a, ACT_LADDER); w > 0) poseLadder(rig, a.all[ACT_LADDER], w, up);
}

void endHang(Rig &rig, uint32_t kind) {
  Hang &h = rig.reflexes.acts.hang;
  if (kind == ACT_DANGLE) h.carried = false;
  if (kind == ACT_MANTLE) givePull(rig);
  if (kind == ACT_LADDER) leaveLadder(rig);
}

}  // namespace trillion
