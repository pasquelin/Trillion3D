// The balance and its steps (`ragdollReflexes.h`, control law 1): the linear inverted pendulum
// over the support polygon of the planted feet, its centre of pressure set from the capture point,
// the pose held about the centre of mass, the legs reaching their ankles, a step when the capture
// point leaves the feet, the fall when no step catches it.
#include "ragdollShared.h"

#include <Jolt/Physics/Body/BodyInterface.h>

using namespace JPH;

namespace trillion {

namespace {

/// How far past the padded feet the hips move the centre of pressure at balance 1, metres, and how
/// far they bend the trunk then, radians.
constexpr float HIP_REACH = 0.04f, HIP_BEND = 0.5f;
/// How far past the hips' reach the capture point goes before a step, metres.
constexpr float STEP_SLACK = 0.01f;
/// The longest step from the hip at balance 1, in leg lengths; a step's time in pendulum times
/// (1/ω) and its bounds, seconds; its lift, in leg lengths; the share of it its target follows the
/// capture point for; the steps in a row before the balance gives up.
constexpr float STEP_REACH = 0.8f, STEP_TIME = 0.9f, STEP_SHORTEST = 0.2f, STEP_LONGEST = 0.45f;
constexpr float STEP_LIFT = 0.08f, STEP_RETARGET = 0.6f;
constexpr int MAX_STEPS = 4;
/// How far above the animation's height a sole still touches the ground, metres; seconds with no
/// sole down before the balance is lost.
constexpr float PLANT_GAP = 0.03f, UNSUPPORTED_TIME = 0.15f;
/// The trunk's tilt from the animation's past which the balance is lost (cos 60°); the pelvis's
/// drop, in leg lengths, past which it is.
constexpr float TILT_LOST = 0.5f, DROP_LOST = 0.35f;
/// Standing steady: slower than this, m/s, for this long, s: the stagger is over.
constexpr float STEADY_SPEED = 0.15f, STEADY_TIME = 0.5f;
/// The swinging leg's hold, a multiple of the page's: it carries its foot through the step.
constexpr float SWING_HOLD = 2.0f;

/// A convex polygon across up: its corners, flat, counter-clockwise about up; its rounding.
struct Polygon {
  Vec3 at[8];
  int n = 0;
  float pad = 0;
};

/// `poly`'s corners reduced to their convex hull, counter-clockwise about `up` (gift wrapping:
/// a few points).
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

/// How far the flat point `p` lies outside `poly` (0 inside), and its nearest point of it.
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

/// The part a leg stands on: its foot, else its calf.
int soleOf(const Leg &leg) { return leg.foot >= 0 ? leg.foot : leg.calf; }

/// The lowest point along `up` of `part` placed at `position`, `turn`: its capsule's lower end
/// less its radius.
float lowest(const RagdollPartState &part, Vec3 position, Quat turn, Vec3 up) {
  return std::min((position + turn * part.endA).Dot(up), (position + turn * part.endB).Dot(up)) - part.radius;
}

/// Whether `leg`'s sole touches the ground: within `PLANT_GAP` of the animation's height.
bool touches(const Rig &rig, const Leg &leg, Vec3 up) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  return lowest(sole, sole.now, sole.nowTurn, up) - lowest(sole, sole.at, sole.atTurn, up) < PLANT_GAP;
}

/// Adds `leg`'s footprint to `poly`: its sole's capsule ends within its radius of the lower one.
void footprint(const Rig &rig, const Leg &leg, Vec3 up, Polygon &poly) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  Vec3 a = nowAt(sole, sole.endA), b = nowAt(sole, sole.endB);
  float low = std::min(a.Dot(up), b.Dot(up));
  for (Vec3 end : {a, b})
    if (end.Dot(up) - low <= sole.radius) poly.at[poly.n++] = flat(end, up);
  poly.pad = std::max(poly.pad, sole.radius);
}

/// The ankle of `leg`: its calf's far end, now and where the animation holds it.
Vec3 ankleNow(const Rig &rig, const Leg &leg) { return nowAt(rig.parts[leg.calf], rig.parts[leg.calf].tip); }
Vec3 ankleClip(const Rig &rig, const Leg &leg) { return clipAt(rig.parts[leg.calf], rig.parts[leg.calf].tip); }

/// The leg of part `i`: 0 left, 1 right, -1 none.
int legOf(const Reflexes &r, int i) {
  for (int s = 0; s < 2; ++s)
    if (i == r.legs[s].thigh || i == r.legs[s].calf || i == r.legs[s].foot) return s;
  return -1;
}

/// Whether part `i` stays where its leg stands: the sole of a planted leg.
bool fixedPart(const Reflexes &r, int i) {
  for (const Leg &leg : r.legs)
    if (leg.planted && i == soleOf(leg)) return true;
  return false;
}

/// What a step reads: the centre of mass and the animation's, across up; the pendulum's rate.
struct Pendulum {
  Vec3 up, centre, clipCentre;
  float omega;
};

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

/// Starts a step to catch `xi`; false when none can: too far, or too many in a row.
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

/// The swinging ankle's aim at this step, the step moved on by `dt`, its target following `xi`
/// early on; landed, the leg is planted there.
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

/// The pelvis's drop that lets each planted leg reach its ankle from its hip; past a leg's length
/// across up, a drop that loses the balance.
float dropToReach(const Rig &rig, Vec3 up) {
  float drop = 0;
  for (const Leg &leg : rig.reflexes.legs) {
    if (!leg.planted) continue;
    const RagdollPartState &thigh = rig.parts[leg.thigh];
    Vec3 rise = aimedAt(rig.parts[thigh.parent], thigh.onParent) - leg.ankle;
    float length = 0.999f * (leg.upper + leg.lower), across = flat(rise, up).Length();
    if (across >= length) return 1e9f;
    drop = std::max(drop, rise.Dot(up) - std::sqrt(length * length - across * across));
  }
  return drop;
}

/// Aims `leg` from its hip, aimed with its parent, to `goal`, its knee bending as the animation's
/// (or forward when the animation's leg is straight); its foot turned `footTurn`.
void aimLeg(Rig &rig, const Leg &leg, Vec3 goal, Quat footTurn, Vec3 front) {
  RagdollPartState &thigh = rig.parts[leg.thigh], &calf = rig.parts[leg.calf];
  Vec3 hip = aimedAt(rig.parts[thigh.parent], thigh.onParent);
  Vec3 clipHip = clipAt(thigh, thigh.joint), clipKnee = clipAt(thigh, thigh.tip), line = ankleClip(rig, leg) - clipHip;
  Vec3 bent = clipKnee - clipHip - line * ((clipKnee - clipHip).Dot(line) / std::max(line.LengthSq(), 1e-8f));
  Vec3 pole = bent.Length() > 0.01f * (leg.upper + leg.lower) ? bent : front;
  Vec3 knee = middleJoint(hip, goal, leg.upper, leg.lower, pole);
  aimAt(thigh, hip, pointed(thigh, thigh.atTurn, knee - hip));
  aimAt(calf, knee, pointed(calf, calf.atTurn, goal - knee));
  if (leg.foot >= 0) aimAt(rig.parts[leg.foot], goal, footTurn);
}

/// The stance's aims: the animated pose held about the centre of mass — moved across up by
/// `shift`, the trunk bent by `bend` about the pelvis, lowered to the legs' reach —, the legs
/// reaching their ankles (`swing` the swinging one's); then every part but the planted soles moved
/// so that the aims' centre of mass is the body's, across up. Returns the pelvis's drop.
float aimStance(Rig &rig, const Pendulum &at, Vec3 shift, Quat bend, Vec3 swing) {
  Reflexes &r = rig.reflexes;
  Vec3 up = at.up;
  std::vector<RagdollPartState> &parts = rig.parts;
  for (size_t i = 0; i < parts.size(); ++i)
    if (legOf(r, int(i)) < 0) {
      parts[i].aim = parts[i].at + shift;
      parts[i].aimTurn = parts[i].atTurn;
    }
  Vec3 pivot = parts[r.pelvis].aim;
  for (size_t i = 0; i < parts.size(); ++i)
    if (int(i) != r.pelvis && legOf(r, int(i)) < 0)
      aimAt(parts[i], pivot + bend * (aimedAt(parts[i], parts[i].joint) - pivot), bend * parts[i].aimTurn);
  float drop = dropToReach(rig, up);
  if (drop > 1e8f) return drop;
  if (drop > 0)
    for (size_t i = 0; i < parts.size(); ++i)
      if (legOf(r, int(i)) < 0) parts[i].aim -= up * drop;
  Vec3 front = parts[r.pelvis].aimTurn * r.front;
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    Vec3 hanging = ankleClip(rig, leg) + shift - up * drop;
    Vec3 goal = leg.planted ? leg.ankle : s == r.swing ? swing : hanging;
    Quat foot = leg.foot < 0 ? Quat::sIdentity() : leg.planted ? leg.footTurn : parts[leg.foot].atTurn;
    aimLeg(rig, leg, goal, foot, front);
  }
  Vec3 sum = Vec3::sZero();
  float fixed = 0;
  for (size_t i = 0; i < parts.size(); ++i) {
    sum += aimedAt(parts[i], parts[i].centre) * parts[i].mass;
    if (fixedPart(r, int(i))) fixed += parts[i].mass;
  }
  Vec3 move = flat(at.centre - sum / r.mass, up) * (r.mass / std::max(r.mass - fixed, 1e-3f));
  for (size_t i = 0; i < parts.size(); ++i)
    if (!fixedPart(r, int(i))) parts[i].aim += move;
  return drop;
}

/// The ground's push on the centre of mass, `accel` over `dt`, on every simulated part but the
/// planted soles: what the centre of pressure gives the pendulum.
void push(Rig &rig, Vec3 accel, float dt) {
  Reflexes &r = rig.reflexes;
  float fixed = 0;
  for (size_t i = 0; i < rig.parts.size(); ++i)
    if (fixedPart(r, int(i))) fixed += rig.parts[i].mass;
  Vec3 change = accel * dt * (r.mass / std::max(r.mass - fixed, 1e-3f));
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i)
    if (!fixedPart(r, int(i)) && !rig.parts[i].driveKinematic) bodies.AddLinearVelocity(rig.ragdoll->GetBodyID(int(i)), change);
}

/// Whether both legs are found and simulated: what the balance stands on.
bool legsSimulated(const Rig &rig) {
  for (const Leg &leg : rig.reflexes.legs) {
    if (leg.calf < 0) return false;
    for (int i : {leg.thigh, leg.calf, leg.foot})
      if (i >= 0 && rig.parts[i].driveKinematic) return false;
  }
  return true;
}

/// Plants the legs whose soles touch the ground, where their ankles stand; whether one touches.
bool plantFeet(Rig &rig, Vec3 up, Polygon &support) {
  Reflexes &r = rig.reflexes;
  bool any = false;
  for (int s = 0; s < 2; ++s) {
    Leg &leg = r.legs[s];
    if (s == r.swing || !touches(rig, leg, up)) continue;
    if (!leg.planted) {
      leg.planted = true;
      leg.ankle = ankleNow(rig, leg);
      if (leg.foot >= 0) leg.footTurn = rig.parts[leg.foot].nowTurn;
    }
    footprint(rig, leg, up, support);
    any = true;
  }
  hullOf(support, up);
  return any;
}

/// The trunk's tilt from the animation's, as the cosine between their pelvis-to-chest axes (1 when
/// no chest stands apart).
float trunkTilt(const Rig &rig) {
  const RagdollPartState &pelvis = rig.parts[rig.reflexes.pelvis], &chest = rig.parts[rig.reflexes.chest];
  Vec3 now = nowAt(chest, chest.centre) - nowAt(pelvis, pelvis.centre);
  Vec3 clip = clipAt(chest, chest.centre) - clipAt(pelvis, pelvis.centre);
  if (now.IsNearZero(1e-8f) || clip.IsNearZero(1e-8f)) return 1;
  return now.Normalized().Dot(clip.Normalized());
}

/// The balance of a standing body over a step of `dt`: false when it is lost.
bool balance(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  Pendulum at;
  at.up = upward();
  Polygon support;
  bool touching = plantFeet(rig, at.up, support);
  r.unsupported = touching || r.swing >= 0 ? 0 : r.unsupported + dt;
  if (r.unsupported > UNSUPPORTED_TIME || trunkTilt(rig) < TILT_LOST) return false;
  Vec3 sum = Vec3::sZero(), stance = Vec3::sZero(), stanceClip = Vec3::sZero();
  for (const RagdollPartState &part : rig.parts) sum += clipAt(part, part.centre) * part.mass;
  at.clipCentre = sum / r.mass;
  at.centre = flat(r.centre, at.up);
  float legs = 0, ground = 0;
  for (const Leg &leg : r.legs) {
    Vec3 ankle = leg.planted ? leg.ankle : ankleNow(rig, leg);
    stance += ankle;
    stanceClip += ankleClip(rig, leg);
    legs += 0.5f * (leg.upper + leg.lower);
    ground += 0.5f * lowest(rig.parts[soleOf(leg)], rig.parts[soleOf(leg)].now, rig.parts[soleOf(leg)].nowTurn, at.up);
  }
  float height = std::max((r.centre.Dot(at.up) - ground), 0.25f * legs);
  at.omega = std::sqrt(world().system->GetGravity().Length() / height);
  Vec3 xi = at.centre + flat(r.velocity, at.up) / at.omega;
  Vec3 reference = flat(at.clipCentre + (stance - stanceClip) * 0.5f, at.up);
  // The centre of pressure: the capture point driven to the reference, within the feet and hips.
  Vec3 want = xi + (xi - reference), nearest;
  float hips = HIP_REACH * r.balance, beyond = outside(support, want, at.up, nearest), limit = support.pad + hips;
  Vec3 pressure = beyond <= limit ? want : nearest + (want - nearest) * (limit / beyond);
  float used = hips > 0 ? Clamp((beyond - support.pad) / hips, 0.0f, 1.0f) : 0.0f;
  Vec3 caught;
  float out = outside(support, xi, at.up, caught) - support.pad;
  if (r.swing < 0 && out > hips + STEP_SLACK && !startStep(rig, xi, at)) return false;
  Vec3 swing = r.swing >= 0 ? swingStep(rig, xi, at, dt) : Vec3::sZero();
  bool steady = r.swing < 0 && out <= 0 && flat(r.velocity, at.up).Length() < STEADY_SPEED;
  r.steady = steady ? r.steady + dt : 0;
  if (r.steady > STEADY_TIME) {
    r.steps = 0;
    r.bits &= ~uint32_t(RAGDOLL_STATUS_STUMBLING);
  }
  // The hips bend the trunk away from where the pressure is pushed past the feet.
  Vec3 away = (want - nearest).NormalizedOr(Vec3::sZero()), axis = at.up.Cross(-away);
  Quat bend = axis.IsNearZero() ? Quat::sIdentity() : Quat::sRotation(axis.Normalized(), HIP_BEND * used);
  float drop = aimStance(rig, at, flat(r.centre - at.clipCentre, at.up), bend, swing);
  if (drop > DROP_LOST * legs) return false;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    part.carry = touching ? 1.0f : 0.0f;
    if (legOf(r, int(i)) == r.swing && r.swing >= 0) part.driveHold *= SWING_HOLD;
  }
  push(rig, (at.centre - pressure) * (at.omega * at.omega), dt);
  return true;
}

}  // namespace

void loseBalance(Rig &rig) {
  Reflexes &r = rig.reflexes;
  r.phase = Phase::Falling;
  r.time = r.slow = 0;
  r.swing = -1;
  r.bits = (r.bits & ~uint32_t(RAGDOLL_STATUS_STUMBLING)) | RAGDOLL_STATUS_LOST;
  for (Leg &leg : r.legs) leg.planted = false;
  rig.aimed = false;
}

void stand(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  bool balancing = r.balance > 0 && legsSimulated(rig);
  if (!balancing && r.headHit <= 0) return;
  // The aims start from the animation's targets, and from where they stood a step before.
  for (RagdollPartState &part : rig.parts) {
    part.aimBefore = part.aim;
    part.aimBeforeTurn = part.aimTurn;
    part.aim = part.at;
    part.aimTurn = part.atTurn;
    part.carry = part.driveHold;
  }
  if (balancing && !balance(rig, dt)) return loseBalance(rig);
  guardStanding(rig);
  turnToAims(rig);
  if (!r.aimedLast)
    for (RagdollPartState &part : rig.parts) {
      part.aimBefore = part.aim;
      part.aimBeforeTurn = part.aimTurn;
    }
  rig.aimed = true;
}

}  // namespace trillion
