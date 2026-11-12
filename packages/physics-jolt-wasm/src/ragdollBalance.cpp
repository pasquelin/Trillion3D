// The balance and its steps (`ragdollReflexes.h`, control law 1): the linear inverted pendulum
// over the support polygon of the planted feet, its centre of pressure set from the capture point,
// the pose held about the centre of mass, the legs reaching their ankles, a step when the capture
// point leaves the feet (`ragdollStep.cpp`), the fall when no step catches it.
#include "ragdollArms.h"
#include "ragdollScene.h"
#include "ragdollStep.h"
#include "words.h"

#include <Jolt/Physics/Body/BodyInterface.h>

using namespace JPH;

namespace trillion {

namespace {

/// How far the hips bend the trunk once it has taken all the momentum it can, radians; the share
/// of the speed it bent at that it straightens at, giving that momentum back; how many times the
/// pressure that gives it back is halved to stand within the feet before none is given.
constexpr float HIP_BEND = 0.5f, STRAIGHTEN = 0.5f;
constexpr int GIVE_HALVINGS = 3;
/// How far past what its momentum brings back the capture point goes before a step, metres; how
/// far past its feet its weight may be asked to stand, a share of their rounding.
constexpr float STEP_SLACK = 0.01f, LEAN_WITHIN = 0.5f;
/// Seconds with no sole down before the balance is lost; before its feet are let go of — a hop,
/// not a sole lifted a step or two —; that a leg let go of takes to come to hang under the body.
constexpr float UNSUPPORTED_TIME = 0.15f, HOP_TIME = 0.05f, HANG_TIME = 0.1f;
/// How far over its plant a sole off the ground has left it at once, metres: a jump, a throw.
constexpr float HOP_LIFT = 2 * PLANT_GAP;
/// The trunk's tilt from the animation's past which the balance is lost (cos 60°); the pelvis's
/// drop, in leg lengths, past which it is.
constexpr float TILT_LOST = 0.5f, DROP_LOST = 0.35f;
/// Standing steady: slower than this, m/s, for this long, s: the stagger is over. Seconds its
/// weight stands back from an edge before its teeter is over; seconds a teetering body's arms take
/// to come to their circling, and to leave it.
constexpr float STEADY_SPEED = 0.15f, STEADY_TIME = 0.5f, TEETER_BACK = 0.3f, CIRCLE_RISE = 0.2f;
/// The swinging leg's hold, a multiple of the page's: it carries its foot through the step.
constexpr float SWING_HOLD = 2.0f;
/// How far a planted leg's centre follows its hip, a share; the stance is centred within this,
/// metres.
constexpr float PLANTED_FOLLOWS = 0.5f, CENTRED = 1e-3f;

/// Adds `leg`'s footprint to `poly`: the ends of its sole that stand on the ground (`on`).
void footprint(const Rig &rig, const Leg &leg, uint32_t on, Vec3 up, Polygon &poly) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  for (int e = 0; e < 2; ++e)
    if (on & (1u << e)) poly.at[poly.n++] = flat(nowAt(sole, e ? sole.endB : sole.endA), up);
  poly.pad = std::max(poly.pad, sole.radius);
}

/// Whether part `i` stays where its leg stands: the sole of a planted leg.
bool fixedPart(const Rig &rig, int i) {
  int s = rig.parts[i].leg;
  return s >= 0 && rig.reflexes.legs[s].planted && i == soleOf(rig.reflexes.legs[s]);
}

/// Whether part `i` is the leg's of a planted leg or of the swinging one: it reaches its ankle's
/// aim (`Leg::ankle`) from the hip, wherever the hip goes.
bool reachingPart(const Rig &rig, int i) {
  int s = rig.parts[i].leg;
  return s >= 0 && (rig.reflexes.legs[s].planted || s == rig.reflexes.swing);
}

/// The pelvis's drop, its hips moved across by `by`, that lets each planted leg reach its ankle
/// from its hip, and the swinging one its ankle on its way — what a long step asks comes as the
/// foot goes out, not whole as it lands —, within `balance.legReach` of its length: a ready
/// stance's knee, bent some 23° (near straight, it would swing eleven times as far as its hip
/// moves, bent so two and a half); past a planted leg's length across up, a drop that loses the
/// balance.
float dropToReach(const Rig &rig, Vec3 up, Vec3 by) {
  const Reflexes &r = rig.reflexes;
  float drop = 0, reach = rig.tuned[TUNE_BALANCE_LEG_REACH];
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    if (!leg.planted && s != r.swing) continue;
    const RagdollPartState &thigh = rig.parts[leg.thigh];
    Vec3 rise = aimedAt(rig.parts[thigh.parent], thigh.onParent) + by - leg.ankle;
    float length = reach * (leg.upper + leg.lower), across = flat(rise, up).Length();
    if (across >= length) {
      if (leg.planted) return 1e9f;
      continue;
    }
    drop = std::max(drop, rise.Dot(up) - std::sqrt(length * length - across * across));
  }
  return drop;
}

/// Reads how the animation bends `leg`'s knee at this step (`Leg::kneeWay`, `Leg::kneeBent`).
void readKnee(const Rig &rig, Leg &leg) {
  const RagdollPartState &thigh = rig.parts[leg.thigh];
  Vec3 clipHip = clipAt(thigh, thigh.joint), clipKnee = clipAt(thigh, thigh.tip), line = ankleClip(rig, leg) - clipHip;
  leg.kneeWay = clipKnee - clipHip - line * ((clipKnee - clipHip).Dot(line) / std::max(line.LengthSq(), 1e-8f));
  leg.kneeBent = leg.kneeWay.Length() > 0.01f * (leg.upper + leg.lower);
}

/// Aims `leg` from its hip, aimed with its parent, to `goal`, its knee bending as the animation's
/// (`readKnee`; toward `front` when the animation's leg is straight); its foot turned `footTurn`.
void aimLeg(Rig &rig, const Leg &leg, Vec3 goal, Quat footTurn, Vec3 front) {
  RagdollPartState &thigh = rig.parts[leg.thigh], &calf = rig.parts[leg.calf];
  Vec3 hip = aimedAt(rig.parts[thigh.parent], thigh.onParent);
  Vec3 knee = middleJoint(hip, goal, leg.upper, leg.lower, leg.kneeBent ? leg.kneeWay : front);
  aimAt(thigh, hip, pointed(thigh, thigh.atTurn, knee - hip));
  aimAt(calf, knee, pointed(calf, calf.atTurn, goal - knee));
  if (leg.foot >= 0) aimAt(rig.parts[leg.foot], goal, footTurn);
}

/// Reaches `arm`, moved whole with the stance by `move`, anew from its shoulder for where its
/// wrist stood before, its elbow bent the same way: its hand stays where it was held, turned as
/// it was.
void reachAgain(Rig &rig, const Arm &arm, Vec3 move) {
  const RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
  Vec3 bent = aimedAt(upper, upper.tip) - shoulderOf(rig, arm, Pose::Aimed);
  Quat turn = arm.hand >= 0 ? rig.parts[arm.hand].aimTurn : Quat::sIdentity();
  Vec3 wrist = wristTo(rig, arm, aimedAt(lower, lower.tip) - move, bent, Pose::Aimed, 1.0f);
  if (arm.hand >= 0) aimAt(rig.parts[arm.hand], wrist, turn);
}

/// Aims the legs from the hips as aimed: those that reach their ankles' aims (`Leg::ankle`) — the
/// planted ones, their feet turned as they stand, and the swinging one, its foot as the
/// animation's —, and the others hanging under the pelvis as the animation holds them from it,
/// turned with it, one let go of coming there from where its ankle stood, carried with the body
/// (`Leg::loose`), as it hangs (`Leg::hang`): from rest, never in a jump.
void aimLegs(Rig &rig) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &pelvis = rig.parts[r.pelvis];
  Vec3 front = pelvis.aimTurn * r.front;
  Quat turned = pelvis.aimTurn * pelvis.atTurn.Conjugated();
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    Quat animated = leg.foot < 0 ? Quat::sIdentity() : rig.parts[leg.foot].atTurn;
    if (leg.planted || s == r.swing) {
      aimLeg(rig, leg, leg.ankle, leg.planted && leg.foot >= 0 ? leg.footTurn : animated, front);
      continue;
    }
    Vec3 hung = pelvis.aim + turned * (ankleClip(rig, leg) - pelvis.at), from = r.own + leg.loose;
    aimLeg(rig, leg, from + (hung - from) * smooth(leg.hang), turned * animated, front);
  }
}

/// Moves the aims so that their centre of mass is the body's own, across up — what holds the pose
/// then gives its centre no push; a part held by none counted where it stands —: every part but
/// the legs that reach their ankles' aims, which reach them anew from the hips as moved, lowered as
/// far as that reach then asks, never raised; the arms whose hands are held at a point reach it
/// anew from the shoulders as moved. A leg or an arm reaching anew carries its own centre about
/// half as far as its hip or shoulder (`PLANTED_FOLLOWS`); what that leaves is moved once more.
/// Returns how far it lowered the pelvis: past a planted leg's length across up, the drop that
/// loses the balance, none made.
float centreStance(Rig &rig, Vec3 up) {
  Reflexes &r = rig.reflexes;
  std::vector<RagdollPartState> &parts = rig.parts;
  bool held[2] = {handHeld(rig, 0), handHeld(rig, 1)};
  float lowered = 0;
  for (int pass = 0; pass < 2; ++pass) {
    Vec3 sum = Vec3::sZero();
    float follows = 0, loose = 0;
    // A part no hold draws to its aim — an arm hanging from its grip (`holdGrip`), a part the page
    // holds by none — is pushed by none: it counts where it stands, and goes with no aim. Counted
    // where it is aimed, what holds the others would push the body by as far as it stands from it.
    auto unheld = [&](int i) { return parts[size_t(i)].driveHold <= 0; };
    for (size_t i = 0; i < parts.size(); ++i) {
      sum += (unheld(int(i)) ? parts[i].nowCentre : aimedAt(parts[i], parts[i].centre)) * parts[i].mass;
      if (unheld(int(i))) loose += parts[i].mass;
      else if (reachingPart(rig, int(i))) follows += parts[i].mass;
    }
    for (int s = 0; s < 2; ++s)
      for (int i : {r.arms[s].upper, r.arms[s].lower, r.arms[s].hand})
        if (held[s] && i >= 0 && !unheld(i)) follows += parts[size_t(i)].mass;
    // The pose's own centre is set under the parts' own: what the body carries is no part of it.
    float moved = r.mass - (1 - PLANTED_FOLLOWS) * follows - loose;
    Vec3 move = flat(flat(r.own, up) - sum / r.mass, up) * (r.mass / std::max(moved, 1e-3f));
    if (move.LengthSq() < CENTRED * CENTRED) break;
    float drop = dropToReach(rig, up, move);
    if (drop > 1e8f) return drop;
    lowered += drop;
    move -= up * drop;
    for (size_t i = 0; i < parts.size(); ++i)
      if (!reachingPart(rig, int(i))) parts[i].aim += move;
    aimLegs(rig);
    for (int s = 0; s < 2; ++s)
      if (held[s]) reachAgain(rig, r.arms[s], move);
  }
  return lowered;
}

/// Aims every part but the legs' as the animation holds it, moved across up by `shift`, turned
/// about up by `turn` (a shot's spin, `Shot::turned`) and the trunk bent by `bend`, about the
/// pelvis — no leg's part —; a pelvis the animation moves keeps to it, what hangs from it turning.
void aimTrunk(Rig &rig, Vec3 shift, Quat turn, Quat bend) {
  const Reflexes &r = rig.reflexes;
  std::vector<RagdollPartState> &parts = rig.parts;
  Vec3 pivot = parts[r.pelvis].at + shift;
  Quat trunk = bend * turn;
  // Neither bent nor turned, the trunk stands as the animation holds it.
  bool bent = trunk != Quat::sIdentity();
  for (size_t i = 0; i < parts.size(); ++i) {
    if (parts[i].leg >= 0) continue;
    parts[i].aim = parts[i].at + shift;
    parts[i].aimTurn = parts[i].atTurn;
    if (int(i) == r.pelvis) parts[i].aimTurn = parts[i].driveKinematic ? parts[i].atTurn : turn * parts[i].atTurn;
    else if (bent)
      aimAt(parts[i], pivot + trunk * (aimedAt(parts[i], parts[i].joint) - pivot), trunk * parts[i].aimTurn);
  }
}

/// The stance's aims: the animated pose held about the centre of mass — moved across up by
/// `shift`, turned about up by `turn` (a shot's spin, `Shot::turned`) and the trunk bent by `bend`
/// about the pelvis (`aimTrunk`), lowered to the legs' reach —, the legs reaching their ankles'
/// aims (`Leg::ankle`) from the hips so turned, the others hanging; then centred on the body's
/// centre of mass (`centreStance`). Returns the pelvis's drop.
float aimStance(Rig &rig, const Pendulum &at, Vec3 shift, Quat turn, Quat bend) {
  Reflexes &r = rig.reflexes;
  Vec3 up = at.up;
  std::vector<RagdollPartState> &parts = rig.parts;
  aimTrunk(rig, shift, turn, bend);
  float drop = dropToReach(rig, up, Vec3::sZero());
  if (drop > 1e8f) return drop;
  // What a reaction lowers the pelvis by comes on top (`Reflexes::crouch`).
  drop += r.crouch;
  if (drop > 0)
    for (size_t i = 0; i < parts.size(); ++i)
      if (parts[i].leg < 0) parts[i].aim -= up * drop;
  aimLegs(rig);
  return drop + centreStance(rig, up);
}

/// The ground's push on the centre of mass, `accel` over `dt`, on every simulated part but the
/// planted soles: what the centre of pressure gives the pendulum — the body's and what it
/// carries, which its parts pull along.
void push(Rig &rig, Vec3 accel, float dt) {
  Reflexes &r = rig.reflexes;
  float fixed = 0;
  for (size_t i = 0; i < rig.parts.size(); ++i)
    if (fixedPart(rig, int(i))) fixed += rig.parts[i].mass;
  Vec3 change = accel * dt * (r.loaded / std::max(r.mass - fixed, 1e-3f));
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i)
    if (!fixedPart(rig, int(i)) && !rig.parts[i].driveKinematic) bodies.AddLinearVelocity(rig.ragdoll->GetBodyID(int(i)), change);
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
  float least = 1e9f;
  for (int s = 0; s < 2; ++s) {
    Leg &leg = r.legs[s];
    // Planted as the animation stands it, how far its sole is held over the ground is the
    // body's: no more than a sole's own thickness, the least of the soles planted together (a
    // kerb's lip is no such gap).
    float gap = 2 * rig.parts[soleOf(leg)].radius;
    uint32_t on = s == r.swing ? 0 : standsOn(rig, leg, up, leg.planted ? nullptr : &gap);
    leg.down = on != 0;
    if (!on) continue;
    if (!leg.planted) {
      // Coming down from the air it is planted on the ground under it, as far over it as its
      // soles stand (`Reflexes::clear`): planted where it still hangs, it would stand that much
      // in the air. A sole that stands in the ground — its capsule thicker than the foot it
      // wraps, its model set a little low — is planted on it: the ground holds it there, however
      // far under it its animation does, and lifts it out.
      float hangs = gap < 0 ? gap : r.unsupported > 0 ? std::max(gap - std::max(r.clear, 0.0f), 0.0f) : 0.0f;
      plant(rig, leg, ankleNow(rig, leg) - up * hangs, up);
      if (leg.foot >= 0) leg.footTurn = rig.parts[leg.foot].nowTurn;
      least = std::min(least, gap);
    }
    footprint(rig, leg, on, up, support);
    any = true;
  }
  // As its latest plant on its feet finds it: a landing presses its soles into the ground, and a
  // foot coming down is seen over it from as far as it is looked for — neither is how far its
  // animation holds its soles over the ground.
  if (least < 1e8f && r.unsupported <= 0) r.clear = std::max(least, 0.0f);
  // Its stance stands on the ground under its lowest planted sole (`Reflexes::level`).
  float under = 1e9f, clip = 1e9f;
  for (const Leg &leg : r.legs) {
    const RagdollPartState &sole = rig.parts[soleOf(leg)];
    clip = std::min(clip, lowest(sole, sole.at, sole.atTurn, up));
    if (leg.planted) under = std::min(under, leg.plantLow);
  }
  if (under < 1e8f) r.level = under - clip;
  hullOf(support, up);
  return any;
}

/// How far `leg`'s sole stands over the height it was planted at.
float lifted(const Rig &rig, const Leg &leg, Vec3 up) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  return lowest(sole, sole.now, sole.nowTurn, up) - leg.plantLow;
}

/// Plants the legs whose soles touch the ground (`plantFeet`), counting the seconds none does;
/// off the ground — past a hop's time, or a sole up past `HOP_LIFT` — its feet are let go of: they
/// leave from where they stand, carried with the body, and stand anew where they come down, a leg
/// let go of coming to hang under it over `HANG_TIME`. Whether a sole touches.
bool feetDown(Rig &rig, Vec3 up, Polygon &support, float dt) {
  Reflexes &r = rig.reflexes;
  bool touching = plantFeet(rig, up, support);
  r.unsupported = touching ? 0 : r.unsupported + dt;
  for (Leg &leg : r.legs) {
    if (!leg.planted) leg.hang = std::min(1.0f, leg.hang + dt / HANG_TIME);
    else if (!touching && (r.unsupported > HOP_TIME || lifted(rig, leg, up) > HOP_LIFT))
      letGo(leg, ankleNow(rig, leg), r.own);
  }
  return touching;
}

/// The trunk's tilt from where it is asked to stand — the stance's own aims of the step before,
/// the animation's with none —, as the cosine between their pelvis-to-chest axes (1 when no chest
/// stands apart): a trunk the stance itself bends has not fallen by it.
float trunkTilt(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &pelvis = rig.parts[r.pelvis], &chest = rig.parts[r.chest];
  Vec3 now = nowAt(chest, chest.centre) - nowAt(pelvis, pelvis.centre);
  Vec3 asked = r.aimedLast ? chest.aimBefore + chest.aimBeforeTurn * chest.centre - pelvis.aimBefore - pelvis.aimBeforeTurn * pelvis.centre
                           : clipAt(chest, chest.centre) - clipAt(pelvis, pelvis.centre);
  if (now.IsNearZero(1e-8f) || asked.IsNearZero(1e-8f)) return 1;
  return now.Normalized().Dot(asked.Normalized());
}

/// The legs' mean length, from hip to ankle.
float legLength(const Reflexes &r) {
  return 0.5f * (r.legs[0].upper + r.legs[0].lower + r.legs[1].upper + r.legs[1].lower);
}

/// Reads the pendulum of `rig` at this step into `at` (its `up` set): the centre of mass and the
/// animation's across up, its rate from the centre's height over the soles under gravity's `pull`.
/// Returns the balance's reference: the animation's centre carried to where the feet stand.
Vec3 pendulumOf(const Rig &rig, Pendulum &at, float pull) {
  const Reflexes &r = rig.reflexes;
  Vec3 sum = Vec3::sZero(), stance = Vec3::sZero(), stanceClip = Vec3::sZero();
  for (const RagdollPartState &part : rig.parts) sum += clipAt(part, part.centre) * part.mass;
  at.clipCentre = sum / r.mass;
  at.centre = flat(r.centre, at.up);
  float ground = 0;
  for (const Leg &leg : r.legs) {
    stance += leg.planted ? leg.ankle : ankleNow(rig, leg);
    stanceClip += ankleClip(rig, leg);
    const RagdollPartState &sole = rig.parts[soleOf(leg)];
    ground += 0.5f * lowest(sole, sole.now, sole.nowTurn, at.up);
  }
  float height = std::max(r.centre.Dot(at.up) - ground, 0.25f * legLength(r));
  at.omega = std::sqrt(pull / height);
  return flat(at.clipCentre + (stance - stanceClip) * 0.5f, at.up);
}

/// What standing steady ends: the stagger, and a teeter — which ends too once the body's weight is
/// back from the edge, its capture point `xi` the teeter's lean and reach (`teeterLean`,
/// `teeterHolds`) behind it for `TEETER_BACK`, still moving or not, a step back on its way or not:
/// with both feet at the edge that point stands past their heels.
void steadied(Rig &rig, Vec3 xi, float out, Vec3 up, float dt) {
  Reflexes &r = rig.reflexes;
  bool steady = r.swing < 0 && out <= 0 && flat(r.velocity, up).Length() < STEADY_SPEED;
  r.steady = steady ? r.steady + dt : 0;
  if (r.steady > STEADY_TIME) {
    r.steps = 0;
    r.bits &= ~uint32_t(RAGDOLL_STATUS_STUMBLING);
  }
  if (!r.edged) return;
  float behind = flat(r.edge - xi, up).Dot(r.edgeOut) - (rig.tuned[TUNE_TEETER_LEAN] + rig.tuned[TUNE_TEETER_REACH]) * r.teeter;
  r.backed = behind > 0 ? r.backed + dt : 0;
  if (r.steady > STEADY_TIME || r.backed > TEETER_BACK) endTeeter(rig);
}

/// The stance's turn about up from the animation's heading: a shot's spin (`Shot::turned`).
Quat stanceTurn(const Reflexes &r, Vec3 up) {
  return r.shot.turned != 0 ? Quat::sRotation(up, r.shot.turned) : Quat::sIdentity();
}

/// The front the stance faces across up: its pelvis's as the animation turns it, turned by a shot's
/// spin (`stanceTurn`).
Vec3 facing(const Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  Quat pelvis = rig.parts[r.pelvis].atTurn;
  return flat((r.shot.turned != 0 ? stanceTurn(r, up) * pelvis : pelvis) * r.front, up).NormalizedOr(Vec3::sZero());
}

/// `way` across up as the trunk bends toward it, its length the share of a bend forward: across the
/// stance's `front` `balance.hipSide` as far — a trunk bends less to its side —, back
/// `balance.hipBack` as far.
Vec3 bendWay(const Rig &rig, Vec3 way, Vec3 front) {
  float ahead = way.Dot(front), back = ahead < 0 ? rig.tuned[TUNE_BALANCE_HIP_BACK] : 1.0f;
  return front * (ahead * back) + (way - front * ahead) * rig.tuned[TUNE_BALANCE_HIP_SIDE];
}

/// What the stance may take of the body's angular momentum about its centre toward `way` at this
/// step, N·m·s, and the lever it spends it at past the soles, m: its trunk's, bent about the hips at
/// `balance.hipSpeed` as strong as its balance, `bent` as far as forward (`bendWay`) — its torque
/// and its angle alike —; its arms' as they circle now (`windmill`), about the axis the body would
/// tip over toward `way` and the way it would. The lever is the trunk's torque, charged in advance
/// for the stop that ends its turn — its share 1 − e^(−ω·T) of it, T the time the bend takes —, and
/// the arms' as they come up to speed (`WINDMILL_ACCEL`), over the body's `weight`. A 68 kg body
/// whose 39 kg trunk has its centre 0.52 m over the hips and whose arms weigh 10 kg each takes
/// 5.4 kg·m² by its trunk, 16 N·m·s at 3 rad/s over a 6 cm lever, and 1.6 kg·m² by its arms,
/// 10 N·m·s at 6.3 rad/s over 10 cm more.
struct Momentum {
  float trunk, all, lever;
};
Momentum momentumOf(const Rig &rig, Vec3 way, Vec3 bent, Vec3 up, float omega, float weight) {
  const Reflexes &r = rig.reflexes;
  float speed = rig.tuned[TUNE_BALANCE_HIP_SPEED], share = bent.Length(), trunk = r.trunkInertia * speed * r.balance;
  float lever = 0;
  if (speed > 0 && share > 0)
    lever = trunk * speed / HIP_BEND * share * (1 - std::exp(-omega * HIP_BEND * share / speed));
  float arms = r.armsInertia * r.windmill * smooth(r.circle), tips = 0;
  // The arms circle about the pelvis's right as the stance last aimed it: what they take about the
  // axis the body tips over, in the way it tips, alone helps it.
  if (arms > 0) tips = (rig.parts[r.pelvis].aimBeforeTurn * r.right).Dot(up.Cross(way).NormalizedOr(Vec3::sZero()));
  lever += arms * WINDMILL_ACCEL * std::max(0.0f, r.windmillWay * tips);
  return {trunk, trunk * share + arms * std::max(0.0f, r.windmillRate * tips), lever / weight};
}

/// How far past the soles, along `way`, the ground's force passes the centre this step for the
/// pressure asked `past` of them: no further than the momentum's lever, nor than what is left of it
/// pays over `dt`; what it spends, taken (`Reflexes::taken`).
float spend(Rig &rig, const Momentum &held, float past, Vec3 way, float weight, float dt) {
  Reflexes &r = rig.reflexes;
  float left = held.all - r.taken.Length();
  if (left <= 0) return 0;
  float pivot = std::min({past, held.lever, left / (weight * dt)});
  r.taken += way * (weight * pivot * dt);
  return pivot;
}

/// How far past its soles its capture point may stand and come back by the momentum left, metres:
/// taken at the lever and given back as long, the trunk stopped again within its stance — a
/// flywheel's capture (Pratt et al. 2006): (τ / M·|g|)·(1 − e^(−ω·T))², τ the torque, T = left / τ.
float brought(const Rig &rig, const Momentum &held, float omega, float weight) {
  float most = held.lever, left = held.all - rig.reflexes.taken.Length();
  if (most <= 0 || left <= 0) return 0;
  float lost = 1 - std::exp(-omega * left / (weight * most));
  return most * lost * lost;
}

/// Its capture point within its feet, the trunk straightens and the arms come to rest: what they
/// took goes back at `STRAIGHTEN` of the lever, the soles pressing that much further the way it was
/// taken — halved till the feet hold it, none past them —, so the force's line stays where `want`
/// asks it and the capture point keeps its way.
void giveBack(Rig &rig, const Momentum &held, const Polygon &support, Vec3 want, Vec3 up, float weight, float dt) {
  Reflexes &r = rig.reflexes;
  float taken = r.taken.Length();
  if (taken <= 0) return;
  float shift = STRAIGHTEN * held.lever;
  Vec3 way = r.taken / taken, nearest;
  for (int k = 0; k <= GIVE_HALVINGS; ++k, shift *= 0.5f)
    if (outside(support, want + way * shift, up, nearest) <= support.pad) {
      r.taken -= way * std::min(taken, weight * shift * dt);
      return;
    }
}

/// The trunk's bend about the pelvis at this step: toward the way the stance took its momentum
/// (`Reflexes::taken`), by the share of the trunk's whole, `trunk`, it took — the hips going back
/// as the trunk bends over them, the hip strategy of a person caught off balance (Horak & Nashner)
/// —, no faster than a trunk swings (`balance.hipSpeed`); then what a reaction folds it by,
/// forward of the stance's `front` (`Reflexes::fold`).
Quat hipBend(Rig &rig, float trunk, Vec3 front, Vec3 up, float dt) {
  Reflexes &r = rig.reflexes;
  Vec3 toward = bendWay(rig, r.taken.NormalizedOr(Vec3::sZero()), front);
  float share = trunk > 0 ? std::min(r.taken.Length() / trunk, toward.Length()) : 0.0f;
  Vec3 change = up.Cross(toward.NormalizedOr(Vec3::sZero())) * (HIP_BEND * share) - r.hips;
  float most = rig.tuned[TUNE_BALANCE_HIP_SPEED] * dt, far = change.Length();
  r.hips += far > most ? change * (most / far) : change;
  float bent = r.hips.Length();
  Quat bend = bent < 1e-6f ? Quat::sIdentity() : Quat::sRotation(r.hips / bent, bent);
  if (r.fold > 0)
    if (Vec3 over = up.Cross(front); !over.IsNearZero()) bend = (bend * Quat::sRotation(over.Normalized(), r.fold)).Normalized();
  // Then what an act bends it by, about its own axis across up (`Acts::bend`).
  if (float asked = r.acts.live ? r.acts.bend.Length() : 0.0f; asked > 1e-6f)
    bend = (Quat::sRotation(r.acts.bend / asked, asked) * bend).Normalized();
  return bend;
}

/// The balance of a standing body over a step of `dt`: false when it is lost.
bool balance(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  Pendulum at;
  at.up = upward();
  Polygon support;
  // No sole down, a step on its way or not, counts toward the fall: a step leaves from a foot.
  bool touching = feetDown(rig, at.up, support, dt);
  if (trunkTilt(rig) < TILT_LOST) return false;
  // Held back at an edge, it leans its weight away from it (`ragdollEdge.cpp`); an act leans it
  // its own way, and may leave it part of its weight (`Acts::lean`, `Acts::weigh`).
  float pull = world().system->GetGravity().Length();
  if (r.acts.live) pull *= r.acts.weigh;
  // Off the ground it still lands on its feet from a drop its legs take (`fall.land`): lost once
  // no foot has been down for longer than a fall from that height lasts, never sooner than a hop
  // — a hop past, at once when a lift or its own grip holds it up, it waits for no landing, nor
  // when it was thrown up faster than a fall from that height lands: the speed it left the ground
  // at, its speed up now and what its weight has taken of it since.
  float land = 2 * rig.tuned[TUNE_FALL_LAND], thrown = r.velocity.Dot(at.up) + pull * r.unsupported;
  bool waits = !r.acts.borne && !hangs(rig) && (thrown <= 0 || thrown * thrown <= land * pull);
  if (r.unsupported > std::max(UNSUPPORTED_TIME, waits ? std::sqrt(land / std::max(pull, 1e-3f)) : 0.0f)) return false;
  Vec3 reference = pendulumOf(rig, at, pull) + teeterLean(rig), within;
  if (r.acts.live) reference += r.acts.lean;
  // Its weight is asked no further than its feet hold it: leant past them it would never stand
  // steady, and a teeter never end.
  if (float off = outside(support, reference, at.up, within); touching && off > LEAN_WITHIN * support.pad)
    reference = within + (reference - within) * (LEAN_WITHIN * support.pad / off);
  Vec3 xi = at.centre + flat(r.velocity, at.up) / at.omega;
  // What pushes it steadily (`Acts::push`) carries a pendulum as a centre a/ω² further along the
  // push would be: its capture point is read there, so it leans into the push by as much — no
  // further than `lean.into`: past it the push carries it, and it steps.
  if (r.acts.live) {
    Vec3 carried = r.acts.push / Square(at.omega);
    float far = carried.Length(), most = rig.tuned[TUNE_LEAN_INTO];
    xi += far > most ? carried * (most / far) : carried;
  }
  // The centre of pressure: the capture point driven to the reference, within the soles; past
  // them, the line of the ground's force goes on while its trunk and arms take the momentum.
  Vec3 want = xi + (xi - reference), nearest, caught, front = facing(rig, at.up);
  float weight = r.loaded * pull, beyond = outside(support, want, at.up, nearest);
  Vec3 way = (want - nearest).NormalizedOr(Vec3::sZero());
  Momentum held = momentumOf(rig, way, bendWay(rig, way, front), at.up, at.omega, weight);
  Vec3 pressure = !touching || beyond <= support.pad
                    ? want
                    : nearest + way * (support.pad + spend(rig, held, beyond - support.pad, way, weight, dt));
  float out = outside(support, xi, at.up, caught) - support.pad;
  // Its capture point past what its feet and that momentum bring back, it steps a reaction later
  // (`body.reaction`) — at once when it already stumbles —, from a foot on the ground: the reaction
  // runs on while a foot hops. With no step to take it is lost — at once when none would catch it,
  // its reaction is to what it can answer —, unless an edge holds it back and its weight is not yet
  // over it.
  bool past = r.swing < 0 && out > STEP_SLACK && out > brought(rig, held, at.omega, weight) + STEP_SLACK;
  r.reacting = past ? r.reacting + dt : 0;
  bool steps = past && touching && (r.steps > 0 || r.reacting > reactionOf(rig));
  bool answered = !past || !touching || (steps ? startStep(rig, xi, at) : canStep(rig, xi, at));
  if (!answered && !teeterHolds(rig, out)) return false;
  if (r.swing >= 0) swingStep(rig, xi, at, dt);
  steadied(rig, xi, out, at.up, dt);
  // Its capture point and the pressure it asks within its feet, its trunk straightens.
  if (touching && r.swing < 0 && out <= 0 && beyond <= support.pad)
    giveBack(rig, held, support, want, at.up, weight, dt);
  Quat bend = hipBend(rig, held.trunk, front, at.up, dt);
  // Its pose is held about its centre: across up on its feet, at the level they stand
  // (`Reflexes::level`); whole off the ground, where nothing but its weight moves it.
  Vec3 shift = r.own - at.clipCentre;
  Quat turn = stanceTurn(r, at.up);
  for (Leg &leg : r.legs) readKnee(rig, leg);
  float drop = aimStance(rig, at, touching ? flat(shift, at.up) + at.up * r.level : shift, turn, bend);
  if (drop - r.crouch > DROP_LOST * legLength(r)) return false;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    part.carry = touching ? 1.0f : 0.0f;
    if (r.swing >= 0 && part.leg == r.swing) part.driveHold *= SWING_HOLD;
  }
  // The ground pushes through the soles on it alone.
  if (touching) push(rig, (at.centre - pressure) * (at.omega * at.omega), dt);
  r.aloft = !touching;
  return true;
}

/// Starts the aims of the legs planted or let go of at this step where they are aimed now — planted
/// where its foot came down, or let go of where it stands, a leg's aims move there in one step,
/// which its holds would follow as a kick —, moving as the leg moves over `dt`: let go of, with the
/// body's own centre (`Reflexes::ownVelocity`), carried off the ground; planted, its sole not at
/// all, its thigh and calf about half and a quarter as far as its hip's aim moved at this step.
void anchorLegs(Rig &rig, float dt) {
  const Reflexes &r = rig.reflexes;
  for (Leg &leg : rig.reflexes.legs) {
    if (!leg.anchored) continue;
    leg.anchored = false;
    const RagdollPartState &thigh = rig.parts[leg.thigh], &hips = rig.parts[thigh.parent];
    Vec3 hip = aimedAt(hips, thigh.onParent) - (hips.aimBefore + hips.aimBeforeTurn * thigh.onParent);
    for (int i : {leg.thigh, leg.calf, leg.foot}) {
      if (i < 0) continue;
      RagdollPartState &part = rig.parts[i];
      Vec3 moved = i == soleOf(leg) ? Vec3::sZero() : hip * (i == leg.thigh ? 0.5f : 0.25f);
      part.aimBefore = part.aim - (leg.planted ? moved : r.ownVelocity * dt);
      part.aimBeforeTurn = part.aimTurn;
    }
  }
}

/// What the parts `in` take of the body's angular momentum about its centre, per rad/s, turning
/// about `axis` through `pivot` as they stand at rest (the RAGDOLL at `w`), kg·m²: each a rod its
/// capsule long, less what their own centre's turn about the pivot leaves to the rest of the body,
/// which turns back the other way (two bodies turning about their common centre).
template <typename In>
float turnedInertia(const Rig &rig, const uint32_t *w, In in, Vec3 pivot, Vec3 axis) {
  float inertia = 0, mass = 0;
  Vec3 sum = Vec3::sZero();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    if (!in(int(i))) continue;
    const RagdollPartState &part = rig.parts[i];
    const uint32_t *rest = w + RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS + RAGDOLL_AT_REST;
    Quat turn = quat(rest + 3);
    Vec3 arm = vec3(rest) + turn * part.centre - pivot, line = turn * (part.endA - part.endB);
    float length = line.Length() + 2 * part.radius, along = line.NormalizedOr(axis).Dot(axis);
    inertia += part.mass * (arm.LengthSq() - Square(arm.Dot(axis)) + length * length * (1 - along * along) / 12);
    sum += arm * part.mass;
    mass += part.mass;
  }
  Vec3 centre = mass > 0 ? sum / mass : Vec3::sZero();
  return std::max(inertia - mass * mass * (centre.LengthSq() - Square(centre.Dot(axis))) / rig.reflexes.mass, 0.0f);
}

}  // namespace

void mapMoments(Rig &rig, const uint32_t *w) {
  Reflexes &r = rig.reflexes;
  auto rest = [&](int i) { return w + RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS + RAGDOLL_AT_REST; };
  // The trunk — every part but the pelvis and the legs — bends forward about the hips, across the
  // pelvis's right.
  auto trunk = [&](int i) { return i != r.pelvis && rig.parts[i].leg < 0; };
  Quat hips = quat(rest(r.pelvis) + 3);
  r.trunkInertia = turnedInertia(rig, w, trunk, vec3(rest(r.pelvis)), hips * r.right);
  r.armsInertia = 0;
  for (const Arm &arm : r.arms) {
    if (arm.lower < 0) continue;
    // Circling, an arm turns about its shoulder across its own line: about the pelvis's right off
    // that line — its front for an arm held out along the right.
    const RagdollPartState &upper = rig.parts[arm.upper];
    Quat turn = quat(rest(arm.upper) + 3);
    Vec3 shoulder = vec3(rest(arm.upper)) + turn * upper.joint, line = turn * (upper.tip - upper.joint);
    line = line.NormalizedOr(Vec3::sAxisX());
    Vec3 right = hips * r.right, front = hips * r.front;
    Vec3 aside = (front - line * front.Dot(line)).NormalizedOr(line.GetNormalizedPerpendicular());
    Vec3 across = (right - line * right.Dot(line)).NormalizedOr(aside);
    auto limb = [&](int i) { return i == arm.upper || i == arm.lower || i == arm.hand; };
    r.armsInertia += turnedInertia(rig, w, limb, shoulder, across);
  }
}

void loseBalance(Rig &rig) {
  Reflexes &r = rig.reflexes;
  // A shot body's knees give first, where its feet still stand.
  bool kneels = rig.mode == RAGDOLL_ACTIVE && beginKneel(rig);
  r.phase = Phase::Falling;
  r.time = r.slow = 0;
  r.swing = -1;
  r.bits = (r.bits & ~uint32_t(RAGDOLL_STATUS_STUMBLING)) | RAGDOLL_STATUS_LOST;
  for (Leg &leg : r.legs) leg.planted = leg.anchored = false;
  // The level its feet stood at is not the one it stands up at: its model is put where it rises.
  r.level = 0;
  r.hips = r.taken = Vec3::sZero();
  r.unbraced = r.guard = r.reacting = r.circle = 0;
  rig.aimed = false;
  endTeeter(rig);
  // Else a low wall in its way takes it over.
  if (rig.mode == RAGDOLL_ACTIVE && !kneels) meetWall(rig);
}

void stand(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  // Nothing weighs without gravity: there is no balance to keep, and its pendulum has no rate.
  bool balancing = r.balance > 0 && legsSimulated(rig) && world().system->GetGravity().LengthSq() > 1e-6f;
  bool posing = r.shot.time >= 0 || targetsRun(rig) || r.acts.live;
  // Its balance let go of — the reflex set to 0, its legs taken back by the animation —, its trunk
  // gives back no momentum it took; the step it was taking and the feet it stood on are no more:
  // it neither stumbles nor teeters.
  if (!balancing) r.hips = r.taken = Vec3::sZero();
  if (!balancing && (r.swing >= 0 || (r.bits & (RAGDOLL_STATUS_STUMBLING | RAGDOLL_STATUS_TEETERING)) || r.legs[0].planted || r.legs[1].planted)) {
    r.swing = -1;
    r.steps = 0;
    r.steady = r.unsupported = r.reacting = r.circle = 0;
    r.bits &= ~uint32_t(RAGDOLL_STATUS_STUMBLING);
    // Its legs hang as the animation holds them, whenever its balance takes them again.
    for (Leg &leg : r.legs) {
      leg.planted = false;
      leg.hang = 1;
    }
    endTeeter(rig);
  }
  if (!balancing && r.headHit <= 0 && r.guard <= 0 && !posing) return;
  // The aims start from the animation's targets, and from where they stood a step before.
  for (RagdollPartState &part : rig.parts) {
    part.aimBefore = part.aim;
    part.aimBeforeTurn = part.aimTurn;
    part.aim = part.at;
    part.aimTurn = part.atTurn;
    part.carry = part.driveHold;
  }
  r.reposed = false;
  if (balancing && !balance(rig, dt)) return loseBalance(rig);
  r.balanced = balancing;
  // Its balance off — or its legs the animation's —, a shot's spin turns what stands on its pelvis
  // all the same, about it: its hips keep the heading its legs stand at.
  if (!balancing && r.shot.turned != 0)
    aimTrunk(rig, Vec3::sZero(), Quat::sIdentity(), Quat::sRotation(upward(), r.shot.turned));
  guardStanding(rig, dt);
  // Held back at an edge its arms circle, coming to it and leaving it over `CIRCLE_RISE`.
  bool teetering = balancing && (r.bits & RAGDOLL_STATUS_TEETERING);
  r.circle = teetering ? std::min(1.0f, r.circle + dt / CIRCLE_RISE) : std::max(0.0f, r.circle - dt / CIRCLE_RISE);
  if (posing || r.circle > 0) {
    // Its arms' circling, what its acts pose, then what the page and a shot ask of its head and
    // arms.
    windmillArms(rig, r.windmill * smooth(r.circle), dt, Pose::Aimed);
    poseActs(rig, Pose::Aimed);
    poseTargets(rig, dt, Pose::Aimed);
    poseShot(rig, dt, Pose::Aimed);
    grabStep(rig, dt, Pose::Aimed);
  }
  // A head or an arm posed anew moved the pose's centre: it is set back under the body's, or what
  // holds the pose would push the body off its feet — past a planted leg's reach, it is lost.
  if (balancing && r.reposed && centreStance(rig, upward()) > 1e8f) return loseBalance(rig);
  anchorLegs(rig, dt);
  turnToAims(rig);
  if (!r.aimedLast)
    for (RagdollPartState &part : rig.parts) {
      part.aimBefore = part.aim;
      part.aimBeforeTurn = part.aimTurn;
    }
  rig.aimed = true;
}

}  // namespace trillion
