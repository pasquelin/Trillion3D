// Teeter (`ragdollReflexes.h`, control law 7): a step that would land past a drop finds the drop's
// edge, lands before it or is not taken, and the body holds back on the feet it has, leaning away.
#include "ragdollScene.h"
#include "ragdollStep.h"

using namespace JPH;

namespace trillion {

namespace {

/// Casts of the bisection that finds an edge along a line: it is known to the line's length / 2ⁿ —
/// a step's line of 0.7 m to 3 mm —, and the way out over it, across two such lines
/// `teeter.aside` of a leg apart (`findEdge`), to that over their distance. Bisected in 5, a line
/// was known to 2.2 cm: a straight edge's way out read 0.076 rad off it, its line 1.1 cm past it
/// at the other foot, and a step held back there set its toes past it. Cast as an edge is found —
/// a step's landing over no ground with none known (`pastEdge`) —, not at every step of the world:
/// known, it stays till the body stands steady, has come back behind it or falls (`endTeeter`);
/// 3 casts more a line, 6 an edge, paid once for it.
constexpr int EDGE_PROBES = 8;

/// Whether ground stands within `drop` under a sole at `at`, or above it (a step up).
bool grounded(const Rig &rig, Vec3 at, Vec3 up, float drop) { return castScene(rig, at + up * drop, up * (-2 * drop)) >= 0; }

/// The last grounded point from `from`, grounded, toward `to`, not grounded.
Vec3 edgeAlong(const Rig &rig, Vec3 from, Vec3 to, Vec3 up, float drop) {
  for (int k = 0; k < EDGE_PROBES; ++k) {
    Vec3 middle = (from + to) * 0.5f;
    (grounded(rig, middle, up, drop) ? from : to) = middle;
  }
  return from;
}

/// Finds the edge between `from`, grounded, and `to`, not: a point of it and the way out over it —
/// across the edge's own line where a second line finds it too: beside the step, `teeter.aside` of
/// a leg, its start on the ground and its end over the drop; else the line to `to` from as far
/// behind `from` (from `from` where that is over the drop) turned `teeter.turn` either way, its end
/// over the drop — a step along the edge crosses it aslant, and no line beside it may —, else along
/// the step.
void findEdge(Rig &rig, Vec3 from, Vec3 to, Vec3 up, float drop, float leg) {
  Reflexes &r = rig.reflexes;
  Vec3 step = to - from, along = flat(step, up).NormalizedOr(Vec3::sZero());
  float apart = rig.tuned[TUNE_TEETER_ASIDE] * leg, turned = rig.tuned[TUNE_TEETER_TURN];
  Vec3 aside = up.Cross(along) * apart;
  r.edge = edgeAlong(rig, from, to, up, drop);
  r.edgeOut = along;
  r.edged = true;
  Vec3 start = from + aside, end = to + aside;
  if (!grounded(rig, start, up, drop) || grounded(rig, end, up, drop)) {
    // Turned about a point as far behind its start, on the ground: the two lines cross the edge far
    // enough apart for its way, whatever the bisection leaves of each point.
    start = from - along * apart;
    if (!grounded(rig, start, up, drop)) start = from;
    end = start + Quat::sRotation(up, turned) * (to - start);
    if (grounded(rig, end, up, drop)) end = start + Quat::sRotation(up, -turned) * (to - start);
    if (grounded(rig, end, up, drop)) return;
  }
  Vec3 out = flat(edgeAlong(rig, start, end, up, drop) - r.edge, up).Cross(up).NormalizedOr(along);
  r.edgeOut = out.Dot(along) < 0 ? -out : out;
}

}  // namespace

float soleReach(const Rig &rig, const Leg &leg, Vec3 way, Vec3 up) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  Vec3 ankle = ankleClip(rig, leg);
  float a = flat(clipAt(sole, sole.endA) - ankle, up).Dot(way), b = flat(clipAt(sole, sole.endB) - ankle, up).Dot(way);
  return std::max({a, b, 0.0f}) + sole.radius;
}

bool drawnBack(Rig &rig, const Leg &leg, Vec3 from, Vec3 &landing, Vec3 up, bool &worth) {
  Reflexes &r = rig.reflexes;
  if (r.teeter <= 0 || !r.edged) return false;
  // How far its sole would stand past the edge known: it is kept whole before it.
  float past = flat(landing - r.edge, up).Dot(r.edgeOut) + soleReach(rig, leg, r.edgeOut, up);
  if (past <= 0) return false;
  landing -= r.edgeOut * past;
  r.bits |= RAGDOLL_STATUS_TEETERING;
  // Worth taking while it still goes somewhere — `teeter.least` of a leg, along the edge as well as
  // toward it —, or sets a foot in the air down.
  worth = !leg.on || flat(landing - from, up).Length() > rig.tuned[TUNE_TEETER_LEAST] * legOf(leg);
  return true;
}

Vec3 soleTip(const Rig &rig, const Leg &leg, Vec3 from, Vec3 landing, Vec3 up) {
  Vec3 way = flat(landing - from, up).NormalizedOr(Vec3::sZero());
  return way * soleReach(rig, leg, way, up);
}

Vec3 soleAhead(const Rig &rig, const Leg &leg, Vec3 from, Vec3 landing, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  if (r.teeter <= 0 || r.edged) return Vec3::sZero();
  return soleTip(rig, leg, from, landing, up);
}

bool pastEdge(Rig &rig, const Leg &leg, Vec3 from, Vec3 &landing, Vec3 up, Vec3 ahead, bool &worth) {
  Reflexes &r = rig.reflexes;
  worth = false;
  if (r.teeter <= 0) return false;
  float drop = rig.tuned[TUNE_TEETER_DROP];
  bool landed = !ahead.IsNearZero();
  // Ground is looked for under the soles, as a landing's is (`onGround`): under the ankle's, or
  // — that one landed — under its sole's far end.
  Vec3 sole = up * ankleOver(rig, leg, up), far = landing + ahead;
  // A foot over the drop finds the edge from the one the body stands on; a body over it has no
  // edge to stop at, a step in place no line to find one along.
  const Leg &other = r.legs[1 - legSide(r, leg)];
  bool over = !grounded(rig, from - sole, up, drop);
  if (over && !other.planted) return !landed;
  Vec3 origin = over ? other.ankle : from;
  if (flat(far - origin, up).IsNearZero(1e-8f)) return !landed;
  findEdge(rig, origin - sole, far - sole, up, drop, legOf(leg));
  // A sole the edge found leaves whole on the ground lands where it was put.
  if (!drawnBack(rig, leg, from, landing, up, worth) && landed) return false;
  r.bits |= RAGDOLL_STATUS_TEETERING;
  return true;
}

Vec3 teeterLean(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  if (!(r.bits & RAGDOLL_STATUS_TEETERING)) return Vec3::sZero();
  return r.edgeOut * (-rig.tuned[TUNE_TEETER_LEAN] * r.teeter);
}

bool teeterHolds(const Rig &rig, float out) {
  const Reflexes &r = rig.reflexes;
  return (r.bits & RAGDOLL_STATUS_TEETERING) && out < rig.tuned[TUNE_TEETER_REACH] * r.teeter;
}

void endTeeter(Rig &rig) {
  rig.reflexes.edged = false;
  rig.reflexes.backed = 0;
  rig.reflexes.bits &= ~uint32_t(RAGDOLL_STATUS_TEETERING);
}

}  // namespace trillion
