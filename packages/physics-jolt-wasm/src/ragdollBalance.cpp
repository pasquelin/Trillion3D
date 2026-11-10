// The balance and its steps (`ragdollReflexes.h`, control law 1): the linear inverted pendulum
// over the support polygon of the planted feet, its centre of pressure set from the capture point,
// the pose held about the centre of mass, the legs reaching their ankles, a step when the capture
// point leaves the feet (`ragdollStep.cpp`), the fall when no step catches it.
#include "ragdollStep.h"

#include <Jolt/Physics/Body/BodyInterface.h>

using namespace JPH;

namespace trillion {

namespace {

/// How far past the padded feet the hips move the centre of pressure at balance 1, metres, and how
/// far they bend the trunk then, radians.
constexpr float HIP_REACH = 0.04f, HIP_BEND = 0.5f;
/// How far past the hips' reach the capture point goes before a step, metres.
constexpr float STEP_SLACK = 0.01f;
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
  // No sole down, a step on its way or not, counts toward the fall: a step leaves from a foot.
  bool touching = plantFeet(rig, at.up, support);
  r.unsupported = touching ? 0 : r.unsupported + dt;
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
  if (touching && r.swing < 0 && out > hips + STEP_SLACK && !startStep(rig, xi, at)) return false;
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
  // The ground pushes through the soles on it alone.
  if (touching) push(rig, (at.centre - pressure) * (at.omega * at.omega), dt);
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
