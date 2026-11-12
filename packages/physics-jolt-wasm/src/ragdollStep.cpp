// The balance's support and its steps (`ragdollStep.h`): the feet's polygon, and a step of the leg
// on the capture point's side to where it catches the body, in a time the pendulum sets.
#include "ragdollScene.h"
#include "ragdollStep.h"

using namespace JPH;

namespace trillion {

namespace {

/// The share of a step its target follows the capture point for; the share over which its foot
/// climbs to a higher landing, or comes down to a lower. The step's reach, time, lift and count are
/// the body's own (`RAGDOLL_TUNING`'s `step`).
constexpr float STEP_RETARGET = 0.6f, STEP_CLIMB = 0.4f;
/// How near the height of the foot it stands on the ground under a sole's far end is the same
/// ground, metres.
constexpr float LEVEL = 0.01f;

/// `ankle`, where a step would put `leg`'s, set on the ground under it: as high over what stands
/// within a drop (`teeter.drop`) of it as the animation holds the ankle over its sole, and its
/// sole over the ground it stands on — a step down a kerb lands on the road, one up it on the
/// kerb —; left where it is over none (`found` false). Where a body fills the place a step up
/// would be looked for from — a wall, a table's top —, the ground is looked for from the ankle's
/// own height, and with a body there too the step goes level, to be stopped by it.
Vec3 onGround(const Rig &rig, const Leg &leg, Vec3 ankle, Vec3 up, bool &found) {
  float drop = rig.tuned[TUNE_TEETER_DROP], over = ankleOver(rig, leg, up);
  // As far over the ground as it stands on its other foot (`Reflexes::clear`).
  float clear = std::max(rig.reflexes.clear, 0.0f), met = castScene(rig, ankle + up * (drop - over), up * (-2 * drop));
  found = met > 0;
  if (found) return ankle + up * (drop * (1 - 2 * met) + clear);
  if (met < 0) return ankle;
  float under = castScene(rig, ankle, up * -(drop + over));
  found = under >= 0;
  return under > 0 ? ankle + up * (over + clear - (drop + over) * under) : ankle;
}

/// Where a step of `leg` would put its ankle to catch `xi`, at the animation's height over the
/// level its feet stand at (`Reflexes::level`): its place under the animated pose, carried from
/// the animation's centre to `xi`, held within its hip's reach (`reached` false: `xi` asks for
/// more).
Vec3 placed(const Rig &rig, const Leg &leg, Vec3 xi, const Pendulum &at, bool &reached) {
  Vec3 ankle = ankleClip(rig, leg), up = at.up;
  Vec3 to = xi + flat(ankle - at.clipCentre, up);
  Vec3 hip = flat(nowAt(rig.parts[leg.thigh], rig.parts[leg.thigh].joint), up), out = to - hip;
  float reach = rig.tuned[TUNE_STEP_REACH] * rig.reflexes.balance * (leg.upper + leg.lower);
  reached = out.Length() <= reach;
  if (!reached) to = hip + out.NormalizedOr(Vec3::sZero()) * reach;
  return to + up * (ankle.Dot(up) + rig.reflexes.level);
}

/// Whether ground level with the foot `leg`'s body stands on is under its sole's far end, `ahead`
/// of its ankle at `ankle` (`soleAhead`): `ankle` is then set on it as `onGround` sets it — the
/// ground a sole stands whole on is its ankle's, one cast answers for both, as many as a step
/// with no teeter makes —; `whole` whether any ground is under that end.
bool onLevel(const Rig &rig, const Leg &leg, Vec3 &ankle, Vec3 ahead, Vec3 up, bool &whole) {
  const Reflexes &r = rig.reflexes;
  const Leg &other = &leg == &r.legs[0] ? r.legs[1] : r.legs[0], &stood = other.planted ? other : leg;
  float drop = rig.tuned[TUNE_TEETER_DROP], over = ankleOver(rig, leg, up);
  float clear = std::max(r.clear, 0.0f), met = castScene(rig, ankle + ahead + up * (drop - over), up * (-2 * drop));
  whole = met >= 0;
  if (met <= 0 || !stood.planted || std::abs(ankle.Dot(up) - over + drop * (1 - 2 * met) + clear - stood.plantLow) > LEVEL) return false;
  ankle += up * (drop * (1 - 2 * met) + clear);
  return true;
}

/// Where a step of `leg` from `from` lands its ankle (`to`, where it would put it: `placed`): kept
/// before a drop's edge (`ragdollEdge.cpp`) — its sole whole on the ground, not its ankle alone:
/// ground is looked for under its far end too (`onLevel`) —, on the ground there (`onGround`);
/// false when no step is left to take before the edge. Drawn back before an edge known first, a
/// step left too short looks for no ground.
bool landing(Rig &rig, const Leg &leg, Vec3 from, const Pendulum &at, Vec3 &to) {
  bool worth = false, found = false, whole = true;
  if (drawnBack(rig, leg, from, to, at.up, worth) && !worth) return false;
  Vec3 ahead = soleAhead(rig, leg, from, to, at.up);
  if (!ahead.IsNearZero() && onLevel(rig, leg, to, ahead, at.up, whole)) return true;
  to = onGround(rig, leg, to, at.up, found);
  if (found && whole) return true;
  if (!pastEdge(rig, leg, from, to, at.up, found ? ahead : Vec3::sZero(), worth)) return true;
  if (worth) to = onGround(rig, leg, to, at.up, found);
  return worth;
}

/// The leg that steps to catch `xi`: on one foot, the one in the air — the foot it stands on stays
/// down —; else the one on its side, else the one farther from it, else the one that did not step
/// last. Its side's leg stepped last in this stumble, the other closes the stance first, where its
/// place by `xi` is on its own side of that foot — no leg crossing the other —: stepped out again,
/// the side's would leave the body on a foot left ever farther behind, past its leg's reach. So a
/// body carried sideways walks, its legs taking turns.
int chooseLeg(const Rig &rig, Vec3 xi, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  if (r.legs[0].down != r.legs[1].down) return r.legs[0].down ? 1 : 0;
  Vec3 right = flat(rig.parts[r.pelvis].nowTurn * r.right, up).NormalizedOr(Vec3::sZero());
  Vec3 a = flat(ankleNow(rig, r.legs[0]), up), b = flat(ankleNow(rig, r.legs[1]), up);
  float lateral = (xi - (a + b) * 0.5f).Dot(right), width = std::abs((b - a).Dot(right));
  if (std::abs(lateral) > 0.25f * width) {
    int side = lateral > 0 ? 1 : 0;
    float half = 0.5f * std::abs((ankleClip(rig, r.legs[1]) - ankleClip(rig, r.legs[0])).Dot(right));
    float past = (xi - (side ? b : a)).Dot(right) * (side ? 1.0f : -1.0f);
    return r.steps > 0 && r.last == side && past < half ? 1 - side : side;
  }
  float da = (xi - a).Length(), db = (xi - b).Length();
  if (std::abs(da - db) < 0.1f * width) return r.last == 0 ? 1 : 0;
  return da > db ? 0 : 1;
}

/// How far about a sole's end the ground under it is proved, across up — the half side of a
/// square —, and how much shorter at each end the proving casts are than the sole's own: a sole's
/// end within half of it of where it was proved, across up and along it, stands on that ground.
constexpr float GROUND_SPAN = 0.01f;

/// Whether one convex piece of a static body — a solid, a triangle of a mesh or a field — stands
/// under every point of the square `GROUND_SPAN` about `end` across `up`, within its sole's cast
/// (`standsOn`) shortened `GROUND_SPAN` at each end: the casts at the square's corners, through
/// static bodies alone, meet that same piece, which then meets every cast from within the square,
/// started up to half a `GROUND_SPAN` higher or lower. Nothing that moves can take it away, a body
/// added only adds to what a cast meets, and what changes what stands still is counted
/// (`World::staticEpoch`).
bool provedGround(const Rig &rig, Vec3 end, Vec3 up, float radius) {
  if (2 * radius <= GROUND_SPAN) return false;
  Vec3 a = up.GetNormalizedPerpendicular() * GROUND_SPAN, b = up.Cross(a);
  Vec3 from = end + up * (radius - GROUND_SPAN), way = up * -(4 * radius - 2 * GROUND_SPAN);
  RayCastResult first;
  for (int k = 0; k < 4; ++k) {
    RayCastResult hit;
    if (!castStatic(rig, from + (k & 1 ? a : -a) + (k & 2 ? b : -b), way, hit)) return false;
    if (k == 0) first = hit;
    else if (hit.mBodyID != first.mBodyID || hit.mSubShapeID2 != first.mSubShapeID2) return false;
  }
  return true;
}

/// Whether end `e` of `leg`'s sole, at `end`, stands on ground proved under it (`Leg::proved`):
/// within half a `GROUND_SPAN` of where it was, across `up` and along it, nothing that stands still
/// changed since; else proved anew where it stands — once: a proof that failed is tried again when
/// the end or what stands still has moved on.
bool onProved(const Rig &rig, const Leg &leg, int e, Vec3 end, Vec3 up, float radius) {
  uint32_t epoch = world().staticEpoch;
  Vec3 moved = end - leg.provedAt[e];
  float along = moved.Dot(up), span = 0.5f * GROUND_SPAN;
  if (leg.provedEpoch[e] == epoch && std::abs(along) <= span && (moved - up * along).LengthSq() <= span * span)
    return leg.proved[e];
  leg.provedEpoch[e] = epoch;
  leg.provedAt[e] = end;
  return leg.proved[e] = provedGround(rig, end, up, radius);
}

}  // namespace

void hullOf(Polygon &poly, Vec3 up) {
  if (poly.n < 3) return;
  Vec3 hull[8], e = up.GetNormalizedPerpendicular();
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
  } while (p != start && h < 8);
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

uint32_t standsOn(const Rig &rig, const Leg &leg, Vec3 up, float *gap) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  // Where its lowest point stood: as planted (`Leg::plantLow`), else as the animation holds it,
  // at the level its feet last stood (`Reflexes::level`).
  float stood = leg.planted ? leg.plantLow : lowest(sole, sole.at, sole.atTurn, up) + rig.reflexes.level;
  // Its capsule's ends now: the lower one, less its radius, is its lowest point.
  Vec3 ends[] = {nowAt(sole, sole.endA), nowAt(sole, sole.endB)};
  float low = std::min(ends[0].Dot(up), ends[1].Dot(up)), reach = 4 * sole.radius;
  if (low - sole.radius - stood >= PLANT_GAP) return 0;
  uint32_t on = 0;
  for (int e = 0; e < 2; ++e) {
    if (ends[e].Dot(up) - low > sole.radius) continue;
    // A planted sole asks only whether ground stands under it: on ground proved there, no cast.
    if (!gap && leg.planted && onProved(rig, leg, e, ends[e], up, sole.radius)) {
      on |= 1u << e;
      continue;
    }
    float met = castScene(rig, ends[e] + up * sole.radius, up * -reach);
    if (met < 0) continue;
    on |= 1u << e;
    if (gap) *gap = std::min(*gap, met * reach - 2 * sole.radius);
  }
  return on;
}

bool canStep(const Rig &rig, Vec3 xi, const Pendulum &at) {
  bool reached;
  static_cast<void>(placed(rig, rig.reflexes.legs[chooseLeg(rig, xi, at.up)], xi, at, reached));
  return reached && (rig.reflexes.acts.drawn || float(rig.reflexes.steps) < rig.tuned[TUNE_STEP_MOST]);
}

bool startStep(Rig &rig, Vec3 xi, const Pendulum &at) {
  Reflexes &r = rig.reflexes;
  // Drawn along (`Acts::drawn`), its steps follow, however many: a stumble's alone are counted.
  if (!r.acts.drawn && float(r.steps) >= rig.tuned[TUNE_STEP_MOST]) return false;
  int k = chooseLeg(rig, xi, at.up);
  Leg &leg = r.legs[k];
  // It leaves from where its ankle is aimed: its plant, else where the step before aimed it — a
  // leg let go of, on its way to hang —, else where it is.
  const RagdollPartState &calf = rig.parts[leg.calf];
  Vec3 aimed = r.aimedLast ? calf.aimBefore + calf.aimBeforeTurn * calf.tip : ankleNow(rig, leg);
  Vec3 from = leg.planted ? leg.ankle : aimed;
  bool reached;
  Vec3 target = placed(rig, leg, xi, at, reached), to = target;
  // No step lands out of reach, nor past a drop's edge: a shorter one before it, or none.
  if (!landing(rig, leg, from, at, to) || !reached) return false;
  r.swing = r.last = k;
  r.swingTime = 0;
  // Drawn back before an edge, it is as much quicker as it is shorter than the step asked.
  float asked = flat(target - from, at.up).Length();
  float went = flat(to - from, at.up).Length(), span = Clamp(rig.tuned[TUNE_STEP_TIME] / at.omega, rig.tuned[TUNE_STEP_SHORTEST], rig.tuned[TUNE_STEP_LONGEST]);
  r.swingSpan = asked > went ? std::max(rig.tuned[TUNE_STEP_SHORTEST], span * went / asked) : span;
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
  float s = (r.swingTime += dt) / r.swingSpan;
  if (s < STEP_RETARGET) {
    bool reached;
    Vec3 to = placed(rig, leg, xi, at, reached);
    if (landing(rig, leg, r.swingFrom, at, to)) r.swingTo = to;
  }
  // Its foot leaves the ground and comes down on it from rest: its lift rises and sets with no
  // speed, as a straight leg's knee could follow no faster.
  float rise = std::sin(JPH_PI * std::min(s, 1.0f)), lift = rig.tuned[TUNE_STEP_LIFT] * (leg.upper + leg.lower) * rise * rise;
  // Up a kerb its foot rises to the landing's height early, down one it comes down late: it
  // crosses the edge above the higher side.
  Vec3 span = r.swingTo - r.swingFrom;
  float climb = span.Dot(at.up), climbed = climb > 0 ? smooth(s / STEP_CLIMB) : smooth((s - (1 - STEP_CLIMB)) / STEP_CLIMB);
  leg.ankle = r.swingFrom + flat(span, at.up) * smooth(s) + at.up * (climb * climbed + lift);
  if (s < 1) return;
  // It stands where its foot came down — one stopped short of its landing is not dragged on to
  // it —, on the ground there: before a kerb it did not climb it stands on the road, not in the
  // air at the kerb's height. Come down on none — past an edge —, it stands on its other foot.
  bool found;
  Vec3 down = onGround(rig, leg, r.swingTo + flat(ankleNow(rig, leg) - r.swingTo, at.up), at.up, found);
  r.swing = -1;
  if (!found) return letGo(leg, ankleNow(rig, leg), r.own);
  plant(rig, leg, down, at.up);
  if (leg.foot >= 0) leg.footTurn = rig.parts[leg.foot].atTurn;
}

}  // namespace trillion
