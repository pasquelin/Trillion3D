// The balance and its steps (`ragdollReflexes.h`, control law 1): the linear inverted pendulum
// over the support polygon of the planted feet, its centre of pressure set from the capture point,
// the pose held about the centre of mass, the legs reaching their ankles, a step when the capture
// point leaves the feet (`ragdollStep.cpp`), the fall when no step catches it.
#include "ragdollArms.h"
#include "ragdollStep.h"

using namespace JPH;

namespace trillion {

namespace {

/// How many times the pressure that gives the trunk's momentum back is halved to stand within the
/// feet before none is given (`giveBack`).
constexpr int GIVE_HALVINGS = 3;
/// How far a planted leg's centre follows its hip, a share — a two-bone leg reaching its ankle anew
/// carries its centre about half as far as its hip —; the stance is centred within this, metres.
constexpr float PLANTED_FOLLOWS = 0.5f, CENTRED = 1e-3f;
/// The pelvis's drop past a planted leg's reach (`dropToReach`): none would reach, the balance is
/// lost; and what no height found yet stands at.
constexpr float UNREACHED = std::numeric_limits<float>::infinity();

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
    float length = reach * legOf(leg), across = flat(rise, up).Length();
    if (across >= length) {
      if (leg.planted) return UNREACHED;
      continue;
    }
    drop = std::max(drop, rise.Dot(up) - std::sqrt(length * length - across * across));
  }
  return drop;
}

/// Reads how the animation bends `leg`'s knee at this step (`Leg::kneeWay`, `Leg::kneeBent`): bent
/// once its knee stands off its hip-to-ankle line by a hundredth of its leg — the tolerance a
/// straight leg's knee is read within, not a pose.
void readKnee(const Rig &rig, Leg &leg) {
  const RagdollPartState &thigh = rig.parts[leg.thigh];
  Vec3 clipHip = clipAt(thigh, thigh.joint), clipKnee = clipAt(thigh, thigh.tip), line = ankleClip(rig, leg) - clipHip;
  leg.kneeWay = clipKnee - clipHip - line * ((clipKnee - clipHip).Dot(line) / std::max(line.LengthSq(), 1e-8f));
  leg.kneeBent = leg.kneeWay.Length() > 0.01f * legOf(leg);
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
/// planted ones, their feet turned as they stand on the ground under them (`Leg::laid` on a slope),
/// and the swinging one, its foot as the animation's —, and the others hanging under the pelvis as
/// the animation holds them from it, turned with it — or as an act on its feet holds them up
/// (`heldLeg`) —, one let go of coming there from where its ankle stood, carried with the body
/// (`Leg::loose`), as it hangs (`Leg::hang`): from rest, never in a jump.
void aimLegs(Rig &rig) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &pelvis = rig.parts[r.pelvis];
  Vec3 front = pelvis.aimTurn * r.front;
  Quat turned = pelvis.aimTurn * pelvis.atTurn.Conjugated();
  bool slope = (r.afoot & AFOOT_SLOPE) != 0;
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    Quat animated = leg.foot < 0 ? Quat::sIdentity() : rig.parts[leg.foot].atTurn;
    if (leg.planted || s == r.swing) {
      Quat planted = slope && !leg.ground.level ? r.laid[s] : leg.footTurn;
      aimLeg(rig, leg, leg.ankle, leg.planted && leg.foot >= 0 ? planted : animated, front);
      continue;
    }
    Vec3 hung = pelvis.aim + turned * (ankleClip(rig, leg) - pelvis.at), from = r.own + leg.loose;
    Quat foot = turned * animated;
    if ((r.acts.live & STAND).any()) hung = heldLeg(rig, s, hung, from, turned, foot);
    aimLeg(rig, leg, from + (hung - from) * smooth(leg.hang), foot, front);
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
    if (std::isinf(drop)) return drop;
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
  if (std::isinf(drop)) return drop;
  // What a reaction lowers the pelvis by comes on top (`Reflexes::crouch`).
  drop += r.crouch;
  if (drop > 0)
    for (size_t i = 0; i < parts.size(); ++i)
      if (parts[i].leg < 0) parts[i].aim -= up * drop;
  aimLegs(rig);
  return drop + centreStance(rig, up);
}

/// Whether both legs are found and simulated: what the balance stands on.
bool legsSimulated(const Rig &rig) {
  if (!twoLegs(rig)) return false;
  for (const Leg &leg : rig.reflexes.legs) {
    for (int i : {leg.thigh, leg.calf, leg.foot})
      if (i >= 0 && rig.parts[i].driveKinematic) return false;
  }
  return true;
}

/// Plants the legs whose soles touch the ground, where their ankles stand — `feet` whether an act
/// asks anything of them (`FeetAsk`) —, and reads what the ground they stand on asks of the step
/// (`Reflexes::afoot`, `holds`); whether one touches.
bool plantFeet(Rig &rig, Vec3 up, Polygon &support, bool feet) {
  Reflexes &r = rig.reflexes;
  bool any = false;
  float least = UNREACHED;
  for (int s = 0; s < 2; ++s) {
    Leg &leg = r.legs[s];
    // Planted as the animation stands it, how far its sole is held over the ground is the
    // body's: no more than a sole's own thickness, the least of the soles planted together (a
    // kerb's lip is no such gap).
    float gap = 2 * rig.parts[soleOf(leg)].radius;
    // A leg an act keeps off the ground (`FeetAsk::lifts`) is not planted while it does.
    bool kept = feet && !leg.planted && r.acts.feet.lifts[s];
    uint32_t on = s == r.swing || kept ? 0 : standsOn(rig, leg, up, leg.planted ? nullptr : &gap);
    leg.on = uint8_t(on);
    if (!on) continue;
    if (!leg.planted) {
      // Coming down from the air it is planted on the ground under it, as far over it as its
      // soles stand (`Reflexes::clear`): planted where it still hangs, it would stand that much
      // in the air. A sole that stands in the ground — its capsule thicker than the foot it
      // wraps, its model set a little low — is planted on it: the ground holds it there, however
      // far under it its animation does, and lifts it out.
      float hangs = gap < 0 ? gap : r.unsupported > 0 ? std::max(gap - r.clear, 0.0f) : 0.0f;
      plant(rig, leg, ankleNow(rig, leg) - up * hangs, up);
      if (leg.foot >= 0) leg.footTurn = rig.parts[leg.foot].nowTurn;
      least = std::min(least, gap);
    }
    footprint(rig, leg, on, up, support, feet);
    any = true;
  }
  // As its latest plant on its feet finds it: a landing presses its soles into the ground, and a
  // foot coming down is seen over it from as far as it is looked for — neither is how far its
  // animation holds its soles over the ground.
  if (std::isfinite(least) && r.unsupported <= 0) r.clear = std::max(least, 0.0f);
  // Its stance stands on the ground under its lowest planted sole (`Reflexes::level`); what that
  // ground asks of its step, and the least lean every sole that grips holds.
  float under = UNREACHED;
  uint8_t afoot = r.sliding ? AFOOT_RIDES : 0;
  r.holds = 1e9f;
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    if (!leg.planted) continue;
    under = std::min(under, leg.plantLow);
    afoot |= afootOf(rig, leg);
    if (!leg.ground.body.IsInvalid()) r.holds = std::min(r.holds, r.soleHolds[s]);
  }
  r.afoot = (r.afoot & (AFOOT_WARY | AFOOT_RISEN)) | afoot;
  if (std::isfinite(under)) r.level = under - clipFeetHeight(rig, up);
  hullOf(support, up);
  return any;
}

/// How far `leg`'s sole stands over the height it was planted at.
float lifted(const Rig &rig, const Leg &leg, Vec3 up) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  return lowestNow(sole, up) - leg.plantLow;
}

/// Plants the legs whose soles touch the ground (`plantFeet`), counting the seconds none does;
/// off the ground — past `balance.letGo`, or a sole up past `balance.liftOff`: a jump, a throw —
/// its feet are let go of: they leave from where they stand, carried with the body, and stand anew
/// where they come down, a leg let go of coming to hang under it over `balance.hang`, `feet`
/// whether an act asks anything of them. A planted sole rising off its ground faster than a fall
/// from `balance.liftOff` under `pull` lands — thrown, never by a step nor an act's ask — is let go
/// of at once, its ground's own motion aside: it would be past that height before it was read
/// again, its holds damping the throw meanwhile; every sole so let go of, it touches none from
/// this step. Whether a sole touches.
bool feetDown(Rig &rig, Vec3 up, Polygon &support, bool feet, float pull, float dt) {
  Reflexes &r = rig.reflexes;
  bool touching = plantFeet(rig, up, support, feet);
  r.unsupported = touching ? 0 : r.unsupported + dt;
  float hang = rig.tuned[TUNE_BALANCE_HANG], letGoAfter = rig.tuned[TUNE_BALANCE_LET_GO], liftOff = rig.tuned[TUNE_BALANCE_LIFT_OFF];
  float leaving = std::sqrt(2 * pull * liftOff);
  Vec3 floor = (r.afoot & AFOOT_RIDES) ? r.floorVelocity : Vec3::sZero();
  bool thrown = false;
  for (Leg &leg : r.legs) {
    if (!leg.planted) {
      leg.hang = std::min(1.0f, leg.hang + dt / hang);
      continue;
    }
    bool leaves = !feet && (rig.parts[size_t(soleOf(leg))].speed - floor).Dot(up) > leaving;
    if (!leaves && !(!touching && (r.unsupported > letGoAfter || lifted(rig, leg, up) > liftOff))) continue;
    letGo(leg, ankleNow(rig, leg), r.own);
    thrown = thrown || leaves;
  }
  if (thrown && touching && !r.legs[0].planted && !r.legs[1].planted) {
    touching = false;
    r.unsupported = dt;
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
  Vec3 asked = r.aimedLast ? aimedBefore(chest, chest.centre) - pelvis.aimBefore - pelvis.aimBeforeTurn * pelvis.centre
                           : clipAt(chest, chest.centre) - clipAt(pelvis, pelvis.centre);
  if (now.IsNearZero(1e-8f) || asked.IsNearZero(1e-8f)) return 1;
  return now.Normalized().Dot(asked.Normalized());
}

/// Reads the pendulum of `rig` at this step into `at` (its `up` set): the centre of mass and the
/// animation's across up, its rate from the centre's height over the soles under gravity's `pull`,
/// and that pull. Returns the balance's reference: the animation's centre carried to where the
/// feet stand.
Vec3 pendulumOf(const Rig &rig, Pendulum &at, float pull) {
  const Reflexes &r = rig.reflexes;
  at.pull = pull;
  Vec3 sum = Vec3::sZero(), stance = Vec3::sZero(), stanceClip = Vec3::sZero();
  for (const RagdollPartState &part : rig.parts) sum += clipAt(part, part.centre) * part.mass;
  at.clipCentre = sum / r.mass;
  at.centre = flat(r.centre, at.up);
  float ground = 0;
  for (const Leg &leg : r.legs) {
    stance += leg.planted ? leg.ankle : ankleNow(rig, leg);
    stanceClip += ankleClip(rig, leg);
    const RagdollPartState &sole = rig.parts[soleOf(leg)];
    ground += 0.5f * lowestNow(sole, at.up);
  }
  at.omega = omegaOf(r, r.centre.Dot(at.up) - ground, pull);
  return flat(at.clipCentre + (stance - stanceClip) * 0.5f, at.up);
}

/// What standing steady — slower than `balance.steadySpeed` over the floor it stands on, `moving`
/// across up — ends, once, as it has stood so for `balance.steadyTime`: the stagger and a catch no
/// step answered — a step, which alone starts them, stands it unsteady again —; and a teeter, which
/// ends too once the body's weight is back from the edge, its capture point `xi` the teeter's lean
/// and reach (`teeterLean`, `teeterHolds`) behind it for `teeter.back`, still moving or not, a step
/// back on its way or not: with both feet at the edge that point stands past their heels.
void steadied(Rig &rig, Vec3 xi, float out, Vec3 moving, Vec3 up, float dt) {
  Reflexes &r = rig.reflexes;
  float speed = rig.tuned[TUNE_BALANCE_STEADY_SPEED], time = rig.tuned[TUNE_BALANCE_STEADY_TIME];
  bool steady = r.swing < 0 && out <= 0 && moving.LengthSq() < speed * speed;
  float was = r.steady;
  r.steady = steady ? r.steady + dt : 0;
  if (r.steady > time && was <= time) {
    r.steps = 0;
    r.tripped = false;
    r.bits &= ~uint32_t(RAGDOLL_STATUS_STUMBLING);
  }
  if (!r.edged) return;
  float behind = flat(r.edge - xi, up).Dot(r.edgeOut) - (rig.tuned[TUNE_TEETER_LEAN] + rig.tuned[TUNE_TEETER_REACH]) * r.teeter;
  r.backed = behind > 0 ? r.backed + dt : 0;
  if (r.steady > time || r.backed > rig.tuned[TUNE_TEETER_BACK]) endTeeter(rig);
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
/// the arms' as they come up to speed (`windmill.accel`), over the body's `weight`. A 68 kg body
/// whose 39 kg trunk has its centre 0.52 m over the hips and whose arms weigh 10 kg each takes
/// 5.4 kg·m² by its trunk, 16 N·m·s at 3 rad/s over a 6 cm lever, and 1.6 kg·m² by its arms,
/// 10 N·m·s at 6.3 rad/s over 10 cm more.
struct Momentum {
  float trunk, all, lever;
};
Momentum momentumOf(const Rig &rig, Vec3 way, Vec3 bent, Vec3 up, float omega, float weight) {
  const Reflexes &r = rig.reflexes;
  float speed = rig.tuned[TUNE_BALANCE_HIP_SPEED], share = bent.Length(), trunk = r.trunkInertia * speed * r.balance;
  float lever = 0, most = rig.tuned[TUNE_BALANCE_HIP_BEND];
  if (speed > 0 && share > 0)
    lever = trunk * speed / most * share * (1 - std::exp(-omega * most * share / speed));
  float arms = r.armsInertia * r.windmill * smooth(r.circle), tips = 0;
  // The arms circle about the axis they last circled about — at an edge, the one the body tips
  // over, to its front or to its side (`ragdollWindmill.cpp`): what they take about the axis the
  // body tips over, in the way it tips, alone helps it.
  if (arms > 0) tips = r.windmillAxis.Dot(up.Cross(way).NormalizedOr(Vec3::sZero()));
  lever += arms * rig.tuned[TUNE_WINDMILL_ACCEL] * std::max(0.0f, r.windmillWay * tips);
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
/// took goes back at `balance.straighten` of the lever they spend it at along the way it was taken
/// (`momentumOf`, the stance's `front` and its pendulum `at`), the soles pressing that much further
/// that way — halved till the feet hold it, none past them —, so the force's line stays where `want`
/// asks it and the capture point keeps its way.
void giveBack(Rig &rig, const Polygon &support, Vec3 want, Vec3 front, const Pendulum &at, float weight, float dt) {
  Reflexes &r = rig.reflexes;
  float taken = r.taken.Length();
  if (taken <= 0) return;
  Vec3 way = r.taken / taken, nearest;
  float shift = rig.tuned[TUNE_BALANCE_STRAIGHTEN] * momentumOf(rig, way, bendWay(rig, way, front), at.up, at.omega, weight).lever;
  for (int k = 0; k <= GIVE_HALVINGS; ++k, shift *= 0.5f)
    if (outside(support, want + way * shift, at.up, nearest) <= support.pad) {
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
  Vec3 change = up.Cross(toward.NormalizedOr(Vec3::sZero())) * (rig.tuned[TUNE_BALANCE_HIP_BEND] * share) - r.hips;
  float most = rig.tuned[TUNE_BALANCE_HIP_SPEED] * dt, far = change.Length();
  r.hips += far > most ? change * (most / far) : change;
  float bent = r.hips.Length();
  Quat bend = bent < 1e-6f ? Quat::sIdentity() : Quat::sRotation(r.hips / bent, bent);
  if (r.fold > 0)
    if (Vec3 over = up.Cross(front); !over.IsNearZero()) bend = (bend * Quat::sRotation(over.Normalized(), r.fold)).Normalized();
  // Then what an act bends it by, about its own axis across up (`Acts::bend`).
  if (float asked = r.acts.live.any() ? r.acts.bend.Length() : 0.0f; asked > 1e-6f)
    bend = (Quat::sRotation(r.acts.bend / asked, asked) * bend).Normalized();
  return bend;
}

/// The balance of a standing body over a step of `dt`: false when it is lost.
bool balance(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  Pendulum at;
  at.up = upward();
  Polygon support;
  // Held back at an edge, it leans its weight away from it (`ragdollEdge.cpp`); an act leans it
  // its own way, and may leave it part of its weight (`Acts::lean`, `Acts::weigh`); an act on its
  // feet asks what it asks of them (`FeetAsk`).
  bool acting = r.acts.live.any(), feet = acting && r.acts.feet.asked;
  // Its planted soles go with what moves them: a floor that moves, their own slide
  // (`ragdollGround.cpp`) — on still ground that holds them, nothing to ask.
  if (r.afoot & AFOOT_RIDES) rideGround(rig, at.up, dt);
  // No sole down, a step on its way or not, counts toward the fall: a step leaves from a foot.
  float pull = pullOn(rig);
  bool touching = feetDown(rig, at.up, support, feet, pull, dt);
  if (trunkTilt(rig) < rig.tuned[TUNE_BALANCE_UPRIGHT]) return false;
  // Off the ground it still lands on its feet from a drop its legs take (`fall.land`): lost once
  // no foot has been down for longer than a fall from that height lasts, never sooner than
  // `balance.aloft` — a hop past, at once when a lift or its own grip holds it up, it waits for no
  // landing, nor when it was thrown up faster than a fall from that height lands: the speed it left
  // the ground at, its speed up now and what its weight has taken of it since. Asked to hop
  // (`act('hop')` in the air, `FeetAsk::keep`), it waits its flight out however high: up to its top
  // at the speed it left at, then down past where it left by `fall.land`.
  if (r.unsupported > rig.tuned[TUNE_BALANCE_ALOFT]) {
    float land = 2 * rig.tuned[TUNE_FALL_LAND], thrown = r.velocity.Dot(at.up) + pull * r.unsupported, g = std::max(pull, 1e-3f);
    bool hop = feet && (r.acts.feet.keep[0] || r.acts.feet.keep[1]);
    bool waits = !r.acts.borne && !hangs(rig) && (hop || thrown <= 0 || thrown * thrown <= land * pull);
    float rise = hop ? std::max(thrown, 0.0f) / g : 0.0f;
    if (!waits || r.unsupported > (hop ? rise + std::sqrt(rise * rise + land / g) : std::sqrt(land / g))) return false;
  }
  Vec3 reference = pendulumOf(rig, at, pull) + teeterLean(rig), within;
  if (acting) reference += r.acts.lean;
  // Its weight is asked no further than its feet hold it: leant past them it would never stand
  // steady, and a teeter never end.
  float leant = rig.tuned[TUNE_BALANCE_LEAN_WITHIN] * support.pad;
  if (float off = outside(support, reference, at.up, within); touching && off > leant)
    reference = within + (reference - within) * (leant / off);
  // The acts on its feet bring it toward the points they ask (`FeetAsk::over`), their mean by
  // their shares, wholly at most, as far past its feet as that is: over the sole it stands on;
  // ahead along its walk — it never stands steady, its steps catch it.
  if (float share = feet ? r.acts.feet.overShare : 0.0f; share > 0)
    reference += (r.acts.feet.over / share - reference) * std::min(share, 1.0f);
  // Its capture point in the frame of the floor it stands on: from its velocity over that floor.
  bool rides = (r.afoot & AFOOT_RIDES) && r.rode;
  Vec3 moving = flat(rides ? r.velocity - r.floorVelocity : r.velocity, at.up), xi = at.centre + moving / at.omega;
  // What pushes it steadily (`Acts::push`, none with no act) — and a floor's acceleration under
  // it, which pushes it the other way in that floor's frame (`Reflexes::floorFelt`) — carries a
  // pendulum as a centre a/ω² further along the push would be: its capture point is read there, so
  // it leans into the push by as much — no further than `lean.into`: past it the push carries it,
  // and it steps.
  if (acting || rides) {
    Vec3 carried = (r.acts.push - r.floorFelt) / Square(at.omega);
    float far = carried.Length(), most = rig.tuned[TUNE_LEAN_INTO];
    xi += far > most ? carried * (most / far) : carried;
  }
  // As the acts on its feet read it (`ragdollActsStand.cpp`), asked of it at the step before: from
  // its centre, and from where it means it — what presses it past its own walk (`Reflexes::pressed`).
  if (feet) {
    r.capture = xi - at.centre;
    r.pressed = xi - reference;
  }
  // The centre of pressure: the capture point driven to the reference, within the soles; past
  // them, the line of the ground's force goes on while its trunk and arms take the momentum.
  Vec3 want = xi + (xi - reference), nearest, caught, front = facing(rig, at.up);
  float weight = r.loaded * pull, beyond = outside(support, want, at.up, nearest);
  Vec3 way = (want - nearest).NormalizedOr(Vec3::sZero());
  // Walking (`FeetAsk::upright`), its trunk takes none: it answers by its feet alone — what it took
  // before, it still gives back as it straightens (`giveBack`, `hipBend`).
  Momentum held = momentumOf(rig, way, bendWay(rig, way, front), at.up, at.omega, weight);
  Momentum taking = feet && r.acts.feet.upright ? Momentum{0, 0, 0} : held;
  Vec3 pressure = !touching || beyond <= support.pad
                    ? want
                    : nearest + way * (support.pad + spend(rig, taking, beyond - support.pad, way, weight, dt));
  float out = outside(support, xi, at.up, caught) - support.pad, slack = rig.tuned[TUNE_STEP_SLACK];
  // Its capture point past what its feet and that momentum bring back, it steps a reaction later
  // (`body.reaction`) — at once when it already stumbles —, from a foot on the ground: the reaction
  // runs on while a foot hops. With no step to take it is lost — at once when none would catch it,
  // its reaction is to what it can answer —, unless an edge holds it back and its weight is not yet
  // over it.
  bool past = r.swing < 0 && out > slack && out > brought(rig, taking, at.omega, weight) + slack;
  // An asked hop's flight (`FeetAsk::keep`, no sole down) is no reaction's: it comes down where its
  // flight takes it, both feet together. Counted through it, its 0.25 s flight answered its first
  // sole down with a step at once, the other leg swung up as it landed and the body sank on one.
  bool flies = feet && !touching && (r.acts.feet.keep[0] || r.acts.feet.keep[1]);
  r.reacting = past && !flies ? r.reacting + dt : 0;
  bool steps = past && touching && (r.steps > 0 || r.reacting > reactionOf(rig));
  bool answered = !past || !touching || (steps ? startStep(rig, xi, at) : canStep(rig, xi, at));
  if (!answered && !teeterHolds(rig, out)) return false;
  if (r.swing >= 0) swingStep(rig, xi, at, dt);
  steadied(rig, xi, out, moving, at.up, dt);
  // Its capture point and the pressure it asks within its feet, its trunk straightens.
  if (touching && r.swing < 0 && out <= 0 && beyond <= support.pad) giveBack(rig, support, want, front, at, weight, dt);
  Quat bend = hipBend(rig, held.trunk, front, at.up, dt);
  // Its pose is held about its centre: across up on its feet, at the level they stand
  // (`Reflexes::level`); whole off the ground, where nothing but its weight moves it.
  Vec3 shift = r.own - at.clipCentre;
  Quat turn = stanceTurn(r, at.up);
  // What its ground asks of the step, as a step come down at this one left it (`swingStep`).
  uint8_t afoot = r.afoot;
  for (int s = 0; s < 2; ++s) {
    Leg &leg = r.legs[s];
    readKnee(rig, leg);
    // A planted foot on a slope lies on the ground under it (`fitFoot`), read once a step.
    if ((afoot & AFOOT_SLOPE) && leg.planted && !leg.ground.level && leg.foot >= 0) r.laid[s] = fitFoot(rig, leg, at.up);
  }
  if (afoot & (AFOOT_WARY | AFOOT_RISEN)) {
    // Wary of its footing, it stands lower on its bent knees (`slip.crouch`).
    if (afoot & AFOOT_WARY) r.crouch += rig.tuned[TUNE_SLIP_CROUCH] * r.wary;
    // On its feet again from a landing, its legs give, then rise (`ragdollRoll.cpp`); legs that
    // push no more than its weight give way.
    if (afoot & AFOOT_RISEN) {
      float push = legsPush(rig, pull);
      if (push <= 0) return false;
      r.crouch += landingCrouch(rig, push, dt);
    }
  }
  float drop = aimStance(rig, at, touching ? flat(shift, at.up) + at.up * r.level : shift, turn, bend);
  if (drop - r.crouch > rig.tuned[TUNE_BALANCE_DROP_LOST] * legLength(r)) return false;
  float swingHold = rig.tuned[TUNE_STEP_HOLD];
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    part.carry = touching ? 1.0f : 0.0f;
    if (r.swing >= 0 && part.leg == r.swing) part.driveHold *= swingHold;
  }
  // The ground pushes through the soles on it alone (`pushOffGround`), as far as their grip on it
  // holds (`gripGround`): past it they slide. Leaning less than every sole that grips holds
  // (`Reflexes::holds`) by what it feels of it (`slip.felt`), none sliding nor wary, it gives the
  // push as asked: no sole is looked at.
  if (touching) {
    Vec3 accel = (at.centre - pressure) * (at.omega * at.omega);
    float felt = rig.tuned[TUNE_SLIP_FELT];
    bool holds = !(afoot & (AFOOT_RIDES | AFOOT_WARY)) && accel.LengthSq() * (felt * felt) <= Square(r.holds * pull);
    pushOffGround(rig, holds ? accel : gripGround(rig, accel, pressure, at, dt), pressure, at.up, pull, Pusher::Stance);
  }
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
    Vec3 hip = aimedAt(hips, thigh.onParent) - aimedBefore(hips, thigh.onParent);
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
/// about `axis` through `pivot` as they stand at rest (`RagdollPartState::restAt`), kg·m²: each a
/// rod its capsule long, less what their own centre's turn about the pivot leaves to the rest of the
/// body, which turns back the other way (two bodies turning about their common centre). A part torn
/// off weighs none (`ragdollTear.cpp`).
template <typename In>
float turnedInertia(const Rig &rig, In in, Vec3 pivot, Vec3 axis) {
  float inertia = 0, mass = 0;
  Vec3 sum = Vec3::sZero();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    if (!in(int(i))) continue;
    const RagdollPartState &part = rig.parts[i];
    Quat turn = part.restTurn;
    Vec3 arm = part.restAt + turn * part.centre - pivot, line = turn * (part.endA - part.endB);
    float length = line.Length() + 2 * part.radius, along = line.NormalizedOr(axis).Dot(axis);
    inertia += part.mass * (arm.LengthSq() - Square(arm.Dot(axis)) + length * length * (1 - along * along) / 12);
    sum += arm * part.mass;
    mass += part.mass;
  }
  Vec3 centre = mass > 0 ? sum / mass : Vec3::sZero();
  return std::max(inertia - mass * mass * (centre.LengthSq() - Square(centre.Dot(axis))) / rig.reflexes.mass, 0.0f);
}

}  // namespace

void mapMoments(Rig &rig) {
  Reflexes &r = rig.reflexes;
  const RagdollPartState &pelvis = rig.parts[size_t(r.pelvis)];
  // The trunk — every part but the pelvis and the legs — bends forward about the hips, across the
  // pelvis's right.
  auto trunk = [&](int i) { return i != r.pelvis && rig.parts[i].leg < 0; };
  Quat hips = pelvis.restTurn;
  r.trunkInertia = turnedInertia(rig, trunk, pelvis.restAt, hips * r.right);
  r.armsInertia = 0;
  for (const Arm &arm : r.arms) {
    if (arm.lower < 0) continue;
    // Circling, an arm turns about its shoulder across its own line: about the pelvis's right off
    // that line — its front for an arm held out along the right.
    const RagdollPartState &upper = rig.parts[arm.upper];
    Quat turn = upper.restTurn;
    Vec3 shoulder = upper.restAt + turn * upper.joint, line = turn * (upper.tip - upper.joint);
    line = line.NormalizedOr(Vec3::sAxisX());
    Vec3 right = hips * r.right, front = hips * r.front;
    Vec3 aside = (front - line * front.Dot(line)).NormalizedOr(line.GetNormalizedPerpendicular());
    Vec3 across = (right - line * right.Dot(line)).NormalizedOr(aside);
    auto limb = [&](int i) { return ofArm(arm, i); };
    r.armsInertia += turnedInertia(rig, limb, shoulder, across);
  }
  // Its centre's, as what reads it reads the chest now — its centre's path cast to the ground
  // (`impactOf`): its bone's origin stands a half chest lower, which read a drop's feet 0.15 m
  // higher than they were.
  const RagdollPartState &chest = rig.parts[size_t(r.chest)];
  r.chestHeight = (chest.restAt + chest.restTurn * chest.centre).GetY() - rig.low;
}

void loseBalance(Rig &rig) {
  // A shot body's knees give first, where its feet still stand.
  bool kneels = rig.mode == RAGDOLL_ACTIVE && beginKneel(rig);
  leaveFeet(rig);
  rig.reflexes.bits |= RAGDOLL_STATUS_LOST;
  // Else a low wall in its way takes it over.
  if (rig.mode == RAGDOLL_ACTIVE && !kneels) meetWall(rig);
}

void forgetStance(Rig &rig) {
  Reflexes &r = rig.reflexes;
  r.time = r.slow = 0;
  r.swing = -1;
  for (Leg &leg : r.legs) leg.planted = false;
  // The level its feet stood at is not the one it stands up at: its model is put where it rises.
  r.level = 0;
  r.hips = r.taken = Vec3::sZero();
  r.unbraced = r.guard = r.reacting = r.circle = 0;
  rig.aimed = false;
  endTeeter(rig);
  // What stood under its feet is no more: no catch to answer, no floor, no footing.
  forgetGround(r);
  // A landing it was rising from is over; the next is read afresh (`ragdollRoll.cpp`).
  r.landing = Landing{};
}

void leaveFeet(Rig &rig) {
  Reflexes &r = rig.reflexes;
  r.phase = Phase::Falling;
  forgetStance(rig);
  r.bits &= ~uint32_t(RAGDOLL_STATUS_STUMBLING);
  for (Leg &leg : r.legs) leg.anchored = false;
}

void stand(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  // Nothing weighs without gravity: there is no balance to keep, and its pendulum has no rate.
  bool balancing = r.balance > 0 && legsSimulated(rig) && world().system->GetGravity().LengthSq() > 1e-6f;
  // Wary of its footing (`ragdollGround.cpp`), it spreads its arms.
  bool posing = r.shot.time >= 0 || targetsRun(rig) || r.acts.live.any() || (r.afoot & AFOOT_WARY);
  // Its balance let go of — the reflex set to 0, its legs taken back by the animation —, its trunk
  // gives back no momentum it took; the step it was taking and the feet it stood on are no more:
  // it neither stumbles nor teeters, nor rides a floor or minds its footing — what only its balance
  // sets, forgotten once.
  if (!balancing) {
    r.hips = r.taken = Vec3::sZero();
    if (r.afoot || r.tripped) forgetGround(r);
  }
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
  // Held back at an edge its arms circle, coming to it and leaving it over `teeter.circle`.
  bool teetering = balancing && (r.bits & RAGDOLL_STATUS_TEETERING);
  if (teetering || r.circle > 0) {
    float rise = rig.tuned[TUNE_TEETER_CIRCLE];
    r.circle = teetering ? std::min(1.0f, r.circle + dt / rise) : std::max(0.0f, r.circle - dt / rise);
  }
  if (posing || r.circle > 0) {
    // Its arms' circling, their spread as it minds its footing, what its acts pose, then what the
    // page and a shot ask of its head and arms.
    if (r.circle > 0) windmillArms(rig, r.windmill * smooth(r.circle), dt, Pose::Aimed, upward());
    if (r.afoot & AFOOT_WARY) poseWary(rig);
    poseActs(rig, Pose::Aimed);
    poseTargets(rig, dt, Pose::Aimed);
    poseShot(rig, dt, Pose::Aimed);
    grabStep(rig, dt, Pose::Aimed);
  }
  // A head or an arm posed anew moved the pose's centre: it is set back under the body's, or what
  // holds the pose would push the body off its feet — past a planted leg's reach, it is lost.
  if (balancing && r.reposed && std::isinf(centreStance(rig, upward()))) return loseBalance(rig);
  anchorLegs(rig, dt);
  turnToAims(rig);
  // Its first step aimed — stood again (`standUp`), its balance taken anew —, each part's aim moves
  // as the part does, a planted sole's not at all: its holds carry on what it moves at, stopped no
  // harder than they pull — and a landing's no harder than its legs brake it —, never at once.
  if (!r.aimedLast)
    for (size_t i = 0; i < rig.parts.size(); ++i) {
      RagdollPartState &part = rig.parts[i];
      part.aimBefore = fixedPart(rig, int(i)) ? part.aim : part.aim - part.speed * dt;
      part.aimBeforeTurn = part.aimTurn;
    }
  rig.aimed = true;
}

}  // namespace trillion
