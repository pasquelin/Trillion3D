// The balance's support and its steps (`ragdollStep.h`): the feet's polygon, and a step of the leg
// on the capture point's side to where it catches the body, in a time the pendulum sets.
#include "ragdollStep.h"

using namespace JPH;

namespace trillion {

namespace {

/// The longest step from the hip at balance 1, in leg lengths; a step's time in pendulum times
/// (1/ω) and its bounds, seconds; its lift, in leg lengths; the share of it its target follows the
/// capture point for; the steps in a row before the balance gives up.
constexpr float STEP_REACH = 0.8f, STEP_TIME = 0.9f, STEP_SHORTEST = 0.2f, STEP_LONGEST = 0.45f;
constexpr float STEP_LIFT = 0.08f, STEP_RETARGET = 0.6f;
constexpr int MAX_STEPS = 4;

/// Where a step of `leg` lands its ankle to catch `xi`: its place under the animated pose, carried
/// from the animation's centre to `xi`, at the animation's height; held within its hip's reach.
Vec3 landing(const Rig &rig, const Leg &leg, Vec3 xi, const Pendulum &at, bool &reached) {
  Vec3 ankle = ankleClip(rig, leg), up = at.up;
  Vec3 to = xi + flat(ankle - at.clipCentre, up);
  Vec3 hip = flat(nowAt(rig.parts[leg.thigh], rig.parts[leg.thigh].joint), up), out = to - hip;
  float reach = STEP_REACH * rig.reflexes.balance * (leg.upper + leg.lower);
  reached = out.Length() <= reach;
  if (!reached) to = hip + out.NormalizedOr(Vec3::sZero()) * reach;
  return to + up * ankle.Dot(up);
}

/// The leg that steps to catch `xi`: the one on its side, else the one farther from it, else the
/// one that did not step last.
int chooseLeg(const Rig &rig, Vec3 xi, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  Vec3 right = flat(rig.parts[r.pelvis].nowTurn * r.right, up).NormalizedOr(Vec3::sZero());
  Vec3 a = flat(ankleNow(rig, r.legs[0]), up), b = flat(ankleNow(rig, r.legs[1]), up);
  float lateral = (xi - (a + b) * 0.5f).Dot(right), width = std::abs((b - a).Dot(right));
  if (std::abs(lateral) > 0.25f * width) return lateral > 0 ? 1 : 0;
  float da = (xi - a).Length(), db = (xi - b).Length();
  if (std::abs(da - db) < 0.1f * width) return r.last == 0 ? 1 : 0;
  return da > db ? 0 : 1;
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
  bool inside = poly.n >= 3;
  float best = 1e9f;
  for (int i = 0; i < (poly.n == 2 ? 1 : poly.n); ++i) {
    Vec3 a = poly.at[i], edge = poly.at[(i + 1) % poly.n] - a;
    inside = inside && edge.Cross(p - a).Dot(up) >= 0;
    float t = Clamp((p - a).Dot(edge) / std::max(edge.LengthSq(), 1e-12f), 0.0f, 1.0f);
    float d = (p - a - edge * t).Length();
    if (d < best) best = d, nearest = a + edge * t;
  }
  if (inside) return (nearest = p, 0.0f);
  return best;
}

bool startStep(Rig &rig, Vec3 xi, const Pendulum &at) {
  Reflexes &r = rig.reflexes;
  if (r.steps >= MAX_STEPS) return false;
  int k = chooseLeg(rig, xi, at.up);
  bool reached;
  Vec3 to = landing(rig, r.legs[k], xi, at, reached);
  if (!reached) return false;
  r.swing = r.last = k;
  r.swingTime = 0;
  r.swingSpan = Clamp(STEP_TIME / at.omega, STEP_SHORTEST, STEP_LONGEST);
  r.swingFrom = ankleNow(rig, r.legs[k]);
  r.swingTo = to;
  r.legs[k].planted = false;
  ++r.steps;
  r.bits |= RAGDOLL_STATUS_STUMBLING;
  return true;
}

Vec3 swingStep(Rig &rig, Vec3 xi, const Pendulum &at, float dt) {
  Reflexes &r = rig.reflexes;
  Leg &leg = r.legs[r.swing];
  float s = (r.swingTime += dt) / r.swingSpan;
  bool reached;
  if (s < STEP_RETARGET) r.swingTo = landing(rig, leg, xi, at, reached);
  float lift = STEP_LIFT * (leg.upper + leg.lower) * std::sin(JPH_PI * std::min(s, 1.0f));
  Vec3 ankle = r.swingFrom + (r.swingTo - r.swingFrom) * smooth(s) + at.up * lift;
  if (s >= 1) {
    leg.planted = true;
    leg.ankle = r.swingTo;
    if (leg.foot >= 0) leg.footTurn = rig.parts[leg.foot].atTurn;
    r.swing = -1;
  }
  return ankle;
}

}  // namespace trillion
