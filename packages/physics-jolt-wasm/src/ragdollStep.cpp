// The balance's support and its steps (`ragdollStep.h`): the feet's polygon, and a step of the leg
// on the capture point's side to where it catches the body, in a time the pendulum sets.
#include "ragdollArms.h"
#include "ragdollScene.h"
#include "ragdollStep.h"

#include <limits>

using namespace JPH;

namespace trillion {

namespace {

/// The cast that looks for the ground under a sole whose ankle stands at `ankle`, `over` over its
/// lowest point: from a drop (`teeter.drop`) over that point to a drop under it — the share of that
/// span at which it meets the ground (-1: none; 0: a body fills where it starts) —, and that
/// ground's height over the sole's lowest point, `rise` (none met: below any); `ground`, where asked,
/// what it met (`Met`).
float underSole(const Rig &rig, Vec3 ankle, float over, Vec3 up, float &rise, Met *ground = nullptr) {
  float drop = rig.tuned[TUNE_TEETER_DROP], met = castScene(rig, ankle + up * (drop - over), up * (-2 * drop), ground, up);
  rise = met < 0 ? -std::numeric_limits<float>::infinity() : drop * (1 - 2 * met);
  return met;
}

}  // namespace

Vec3 onGround(const Rig &rig, const Leg &leg, Vec3 ankle, Vec3 up, bool &found, Met *ground) {
  // As far over the ground as it stands on its other foot (`Reflexes::clear`).
  float over = ankleOver(rig, leg, up), clear = rig.reflexes.clear, rise;
  float met = underSole(rig, ankle, over, up, rise, ground);
  found = met > 0;
  if (found) return ankle + up * (rise + clear);
  if (met < 0) return ankle;
  float drop = rig.tuned[TUNE_TEETER_DROP], under = castScene(rig, ankle, up * -(drop + over), ground, up);
  found = under >= 0;
  return under > 0 ? ankle + up * (over + clear - (drop + over) * under) : ankle;
}

namespace {

/// Where a step of `leg` would put its ankle to catch `xi`, at the animation's height over the
/// level its feet stand at (`Reflexes::level`): its place under the animated pose — as far from
/// its middle as an act asks (`FeetAsk::place`: in line, a wide base) —, carried from the
/// animation's centre to `xi`, held within its hip's reach (`reached` false: `xi` asks for more).
Vec3 reachOf(const Rig &rig, const Leg &leg, Vec3 xi, const Pendulum &at, bool &reached) {
  Vec3 ankle = ankleClip(rig, leg), up = at.up;
  const Acts &a = rig.reflexes.acts;
  Vec3 to = xi + flat(ankle - at.clipCentre, up) * (a.live.any() ? a.feet.place : 1.0f);
  Vec3 hip = flat(nowAt(rig.parts[leg.thigh], rig.parts[leg.thigh].joint), up), out = to - hip;
  float reach = rig.tuned[TUNE_STEP_REACH] * rig.reflexes.balance * legOf(leg);
  reached = out.Length() <= reach;
  if (!reached) to = hip + out.NormalizedOr(Vec3::sZero()) * reach;
  return to + up * (ankle.Dot(up) + rig.reflexes.level);
}

/// Where a step of `leg` would put its ankle to catch `xi` (`reachOf`): wary of its footing, no
/// farther from its centre of mass than its grip lets a leg lean (`waryLanding`).
Vec3 placed(const Rig &rig, const Leg &leg, Vec3 xi, const Pendulum &at, bool &reached) {
  Vec3 to = reachOf(rig, leg, xi, at, reached);
  return rig.reflexes.wary > 0 ? waryLanding(rig, to, at) : to;
}

/// Whether ground level with the foot `leg`'s body stands on — within `step.sameLevel` of it — is
/// under its sole's far end, `ahead` of its ankle at `ankle` (`soleAhead`): `ankle` is then set on
/// it as `onGround` sets it — the
/// ground a sole stands whole on is its ankle's, one cast answers for both, as many as a step
/// with no teeter makes —; `whole` whether any ground is under that end, and `rise` its height over
/// the sole's lowest point (`underSole`): what a step up reads (`standsUp`).
bool onLevel(const Rig &rig, const Leg &leg, Vec3 &ankle, Vec3 ahead, Vec3 up, bool &whole, float &rise) {
  const Reflexes &r = rig.reflexes;
  const Leg &other = r.legs[1 - legSide(r, leg)], &stood = other.planted ? other : leg;
  float over = ankleOver(rig, leg, up), clear = r.clear, met = underSole(rig, ankle + ahead, over, up, rise);
  whole = met >= 0;
  float level = rig.tuned[TUNE_STEP_SAME_LEVEL];
  if (met <= 0 || !stood.planted || std::abs(ankle.Dot(up) - over + rise + clear - stood.plantLow) > level) return false;
  ankle += up * (rise + clear);
  return true;
}

/// Whether a step of `leg` from `from`, set on the ground at `to` by `onGround` — `level` before,
/// at the level its feet stand at —, stands its sole there (law 14): level ground, a step down, or a
/// step up onto what its sole stands on as high or higher `step.onto` of the way from its ankle to
/// its far end (none as made: whatever its ankle's cast met) — a kerb, a stair, a slope rising —,
/// looked for as its ankle's was: `far`, where the teeter looked at that far end already
/// (`onLevel`), that ground's rise; else one cast, made for a step up alone. A lip or a bar
/// narrower than that is no step up, whatever its ankle's cast met: the step goes on level, to be
/// stopped by it — a foot not looked down at is no foot set on a lip.
bool standsUp(const Rig &rig, const Leg &leg, Vec3 from, Vec3 level, Vec3 to, Vec3 up, const float *far) {
  float rose = (to - level).Dot(up) - rig.reflexes.clear, onto = rig.tuned[TUNE_STEP_ONTO], same = rig.tuned[TUNE_STEP_SAME_LEVEL], rise;
  if (rose <= same || onto <= 0) return true;
  if (far && onto >= 1) rise = *far;
  else {
    Vec3 tip = soleTip(rig, leg, from, to, up) * onto;
    if (tip.IsNearZero()) return true;
    underSole(rig, level + tip, ankleOver(rig, leg, up), up, rise);
  }
  return rise >= rose - same;
}

/// Where a step of `leg` from `from` lands its ankle (`to`, where it would put it: `placed`): kept
/// before a drop's edge (`ragdollEdge.cpp`) — its sole whole on the ground, not its ankle alone:
/// ground is looked for under its far end too (`onLevel`) —, on the ground there (`onGround`), up
/// only onto what its sole stands on (`standsUp`); false when no step is left to take before the
/// edge. Drawn back before an edge known first, a step left too short looks for no ground.
bool landing(Rig &rig, const Leg &leg, Vec3 from, const Pendulum &at, Vec3 &to) {
  bool worth = false, found = false, whole = true;
  if (drawnBack(rig, leg, from, to, at.up, worth) && !worth) return false;
  Vec3 ahead = soleAhead(rig, leg, from, to, at.up);
  // What stands under its sole's far end, as the teeter looked for it: a step up reads it too.
  bool looked = !ahead.IsNearZero();
  float far = 0;
  if (looked && onLevel(rig, leg, to, ahead, at.up, whole, far)) return true;
  Vec3 level = to;
  to = onGround(rig, leg, to, at.up, found);
  if (found && !standsUp(rig, leg, from, level, to, at.up, looked ? &far : nullptr)) to = level + at.up * rig.reflexes.clear;
  if (found && whole) return true;
  if (!pastEdge(rig, leg, from, to, at.up, found ? ahead : Vec3::sZero(), worth)) return true;
  if (worth) to = onGround(rig, leg, to, at.up, found);
  return worth;
}

/// The leg that steps to catch `xi`: on one foot, the one in the air — the foot it stands on stays
/// down —; else the one on its side — `xi` past `step.aside` of its stance's width from its middle
/// —, else the one farther from it, else — the two `step.even` of that width as far — the one that
/// did not step last. Its side's leg stepped last in this stumble, the other closes the stance
/// first, where its place by `xi` is on its own side of that foot — no leg crossing the other —:
/// stepped out again, the side's would leave the body on a foot left ever farther behind, past its
/// leg's reach. So a body carried sideways walks, its legs taking turns.
int chooseLeg(const Rig &rig, Vec3 xi, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  if ((r.legs[0].on != 0) != (r.legs[1].on != 0)) return r.legs[0].on ? 1 : 0;
  Vec3 right = flat(rightNow(rig), up).NormalizedOr(Vec3::sZero());
  Vec3 a = flat(ankleNow(rig, r.legs[0]), up), b = flat(ankleNow(rig, r.legs[1]), up);
  float lateral = (xi - (a + b) * 0.5f).Dot(right), width = std::abs((b - a).Dot(right));
  if (std::abs(lateral) > rig.tuned[TUNE_STEP_ASIDE] * width) {
    int side = lateral > 0 ? 1 : 0;
    float half = 0.5f * std::abs((ankleClip(rig, r.legs[1]) - ankleClip(rig, r.legs[0])).Dot(right));
    float past = (xi - (side ? b : a)).Dot(right) * signOf(side);
    return r.steps > 0 && r.last == side && past < half ? 1 - side : side;
  }
  float da = (xi - a).Length(), db = (xi - b).Length();
  if (std::abs(da - db) < rig.tuned[TUNE_STEP_EVEN] * width) return r.last == 0 ? 1 : 0;
  return da > db ? 0 : 1;
}

/// The leg that steps to catch `xi` (`chooseLeg`), what it stands in holding none it would step
/// with past what it pulls it out with (`FeetAsk::stuck`, law 16: mud): the other then, held by
/// both, -1 — it stays there.
int stepLeg(const Rig &rig, Vec3 xi, Vec3 up) {
  int k = chooseLeg(rig, xi, up);
  const Acts &a = rig.reflexes.acts;
  if (!a.live.any() || !a.feet.stuck[k]) return k;
  return a.feet.stuck[1 - k] ? -1 : 1 - k;
}

/// Whether one convex piece of a static body — a solid, a triangle of a mesh or a field — stands
/// under every point of the square `step.groundSpan` (its half side) about `end` across `up`,
/// within its sole's cast (`standsOn`) shortened that span at each end: the casts at the square's
/// corners, through static bodies alone, meet that same piece, which then meets every cast from
/// within the square, started up to half that span higher or lower. Nothing that moves can take it
/// away, a body added only adds to what a cast meets, and what changes what stands still is counted
/// (`World::staticEpoch`). Proved, that piece is what the sole stands on (`ground`, `metBy`).
bool provedGround(const Rig &rig, Vec3 end, Vec3 up, float radius, Met &ground) {
  float span = rig.tuned[TUNE_STEP_GROUND_SPAN];
  if (2 * radius <= span) return false;
  Vec3 a = up.GetNormalizedPerpendicular() * span, b = up.Cross(a);
  Vec3 from = end + up * (radius - span), way = up * -(4 * radius - 2 * span);
  RayCastResult first;
  for (int k = 0; k < 4; ++k) {
    RayCastResult hit;
    if (!castStatic(rig, from + (k & 1 ? a : -a) + (k & 2 ? b : -b), way, hit)) return false;
    if (k == 0) first = hit;
    else if (hit.mBodyID != first.mBodyID || hit.mSubShapeID2 != first.mSubShapeID2) return false;
  }
  ground = metBy(first, from - a - b + way * first.mFraction, way, up);
  return true;
}

/// Whether a sole's end of `rig` at `end` still stands where it stood, `at`, as the world's static
/// epoch was `epoch`: within half its `step.groundSpan` of it, across `up` and along it, nothing
/// that stands still changed since — what was found under it there is under it still.
bool stillAt(const Rig &rig, Vec3 end, Vec3 at, uint32_t epoch, Vec3 up) {
  Vec3 moved = end - at;
  float along = moved.Dot(up), span = 0.5f * rig.tuned[TUNE_STEP_GROUND_SPAN];
  return epoch == world().staticEpoch && std::abs(along) <= span && (moved - up * along).LengthSq() <= span * span;
}

/// Whether a sole's end of `rig` at `end` stands somewhere new since what was found under it at
/// `at`, the world's static epoch then `epoch` (`stillAt`): `at` and `epoch` are then set to now —
/// what stands there is looked for anew.
bool movedOn(const Rig &rig, Vec3 &at, uint32_t &epoch, Vec3 end, Vec3 up) {
  if (stillAt(rig, end, at, epoch, up)) return false;
  epoch = world().staticEpoch;
  at = end;
  return true;
}

/// The frame of `floor`'s centre of mass now, inverted, into `frame` — a point of the world into
/// the floor's own —: whether the floor is there.
bool floorFrame(BodyID floor, RMat44 &frame) {
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), floor);
  if (!lock.Succeeded()) return false;
  frame = lock.GetBody().GetInverseCenterOfMassTransform();
  return true;
}

/// Whether end `e` of `leg`'s sole, at `end`, stands on ground proved under it (`Leg::proved`):
/// still where it was proved (`stillAt`); else proved anew where it stands, `anew` then set, the
/// piece proved what it stands on (`meetGround`) — once: a proof that failed is tried again when
/// the end or what stands still has moved on.
bool onProved(const Rig &rig, const Leg &leg, int e, Vec3 end, Vec3 up, float radius, bool &anew) {
  if (!movedOn(rig, leg.provedAt[e], leg.provedEpoch[e], end, up)) return leg.proved[e];
  anew = true;
  Met ground;
  leg.proved[e] = provedGround(rig, end, up, radius, ground);
  if (leg.proved[e]) meetGround(rig, leg, ground, up);
  return leg.proved[e];
}

}  // namespace

void hullOf(Polygon &poly, Vec3 up) {
  if (poly.n < 3) return;
  Vec3 hull[Polygon::MOST], e = up.GetNormalizedPerpendicular();
  int h = 0, start = 0;
  for (int i = 1; i < poly.n; ++i)
    if (poly.at[i].Dot(e) < poly.at[start].Dot(e)) start = i;
  int p = start;
  do {
    hull[h++] = poly.at[p];
    int q = (p + 1) % poly.n;
    for (int i = 0; i < poly.n; ++i) {
      float turn = (poly.at[q] - poly.at[p]).Cross(poly.at[i] - poly.at[p]).Dot(up);
      bool farther = turn == 0 && (poly.at[i] - poly.at[p]).LengthSq() > (poly.at[q] - poly.at[p]).LengthSq();
      if (turn < 0 || farther) q = i;
    }
    p = q;
  } while (p != start && h < Polygon::MOST);
  for (int i = 0; i < h; ++i) poly.at[i] = hull[i];
  poly.n = h;
}

float outside(const Polygon &poly, Vec3 p, Vec3 up, Vec3 &nearest) {
  nearest = p;
  if (poly.n == 0) return 1e9f;
  if (poly.n == 1) return (p - (nearest = poly.at[0])).Length();
  // Inside it, it is 0 away: no edge's nearest point is sought.
  bool inside = poly.n >= 3;
  for (int i = 0; inside && i < poly.n; ++i)
    inside = (poly.at[(i + 1) % poly.n] - poly.at[i]).Cross(p - poly.at[i]).Dot(up) >= 0;
  if (inside) return 0.0f;
  float best = 1e18f;
  for (int i = 0; i < (poly.n == 2 ? 1 : poly.n); ++i) {
    Vec3 a = poly.at[i], edge = poly.at[(i + 1) % poly.n] - a;
    float t = Clamp((p - a).Dot(edge) / std::max(edge.LengthSq(), 1e-12f), 0.0f, 1.0f);
    float d = (p - a - edge * t).LengthSq();
    if (d < best) best = d, nearest = a + edge * t;
  }
  return std::sqrt(best);
}

// At each end, its rim's points its radius out — a foot's to either side of its length, a calf's
// round end's every way across up — with ground under them as under the end itself, else the end
// alone (`Polygon::pad` left as it is); cast through the static scene for a sole on static ground
// (`Acts::rims`), through all of it on a floor that moves.
void rimFootprint(Rig &rig, const Leg &leg, uint32_t on, Vec3 up, Polygon &poly) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  Rims &rims = rig.reflexes.acts.rims;
  int s = legSide(rig.reflexes, leg);
  Vec3 ends[] = {nowAt(sole, sole.endA), nowAt(sole, sole.endB)};
  // A foot's rim to either side of its length; a calf's round end, every way across up from the
  // body's right.
  Vec3 across = leg.foot >= 0 ? up.Cross(flat(ends[1] - ends[0], up)) : Vec3::sZero();
  if (across.IsNearZero()) across = flat(rightNow(rig), up);
  if (across.IsNearZero()) across = up.GetNormalizedPerpendicular();
  across = across.Normalized() * sole.radius;
  Vec3 out[] = {-across, across, up.Cross(across), across.Cross(up)};
  int ways = leg.foot >= 0 ? 2 : 4;
  // Found under an end still where it was, on ground that stays — static, or a floor at rest —, a
  // rim stands with no cast; else looked for anew, as `standsOn` looks under the end itself:
  // through the static scene on static ground, through all of it on a floor that moves.
  bool stays = !leg.ground.moves || leg.floorStill;
  for (int e = 0; e < 2; ++e) {
    if (!(on & (1u << e))) continue;
    uint32_t &found = rims.found[s][e];
    if (movedOn(rig, rims.at[s][e], rims.epoch[s][e], ends[e], up) || !stays) {
      found = 0;
      for (int k = 0; k < ways; ++k) {
        Vec3 from = ends[e] + out[k] + up * sole.radius, way = up * (-4 * sole.radius);
        RayCastResult hit;
        if (leg.ground.moves ? castHit(rig, from, way, hit) : castStatic(rig, from, way, hit)) found |= 1u << k;
      }
    }
    for (int k = 0; k < ways; ++k)
      if (found & (1u << k)) poly.at[poly.n++] = flat(ends[e] + out[k], up);
    // Ground under its middle alone: it stands on that point.
    if (!found) poly.at[poly.n++] = flat(ends[e], up);
  }
}

uint32_t standsOn(const Rig &rig, const Leg &leg, Vec3 up, float *gap) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  // Where its lowest point stood: as planted (`Leg::plantLow`), else as the animation holds it,
  // at the level its feet last stood (`Reflexes::level`).
  float stood = leg.planted ? leg.plantLow : lowest(sole, sole.at, sole.atTurn, up) + rig.reflexes.level;
  // Its capsule's ends now: the lower one, less its radius, is its lowest point.
  Vec3 ends[] = {nowAt(sole, sole.endA), nowAt(sole, sole.endB)};
  float low = std::min(ends[0].Dot(up), ends[1].Dot(up)), reach = 4 * sole.radius;
  if (low - sole.radius - stood >= rig.tuned[TUNE_BODY_TOUCH_GAP]) return 0;
  // A planted sole asks only whether ground stands under it; coming down — `gap` asked —, or a
  // planted end looked for anew, what the last end its cast met stands on is what it stands on.
  bool planted = !gap && leg.planted, anew = gap != nullptr, moves = planted && leg.ground.moves;
  // On a floor that moves — the static ground under it no ground of its —, its ends are read in
  // that floor's own frame: one still where it was cast for on it stands as it was found, however
  // the floor goes; one moved on it is cast for, and what it finds kept (`Leg::proved`).
  RMat44 toFloor;
  bool held = moves && floorFrame(leg.ground.body, toFloor);
  Vec3 floorUp = held ? toFloor.Multiply3x3(up) : up;
  uint32_t on = 0;
  RayCastResult met;
  int last = -1;
  for (int e = 0; e < 2; ++e) {
    if (ends[e].Dot(up) - low > sole.radius) continue;
    // On ground proved there, no cast.
    if (planted && !moves && onProved(rig, leg, e, ends[e], up, sole.radius, anew)) {
      on |= 1u << e;
      continue;
    }
    if (held && !movedOn(rig, leg.provedAt[e], leg.provedEpoch[e], Vec3(toFloor * RVec3(ends[e])), floorUp)) {
      if (leg.proved[e]) on |= 1u << e;
      continue;
    }
    RayCastResult hit;
    bool hits = castHit(rig, ends[e] + up * sole.radius, up * -reach, hit);
    if (moves) leg.proved[e] = hits;
    anew = anew || moves;
    if (!hits) continue;
    on |= 1u << e;
    met = hit;
    last = e;
    if (gap) *gap = std::min(*gap, hit.mFraction * reach - 2 * sole.radius);
  }
  if (last >= 0 && anew) meetGround(rig, leg, metBy(met, ends[last] + up * (sole.radius - reach * met.mFraction), up * -reach, up), up);
  return on;
}

bool groundUnder(const Rig &rig, const Leg &leg, Vec3 up, float under, Met *ground) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  Vec3 a = nowAt(sole, sole.endA), b = nowAt(sole, sole.endB), low = a.Dot(up) < b.Dot(up) ? a : b;
  return low.Dot(up) - sole.radius < under && castScene(rig, low, up * -(sole.radius + rig.tuned[TUNE_BODY_TOUCH_GAP]), ground, up) >= 0;
}

bool soleOnGround(const Rig &rig, Vec3 up, float under, bool gives) {
  for (const Leg &leg : rig.reflexes.legs) {
    Met met;
    if (leg.calf >= 0 && groundUnder(rig, leg, up, under, gives ? &met : nullptr) && (!gives || met.gives)) return true;
  }
  return false;
}

bool canStep(const Rig &rig, Vec3 xi, const Pendulum &at) {
  int k = stepLeg(rig, xi, at.up);
  if (k < 0) return false;
  bool reached;
  static_cast<void>(reachOf(rig, rig.reflexes.legs[k], xi, at, reached));
  return reached && (rig.reflexes.acts.drawn || float(rig.reflexes.steps) < rig.tuned[TUNE_STEP_MOST]);
}

bool startStep(Rig &rig, Vec3 xi, const Pendulum &at) {
  Reflexes &r = rig.reflexes;
  // Drawn along (`Acts::drawn`), its steps follow, however many: a stumble's alone are counted.
  if (!r.acts.drawn && float(r.steps) >= rig.tuned[TUNE_STEP_MOST]) return false;
  // A leg what it stands in holds past what it pulls it out with — mud — steps not (law 16): the
  // other steps; held by both, none.
  int k = stepLeg(rig, xi, at.up);
  if (k < 0) return false;
  Leg &leg = r.legs[k];
  // It leaves from where its ankle is aimed: its plant, else where the step before aimed it — a
  // leg let go of, on its way to hang —, else where it is.
  const RagdollPartState &calf = rig.parts[leg.calf];
  Vec3 aimed = r.aimedLast ? aimedBefore(calf, calf.tip) : ankleNow(rig, leg);
  Vec3 from = leg.planted ? leg.ankle : aimed;
  bool reached;
  Vec3 target = placed(rig, leg, xi, at, reached), to = target;
  // No step lands out of reach, nor past a drop's edge: a shorter one before it, or none.
  if (!landing(rig, leg, from, at, to) || !reached) return false;
  r.swing = r.last = k;
  r.swingTime = 0;
  // Drawn back before an edge, it is as much quicker as it is shorter than the step asked; as many
  // times as long as an act asks (`FeetAsk::stepTime`: a slow gait, a limp).
  float asked = flat(target - from, at.up).Length();
  float went = flat(to - from, at.up).Length(), span = Clamp(rig.tuned[TUNE_STEP_TIME] / at.omega, rig.tuned[TUNE_STEP_SHORTEST], rig.tuned[TUNE_STEP_LONGEST]);
  r.swingSpan = (asked > went ? std::max(rig.tuned[TUNE_STEP_SHORTEST], span * went / asked) : span) * (r.acts.live.any() ? r.acts.feet.stepTime[k] : 1.0f);
  // The step that answers a foot caught is quick, its foot lifted high (law 14); wary of its
  // footing, its steps are quicker and its feet lower.
  r.swingKind = r.tripped ? Swing::Recovery : Swing::Step;
  r.swingLift = r.tripped ? rig.tuned[TUNE_TRIP_LIFT] : 1.0f;
  if (r.tripped) r.swingSpan *= rig.tuned[TUNE_TRIP_QUICK];
  if (r.wary > 0) {
    r.swingSpan *= 1 + (rig.tuned[TUNE_SLIP_QUICK] - 1) * r.wary;
    r.swingLift *= 1 + (rig.tuned[TUNE_SLIP_LIFT] - 1) * r.wary;
  }
  r.tripped = r.felt = false;
  r.swingFrom = from;
  r.swingTo = to;
  leg.planted = false;
  ++r.steps;
  r.bits |= RAGDOLL_STATUS_STUMBLING;
  return true;
}

void swingStep(Rig &rig, Vec3 xi, const Pendulum &at, float dt) {
  Reflexes &r = rig.reflexes;
  Leg &leg = r.legs[r.swing];
  // Held back by what stands in its way, its foot is caught: it comes down where it was stopped
  // (`ragdollGround.cpp`), and is aimed nowhere else — felt for once a swing.
  if (!r.felt && r.swingKind != Swing::Lowered) catchSwing(rig, leg, at);
  float s = (r.swingTime += dt) / r.swingSpan, climbs = rig.tuned[TUNE_STEP_CLIMB];
  // Its target follows the capture point for the first `step.retarget` of the step.
  if (s < rig.tuned[TUNE_STEP_RETARGET] && r.swingKind != Swing::Lowered) {
    bool reached;
    Vec3 to = placed(rig, leg, xi, at, reached);
    if (landing(rig, leg, r.swingFrom, at, to)) r.swingTo = to;
  }
  // Its foot leaves the ground and comes down on it from rest: its lift rises and sets with no
  // speed, as a straight leg's knee could follow no faster; as many times as high as an act asks
  // (`FeetAsk::stepLift`: dragged feet), and as its swing does (`Reflexes::swingLift`). The step
  // that answers a catch rises over its first `step.climb` and comes down over its last, as a step
  // up a kerb and down again: high early, over what caught the other foot.
  float rise = std::sin(JPH_PI * std::min(s, 1.0f));
  float lift = rig.tuned[TUNE_STEP_LIFT] * (r.acts.live.any() ? r.acts.feet.stepLift : 1.0f) * legOf(leg);
  if (r.swingKind == Swing::Recovery) lift *= smooth(s / climbs) - smooth((s - (1 - climbs)) / climbs);
  else lift = lift * rise * rise;
  lift *= r.swingLift;
  // Up a kerb its foot rises to the landing's height early, over its first `step.climb`, down one
  // it comes down late: it crosses the edge above the higher side. The step that answers a catch
  // lifts its foot before it carries it on, from half its rise: what caught the other may stand at
  // its toes.
  Vec3 span = r.swingTo - r.swingFrom;
  float climb = span.Dot(at.up), climbed = climb > 0 ? smooth(s / climbs) : smooth((s - (1 - climbs)) / climbs);
  float on = r.swingKind == Swing::Recovery ? smooth((s - 0.5f * climbs) / (1 - 0.5f * climbs)) : smooth(s);
  leg.ankle = r.swingFrom + flat(span, at.up) * on + at.up * (climb * climbed + lift);
  if (s < 1) return;
  // It stands where its foot came down — one stopped short of its landing is not dragged on to
  // it —, on the ground there: before a kerb it did not climb it stands on the road, not in the
  // air at the kerb's height. Come down on none — past an edge —, it stands on its other foot.
  // What it came down on is what it stands on (`meetGround`).
  bool found;
  Met ground;
  Vec3 down = onGround(rig, leg, r.swingTo + flat(ankleNow(rig, leg) - r.swingTo, at.up), at.up, found, &ground);
  r.swing = -1;
  if (!found) return letGo(leg, ankleNow(rig, leg), r.own);
  plant(rig, leg, down, at.up);
  meetGround(rig, leg, ground, at.up);
  if (leg.foot >= 0) leg.footTurn = rig.parts[leg.foot].atTurn;
  // What its new ground asks of the step, read at once (`plantFeet` reads it anew at the next).
  r.afoot |= afootOf(rig, leg);
  if (!leg.ground.body.IsInvalid()) r.holds = std::min(r.holds, r.soleHolds[legSide(r, leg)]);
}

}  // namespace trillion
