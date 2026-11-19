// Crawling on its front (`ragdollActs.h`, law 14): `act('crawl')`, a wounded body along the ground
// its way, turned onto its front first (`turnOver`, `ragdollRise.cpp`); then stroke after stroke,
// each `crawl.cadence` long, one arm reaches ahead and pulls back under its shoulder as the other
// side's knee is drawn up beside it and pushes back — its muscles alone, no stronger than
// `crawl.strength` of its weight on each bone, through what its hands and knees press on the ground
// while its belly slides on it: no hold, no push of its own. A limb an injury spares (`Acts::arm`,
// `Acts::leg`) is not posed: it drags. Word layouts:
// `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "ragdollArms.h"
#include "ragdollStep.h"

using namespace JPH;

namespace trillion {

namespace {

/// A crawl's stages (`stageOf`): turning onto its front; on it, stroke after stroke from the act's
/// time it came to lie so.
enum Stage : int { TURNING, CRAWLING };

/// Arm `s` at `u` of its stroke, its way `way` across `up`, the ground at `ground`: for
/// `crawl.reaching` of it reaching ahead of its shoulder `crawl.reach` of its length, its hand coming
/// down onto the ground there; then pulling it back to under its shoulder, pressed onto the ground —
/// its hand held there by what it presses draws its trunk on —, its joints at `w` of what bears
/// `crawl.strength` of its weight on its bones.
void strokeArm(Rig &rig, int s, float u, Vec3 way, float ground, float w, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  if (!armFree(rig, s)) return;
  const Arm &arm = r.arms[s];
  const RagdollPartState &end = rig.parts[endOf(arm)];
  bool reaching = u < rig.tuned[TUNE_CRAWL_REACHING];
  Vec3 shoulder = shoulderOf(rig, arm, Pose::Loose), ahead = reaching ? way * (rig.tuned[TUNE_CRAWL_REACH] * armReach(arm)) : Vec3::sZero();
  // Reaching, its hand just over the ground; pulling, pressed into it by its radius.
  Vec3 goal = flat(shoulder + ahead, up) + up * (ground + (reaching ? end.radius : -end.radius)), pole = rightNow(rig) * signOf(s) + up;
  // Its hand's tip there, the wrist short of it by the hand (`wristFor`), not the wrist itself; pulled
  // back nearer its shoulder than its elbow folds, along the ground out to the fold, never deeper.
  armTo(rig, arm, wristFor(arm, shoulder, goal, pole, 0, up), pole, Pose::Loose, rig.tuned[TUNE_AIM_FARTHEST]);
  bearArm(rig, arm, rig.tuned[TUNE_CRAWL_STRENGTH], w);
}

/// Leg `s` at `u` of its stroke: its knee drawn up beside it as its arm reaches — its hip folded up
/// to `crawl.knee` and turned out `crawl.out` about its pelvis's front, its knee folded as far as its
/// hip —, then pushed back straight as the arm pulls, its joints at `w` of what bears
/// `crawl.strength` of its weight on its bones.
void strokeLeg(Rig &rig, int s, float u, float w) {
  const Reflexes &r = rig.reflexes;
  if (r.acts.leg[s] <= rig.tuned[TUNE_INJURED_SPARED]) return;
  const Leg &leg = r.legs[s];
  float reaching = rig.tuned[TUNE_CRAWL_REACHING];
  float drawn = (u < reaching ? smooth(u / reaching) : 1 - smooth((u - reaching) / (1 - reaching))) * w;
  float knee = rig.tuned[TUNE_CRAWL_KNEE] * drawn;
  foldLeg(rig, leg, knee, knee);
  // Out to its own side: about the front, a left thigh turns out by a positive angle.
  bendLoose(rig, rig.parts[leg.thigh], frontAs(rig, Pose::Loose), -signOf(s) * rig.tuned[TUNE_CRAWL_OUT] * drawn);
  bearOn(rig, leg, rig.tuned[TUNE_CRAWL_STRENGTH], w);
}

}  // namespace

void askCrawl(Rig &rig, Act &act, float w, Vec3 up) {
  bool moves = act.time > 0 && w > 0 && movesLying(rig, act);
  if (moves) stirLying(rig);
  // Its strokes' clock starts once it lies on its front.
  if (!moves || !prone(rig, up)) toStage(act, TURNING);
  else if (stageOf(act) != CRAWLING) toStage(act, CRAWLING);
}

void poseCrawl(Rig &rig, const Act &act, float w, Vec3 up) {
  if (!movesLying(rig, act)) return;
  Vec3 way = wayOf(rig, act, rig.reflexes.own, up);
  if (way.IsNearZero()) return;
  // On its back or its side, it turns over onto its front first, toward the side it lies lower on.
  if (stageOf(act) != CRAWLING) return turnOver(rig, lowerSide(rig, up), w, up);
  // Head first, its hands reach between where its head lies and its way: it turns toward a way
  // aside as it goes, and crawls on head first along one behind it.
  Vec3 ahead = headWay(rig, up);
  way = (ahead + way).NormalizedOr(ahead);
  float strokes = sinceStage(act) / rig.tuned[TUNE_CRAWL_CADENCE], ground = groundLain(rig, up);
  int stroke = int(strokes), k = stroke % 2;
  float u = strokes - float(stroke);
  holdTrunk(rig, w);
  strokeArm(rig, k, u, way, ground, w, up);
  strokeLeg(rig, 1 - k, u, w);
}

}  // namespace trillion
