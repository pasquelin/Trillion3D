// The balance and its steps (`ragdollReflexes.h`, control law 1): the linear inverted pendulum
// over the support polygon of the planted feet, its centre of pressure set from the capture point,
// the pose held about the centre of mass, the legs reaching their ankles, a step when the capture
// point leaves the feet (`ragdollStep.cpp`), the stance closed once its steps caught it, the fall
// when no step catches it.
#include "ragdollArms.h"
#include "ragdollScene.h"
#include "ragdollStep.h"

#include <Jolt/Physics/Collision/BroadPhase/BroadPhaseQuery.h>

using namespace JPH;

namespace trillion {

namespace {

/// How many times the pressure that gives the trunk's momentum back is halved to stand within the
/// feet before none is given (`giveBack`).
constexpr int GIVE_HALVINGS = 3;
/// The halvings that find how far along its line the pressure that brings the capture point onto
/// the sole that stays reaches within the soles (`closingOver`): to a 256th of that line.
constexpr int PRESS_HALVINGS = 8;
/// How far a planted leg's centre follows its hip, a share, as the stance's first move reckons it —
/// a two-bone leg reaching its ankle anew carries its centre about half as far as its hip; each
/// move after is sized by how far the one before carried the pose's centre (`centreStance`).
constexpr float PLANTED_FOLLOWS = 0.5f;
/// How near the pose's centre of mass is set to the body's own across up, metres, and the most
/// moves that set it there (`centreStance`). What the holds give the body across up is taken back
/// (`applyDrive`): however far off its centre the pose stands, they push it nowhere. Off by as
/// much, its legs are aimed to reach their planted ankles from hips that far from its own, its
/// trunk held that far from where they hold its pelvis: within a millimetre, one pose.
constexpr float CENTRED = 1e-3f;
constexpr int CENTRE_MOVES = 6;
/// The pelvis's drop past a planted leg's reach (`dropToReach`): none would reach, the balance is
/// lost; and what no height found yet stands at.
constexpr float UNREACHED = std::numeric_limits<float>::infinity();

/// Whether part `i` is the leg's of a planted leg or of the swinging one: it reaches its ankle's
/// aim (`Leg::ankle`) from the hip, wherever the hip goes.
bool reachingPart(const Rig &rig, int i) {
  int s = rig.parts[i].leg;
  return s >= 0 && (rig.reflexes.legs[s].planted || s == rig.reflexes.swing);
}

/// How far the pelvis drops for a leg `length` long to reach, from its hip, an ankle `rise` under it
/// and `across` off it across up: none while it reaches it; past its length across, none does
/// (`UNREACHED`).
float reachDrop(float rise, float across, float length) {
  return across >= length ? UNREACHED : std::max(0.0f, rise - std::sqrt(length * length - across * across));
}

/// The pelvis's drop that lets leg `s` reach from its hip at `hip` — where the stance aims it,
/// lowered by nothing yet —, within `balance.legReach` of its length: a ready stance's knee, bent
/// some 23° (near straight, it would swing eleven times as far as its hip moves, bent so two and a
/// half). Planted, its ankle: past its length across up, a drop that loses the balance
/// (`UNREACHED`). Swinging, it bears nothing: what where it left asked goes as its foot is carried
/// (`swingDone`), and what where it lands asks (`Reflexes::swingTo`) comes as it is carried — from
/// none as it leaves, at the constant push its leg carries its foot at, whole as it lands: a
/// descent from rest at 2·d / T² over the step's time T, what a long step asks coming as the foot
/// goes out, not whole as it lands —, each no more than its knees hold (`balance.dropLost`) however
/// far from its hip: a foot leaving the ground 0.85 m behind its hip asked the pelvis 0.7 m lower
/// as it left, and the balance was lost by that drop; a landing just within its length asked it
/// down nearly its whole height, one just past it none, and the pelvis jumped as the one crossed
/// into the other. Asked as far from under its hip as its foot had gone across, through the
/// reach's square root, a landing's drop came nearly whole in the swing's last frames — a foot
/// carried at a constant push never slows as it lands —, faster than its weight brings its pelvis
/// down (`roomUnder`): put back on its animation 3 cm higher and shoved, a body stood on soles
/// 0.091 and 0.088 m over the ground after its steps, where it had stood on 0.079. None for a leg
/// neither planted nor swinging.
float legDrop(const Rig &rig, int s, Vec3 hip, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  const Leg &leg = r.legs[s];
  float length = rig.tuned[TUNE_BALANCE_LEG_REACH] * legOf(leg);
  if (leg.planted) return reachDrop((hip - leg.ankle).Dot(up), flat(hip - leg.ankle, up).Length(), length);
  if (s != r.swing) return 0;
  float done = swingDone(rig), most = rig.tuned[TUNE_BALANCE_DROP_LOST] * legLength(r);
  Vec3 from = hip - r.swingFrom, to = hip - r.swingTo;
  float left = std::min(reachDrop(from.Dot(up), flat(from, up).Length(), length), most) * (1 - done);
  return std::max(left, std::min(reachDrop(to.Dot(up), flat(to, up).Length(), length), most) * done);
}

/// Where the stance aims leg `s`'s hip: on the part its thigh hangs from.
Vec3 hipAimed(const Rig &rig, int s) {
  const RagdollPartState &thigh = rig.parts[rig.reflexes.legs[s].thigh];
  return aimedAt(rig.parts[thigh.parent], thigh.onParent);
}

/// The pelvis's drop that lets both legs reach (`legDrop`) from their hips as aimed, moved across
/// by `by`, past the `lowered` they were lowered by already.
float dropToReach(const Rig &rig, Vec3 up, Vec3 by, float lowered) {
  float drop = 0;
  for (int s = 0; s < 2; ++s) drop = std::max(drop, legDrop(rig, s, hipAimed(rig, s) + by + up * lowered, up) - lowered);
  return drop;
}

/// What its planted legs alone ask the pelvis down by (`legDrop`) — leg `without` aside —, their
/// hips as aimed and lowered by `lowered`: what its knees bear — a leg in the air asks its pelvis
/// down, and gives way under nothing.
float borneDrop(const Rig &rig, Vec3 up, float lowered, int without = -1) {
  float drop = 0;
  for (int s = 0; s < 2; ++s)
    if (s != without && rig.reflexes.legs[s].planted) drop = std::max(drop, legDrop(rig, s, hipAimed(rig, s) + up * lowered, up));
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

/// `part`'s joint, its parent turned `parentTurn` and the part as aimed: its turn from its frame on
/// the parent to its frame on the part, as its constraint reads it (`twistOf`); and `line`, a unit
/// way in the world, in that frame on the parent: a turn of the part about that line turns the
/// joint about it (`swivelTo`), a turn of its parent the other way.
struct AimedJoint {
  Quat turn;
  Vec3 line;
};
AimedJoint aimedJoint(const RagdollPartState &part, Quat parentTurn, Vec3 line) {
  Quat from = intoJoint(part, parentTurn);
  return {asJoint(part, from, part.aimTurn), from * line};
}

/// The least turn about `axis` (a unit vector in `joint`'s frame on its parent) that brings
/// `joint`'s twist (`twistOf`) within `least` to `most` (`swivelTo`): none within.
float intoTwist(Quat joint, Vec3 axis, float least, float most) {
  float twist = twistOf(joint);
  if (twist < least) return swivelTo(joint, axis, least);
  return twist > most ? swivelTo(joint, axis, most) : 0.0f;
}

/// `by`, a turn of a planted leg's thigh about its own line (`twistDown`), cut to what its knee —
/// its joint `knee` on the thigh as aimed, its calf `calf` held — twists within its range, or as
/// far past it as aimed: the thigh turned, the knee twists the other way about the thigh's line,
/// one way all round (`twistRate`), and the thigh's turn its own way that brings the knee to the
/// end it twists toward bounds `by` — none when that turn stands the other way, the end then past a
/// half turn of `by`'s own, so a knee free to twist all round is bounded by nothing near. A knee
/// the thigh's turn twists nowhere bounds nothing.
float withinKnee(const RagdollPartState &calf, const AimedJoint &knee, float by) {
  float bent = twistOf(knee.turn), rate = twistRate(knee.turn, -knee.line);
  if (rate == 0) return by;
  float end = by * rate > 0 ? std::max(calf.twistMax, bent) : std::min(calf.twistMin, bent);
  float stop = end == bent ? 0.0f : swivelTo(knee.turn, -knee.line, end);
  if (stop * by < 0) return by;
  return by > 0 ? std::min(by, stop) : std::max(by, stop);
}

/// Takes down planted `leg` what its pelvis's aim is turned past its hip's twist, its sole aimed
/// as planted: its thigh turned about its own line — its knee where it is aimed — the least that
/// brings its hip's twist within its range — or as far past it as with its parent as the
/// animation turns it —, no further than its knee twists (`withinKnee`), its calf held; what its
/// knee cannot take is left to its hip. None while its pelvis is aimed as the animation turns it —
/// a stance no shot's spin turns (`stanceTurn`).
void twistDown(Rig &rig, const Leg &leg) {
  RagdollPartState &thigh = rig.parts[leg.thigh];
  const RagdollPartState &calf = rig.parts[leg.calf], &hips = rig.parts[thigh.parent];
  if (hips.aimTurn == hips.atTurn) return;
  Vec3 line = (thigh.aimTurn * (thigh.tip - thigh.joint)).NormalizedOr(Vec3::sZero());
  if (line.IsNearZero()) return;
  float held = twistOf(aimedJoint(thigh, hips.atTurn, line).turn);
  AimedJoint hip = aimedJoint(thigh, hips.aimTurn, line);
  float by = intoTwist(hip.turn, hip.line, std::min(thigh.twistMin, held), std::max(thigh.twistMax, held));
  if (by == 0) return;
  by = withinKnee(calf, aimedJoint(calf, thigh.aimTurn, line), by);
  if (by != 0) aimAt(thigh, aimedAt(thigh, thigh.joint), (Quat::sRotation(line, by) * thigh.aimTurn).Normalized());
}

/// Aims `leg` from its hip, aimed with its parent, to `goal`, its knee bending as the animation's
/// (`readKnee`; toward `front` when the animation's leg is straight); its foot turned `footTurn`;
/// planted, what its pelvis is turned past its hip's twist taken down it (`twistDown`).
void aimLeg(Rig &rig, const Leg &leg, Vec3 goal, Quat footTurn, Vec3 front) {
  RagdollPartState &thigh = rig.parts[leg.thigh], &calf = rig.parts[leg.calf];
  Vec3 hip = aimedAt(rig.parts[thigh.parent], thigh.onParent);
  Vec3 knee = middleJoint(hip, goal, leg.upper, leg.lower, leg.kneeBent ? leg.kneeWay : front);
  aimAt(thigh, hip, pointed(thigh, thigh.atTurn, knee - hip));
  aimAt(calf, knee, pointed(calf, calf.atTurn, goal - knee));
  if (leg.foot >= 0) aimAt(rig.parts[leg.foot], goal, footTurn);
  if (leg.planted) twistDown(rig, leg);
}

/// Where the foot named to close the stance (`Reflexes::closing`) is aimed, rolled on its toes
/// (`aimOnToes`): its leg (-1: none), its ankle's goal and its turn.
struct OnToes {
  int leg = -1;
  Vec3 goal = Vec3::sZero();
  Quat turn = Quat::sIdentity();
};

/// The aim of leg `s`'s planted foot, named to close its stance (`Reflexes::closing`), as its leg
/// rolls it onto its toes — its weight gone on over the other foot, its heel lifted —: turned as
/// far toes down from its planted turn, `planted`, as it stands now — along the line of its sole's
/// ends, from the one nearer its ankle to its toes, the farther —, its toes' end rolled as far
/// along the ground from where it stood, its ankle aimed where that roll carries it, up and on over
/// its toes, for its leg to reach (`aimLeg`). Its toes not down, or not on the ground (`Leg::on`:
/// past an edge they hang), it is aimed at its plant, turned as planted. Aimed flat at its plant
/// while its leg lifts its heel, the foot turns about its ankle, its toes down into the ground and
/// back along it: a footed body shoved harder pressed the toes of the foot it left behind 1.1 cm
/// into the ground and slid them some 2 cm back over the third of a second its heel rose 2.5 cm,
/// pitched 0.14 to 0.35 rad toes down, before it left.
OnToes aimOnToes(const Rig &rig, int s, Quat planted) {
  const Leg &leg = rig.reflexes.legs[s];
  const RagdollPartState &foot = rig.parts[leg.foot];
  Vec3 up = upward();
  int ahead = (foot.endA - foot.joint).LengthSq() > (foot.endB - foot.joint).LengthSq() ? 0 : 1;
  Vec3 toes = ahead == 0 ? foot.endA : foot.endB, line = toes - (ahead == 0 ? foot.endB : foot.endA);
  Vec3 was = planted * line, way = flat(was, up).NormalizedOr(Vec3::sZero());
  auto pitch = [&](Vec3 v) { return std::asin(Clamp(v.NormalizedOr(Vec3::sZero()).Dot(up), -1.0f, 1.0f)); };
  float rolled = pitch(was) - pitch(foot.nowTurn * line);
  if (rolled <= 0 || way.IsNearZero() || !(leg.on & (1u << ahead))) return {s, leg.ankle, planted};
  Quat turn = (Quat::sRotation(up.Cross(way), rolled) * planted).Normalized();
  Vec3 stood = leg.ankle + planted * (toes - foot.joint) + way * (foot.radius * rolled);
  return {s, stood - turn * (toes - foot.joint), turn};
}

/// The turn `r`'s planted leg `s` stands its foot at: laid on the slope under it
/// (`Reflexes::laid`), else as planted (`Leg::footTurn`).
Quat plantedTurn(const Reflexes &r, int s) {
  const Leg &leg = r.legs[s];
  return (r.afoot & AFOOT_SLOPE) && !leg.ground.level ? r.laid[s] : leg.footTurn;
}

/// The aim of the foot named to close `rig`'s stance, rolled on its toes (`aimOnToes`), read once
/// for the stance's aims: neither its hips' moves (`centreStance`) nor its legs' aims anew from
/// them (`aimLegs`) change what that foot stands on nor how it is turned; none (`OnToes::leg` -1)
/// where no foot is named, planted.
OnToes namedOnToes(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  if (r.closing < 0) return {};
  const Leg &leg = r.legs[r.closing];
  return leg.planted && leg.foot >= 0 ? aimOnToes(rig, r.closing, plantedTurn(r, r.closing)) : OnToes{};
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
/// the one named to close rolled on its toes as its leg lifts its heel, as `toes` aims it
/// (`namedOnToes`), and the swinging one, its foot as the animation's —, and the others hanging
/// under the pelvis as the animation holds them from it, turned with it — or as an act on its feet
/// holds them up (`heldLeg`) —, one let go of coming there from where its ankle stood, carried with
/// the body (`Leg::loose`), as it hangs (`Leg::hang`): from rest, never in a jump.
void aimLegs(Rig &rig, const OnToes &toes) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &pelvis = rig.parts[r.pelvis];
  Vec3 front = pelvis.aimTurn * r.front;
  Quat turned = pelvis.aimTurn * pelvis.atTurn.Conjugated();
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    Quat animated = leg.foot < 0 ? Quat::sIdentity() : rig.parts[leg.foot].atTurn;
    if (leg.planted || s == r.swing) {
      // The foot named to close rolls on its toes as its leg lifts its heel (`aimOnToes`).
      if (toes.leg == s) aimLeg(rig, leg, toes.goal, toes.turn, front);
      else aimLeg(rig, leg, leg.ankle, leg.planted && leg.foot >= 0 ? plantedTurn(r, s) : animated, front);
      continue;
    }
    Vec3 hung = pelvis.aim + turned * (ankleClip(rig, leg) - pelvis.at), from = r.own + leg.loose;
    Quat foot = turned * animated;
    if ((r.acts.live & STAND).any()) hung = heldLeg(rig, s, hung, from, turned, foot);
    aimLeg(rig, leg, from + (hung - from) * smooth(leg.hang), foot, front);
  }
}

/// Whether hand `s` of `r` is one a stance stood up from its pose on (`standUp`) and still bears
/// with its soles (`Landing::hands`, `handsBear`): its arm reaches where it stands on the ground,
/// as a held hand's reaches its point (`centreStance`).
bool bearsDown(const Reflexes &r, int s) { return (r.landing.hands & (1u << s)) != 0; }

/// Moves the aims so that their centre of mass is the body's own, across up, within `CENTRED` —
/// the pose held where the body stands, its legs reaching their planted ankles from its own hips;
/// a part held by none counted where it stands —: every part but the legs that reach their ankles'
/// aims, which reach them anew from the hips as
/// moved, lowered as far as that reach then asks, never raised; the arms whose hands are held at a
/// point, or bear on the ground (`bearsDown`), reach it anew from the shoulders as moved. A leg or
/// an arm reaching anew carries its own
/// centre some way as far as its hip or shoulder: the first move reckons it half
/// (`PLANTED_FOLLOWS`), each after by the share of the move before that the pose's centre followed
/// along it — no less than the parts moved whole carry, no more than all of it —, till it is
/// centred or `CENTRE_MOVES` are made. Returns how far it lowered the pelvis, past the `dropped` it
/// was lowered by already — never past the `room` its weight lets it come down by at this step
/// (`roomUnder`), as far under its pose as aimed: lowered no further, its legs reach for their
/// ankles from hips that high —: past a planted leg's length across up, the drop that loses the
/// balance, none made. The foot named to close is aimed rolled on its toes as `toes` holds it
/// (`namedOnToes`), read once for all those moves.
float centreStance(Rig &rig, Vec3 up, float dropped, float room, const OnToes &toes) {
  Reflexes &r = rig.reflexes;
  std::vector<RagdollPartState> &parts = rig.parts;
  bool held[2] = {handHeld(rig, 0) || bearsDown(r, 0), handHeld(rig, 1) || bearsDown(r, 1)};
  // A part no hold draws to its aim — an arm hanging from its grip (`holdGrip`), a part the page
  // holds by none — is moved by none: it counts where it stands, and goes with no aim. Counted where
  // it is aimed, the others would be held as far off where the body stands as it stands from it.
  auto unheld = [&](int i) { return parts[size_t(i)].driveHold <= 0; };
  float follows = 0, loose = 0;
  for (size_t i = 0; i < parts.size(); ++i) {
    if (unheld(int(i))) loose += parts[i].mass;
    else if (reachingPart(rig, int(i))) follows += parts[i].mass;
  }
  for (int s = 0; s < 2; ++s)
    for (int i : {r.arms[s].upper, r.arms[s].lower, r.arms[s].hand})
      if (held[s] && i >= 0 && !unheld(i)) follows += parts[size_t(i)].mass;
  // The pose's own centre is set under the parts' own: what the body carries is no part of it. How
  // far the body's own stands from it, across up, summed from the body's own: near it, no world
  // coordinate summed.
  auto off = [&]() {
    Vec3 sum = Vec3::sZero();
    for (size_t i = 0; i < parts.size(); ++i) sum += ((unheld(int(i)) ? parts[i].nowCentre : aimedAt(parts[i], parts[i].centre)) - r.own) * parts[i].mass;
    return flat(sum / -r.mass, up);
  };
  // Centred within `CENTRED`, or as near as the floats the body stands at in the world tell apart.
  float near = std::max(CENTRED, 4 * std::numeric_limits<float>::epsilon() * r.own.Length());
  float whole = std::max(r.mass - follows - loose, 1e-3f) / r.mass;
  float gain = r.mass / std::max(r.mass - (1 - PLANTED_FOLLOWS) * follows - loose, 1e-3f), lowered = 0;
  Vec3 left = off();
  for (int k = 0; k < CENTRE_MOVES && left.LengthSq() >= near * near; ++k) {
    Vec3 across = left * gain;
    float drop = dropToReach(rig, up, across, dropped + lowered);
    if (std::isinf(drop)) return drop;
    drop = std::min(drop, std::max(room - dropped - lowered, 0.0f));
    lowered += drop;
    Vec3 move = across - up * drop;
    for (size_t i = 0; i < parts.size(); ++i)
      if (!reachingPart(rig, int(i))) parts[i].aim += move;
    aimLegs(rig, toes);
    for (int s = 0; s < 2; ++s)
      if (held[s]) reachAgain(rig, r.arms[s], move);
    Vec3 now = off();
    gain = 1 / Clamp((left - now).Dot(across) / across.LengthSq(), whole, 1.0f);
    left = now;
  }
  return lowered;
}

/// Aims every part but the legs' as the animation holds it, moved across up by `shift`, turned by
/// `turn` — a shot's spin about up (`Shot::turned`), after the lean a stance stood up from its pose
/// keeps (`stanceLean`): its pelvis with its trunk — and the trunk bent by `bend`, about the pelvis
/// — no leg's part —; a pelvis the animation moves keeps to it, what hangs from it turning.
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

/// The least drop its legs' reach may aim the pelvis at, `was` the one they aimed it at a step of
/// `dt` before and `asked` the one they ask now: rising, it comes up at the rate its pendulum falls
/// at, `omega` — the rise still to come shrinks as e^(−ω·t), slowing at ω²·h, under its weight's g
/// while that rise h is shorter than its centre stands over its soles (g / ω²): its soles bear it
/// all the way up. Its legs can only push on the ground: a rise stopped harder than its weight stops
/// it carries the trunk on, and the leg it stands on with it, off the ground. Let up as fast as the
/// swing of the leg it left behind went, the pelvis rose 0.23 m in 0.13 s, the sole it stood on was
/// thrown off its plant (`balance.liftOff`), and the body, shoved back at 1.6 m/s, ran on with its
/// soles in the air most of the time, faster at each step; let up at √(2·g·h), stopped by its weight
/// alone — none of it borne the whole rise —, a 1.8 m body shoved at a leg a second came up 0.3 m
/// out of its lunge in 0.3 s, both its soles left the ground at its top, and its steps ran on from
/// where they came down. Lowered, it is as low as they ask, as fast as its weight brings it down
/// (`roomUnder`). A crouch (`Reflexes::crouch`) is no reach: what a reaction or an act lowers it by
/// rises at its legs' pace (`paceCrouch`), a hop's as its legs push. Held to its weight's pace too,
/// a hop's crouch came up slower than its legs pushed, its holds held it down, and it rose 6 cm of
/// the 22 its legs give; on the Moon, a sixth as fast, 7 mm.
float riseFrom(float was, float asked, float omega, float dt) {
  float rise = was - asked;
  return rise > 0 ? asked + rise * std::exp(-omega * dt) : asked;
}

/// How far under where its pelvis is aimed now along `up`, its pose's own height as this step
/// aims it, the stance may lower it at this step of `dt` (under none: how far it raises it at
/// least): to the lowest aim its hold takes it down from no faster than a fall under `pull`, as
/// `holdBody` drives it — a spring of ω = 2π·`muscle.hold`·its hold on its centre, critically
/// damped, integrated implicitly: ω²·(y − x) − 2ω·(v − (y − y₀)/dt) ≥ −pull·(1 + ω·dt)², y that
/// aim, x where its centre stands and v how fast it rises, y₀ the step before's aim — on its first
/// step aimed, the one its holds read moving as it moves (`settleAims`) —: y ≥ (y₀ + k·x + v·dt −
/// k·s) / (1 + k), k = ω·dt / 2, s = pull·(1 + ω·dt)² / ω² the sag its hold pulls it down at its
/// weight's pace by. Its legs push on the ground and never pull: no hold takes its pelvis down
/// faster than its weight would — the law in what the stance asks, nowhere else (`takeBack`).
/// Lowered at once as far as its legs' reach, a crouch or an act asked — a hop's gathering, a
/// crate taken up from a crouch, a lean into a push —, its holds pulled its pelvis down faster
/// than its weight while its legs folded as fast as asked: what was taken back of it lifted its
/// calves, and its soles with them, off the ground — till no foot had been down for longer than a
/// fall lasts, and its balance was lost. Paced as a fall of the aim itself — from where the step
/// before aimed it, at the speed that aim came down at —, the pose came down slower than its
/// weight brings it: its hold lags its aim by that sag, some 5 cm at 3 Hz and a 60 Hz step, and
/// that speed began from none after any step its aim rose, whatever its pelvis's own.
float roomUnder(const Rig &rig, Vec3 up, float pull, float dt) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &pelvis = rig.parts[r.pelvis];
  float omega = 2 * JPH_PI * rig.tuned[TUNE_MUSCLE_HOLD] * pelvis.driveHold;
  if (omega <= 0) return UNREACHED;
  float k = 0.5f * omega * dt, sag = pull * Square(1 + omega * dt) / Square(omega);
  Vec3 aim = aimedAt(pelvis, pelvis.centre);
  float stands = (pelvis.nowCentre - aim).Dot(up);
  if (!r.aimedLast) return sag - stands;
  float was = (aimedBefore(pelvis, pelvis.centre) - aim).Dot(up);
  return (k * (sag - stands) - was - pelvis.speed.Dot(up) * dt) / (1 + k);
}

/// Reaches each hand a stance stood up from its pose on and still bears on (`bearsDown`) for how
/// it lay on the ground then (`Landing::hand`, `Landing::handTurn`), from its shoulder as aimed,
/// its elbow out and back: its hand held as it lay — where it lay, turned as it lay, its wrist
/// reached there —; a forearm with no hand, its tip laid on the ground where it stood (`wristFor`).
/// What bears with its soles stays on the ground where it bears (`handsBear`): an arm that comes
/// short of it (`aim.farthest`) reaches as far as it comes, its hand held where it lies — what it
/// stands on — till it leaves the ground and bears no more.
void reachDown(Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  Vec3 right = flat(rightAs(rig, Pose::Aimed), up).NormalizedOr(Vec3::sZero());
  Vec3 back = right.Cross(up);
  float farthest = rig.tuned[TUNE_AIM_FARTHEST];
  for (int s = 0; s < 2; ++s) {
    if (!bearsDown(r, s)) continue;
    const Arm &arm = r.arms[s];
    RagdollPartState &end = rig.parts[endOf(arm)];
    Vec3 at = r.landing.hand[s], shoulder = shoulderOf(rig, arm, Pose::Aimed);
    Vec3 pole = right * signOf(s) + back;
    Quat lies = r.landing.handTurn[s];
    if (arm.hand < 0) {
      armFrom(rig, arm, shoulder, wristFor(arm, shoulder, at + lies * end.tip, pole, 0, up), pole,
              Pose::Aimed, farthest);
      continue;
    }
    Vec3 wrist = at + lies * end.joint;
    armFrom(rig, arm, shoulder, wrist, pole, Pose::Aimed, farthest);
    aimAt(end, wrist, lies);
  }
}

/// The stance's aims: the animated pose held about the centre of mass — moved across up by
/// `shift`, turned by `turn` (a shot's spin about up, after the lean of a stance stood up from its
/// pose: `stanceLean`) and the trunk bent by `bend` about the pelvis (`aimTrunk`), lowered to the
/// legs' reach, rising from the drop `was` that reach aimed it at a step of `dt` before at its
/// pendulum's rate (`riseFrom`), a crouch on top — on its feet (`touching`), no faster than its
/// weight brings it down (`roomUnder`) —, the hands it stood up on reaching where they bear
/// (`reachDown`), the legs reaching their ankles' aims (`Leg::ankle`) from the hips so turned, the
/// others hanging; then centred on the body's centre of mass (`centreStance`). Returns the drop
/// its planted legs ask of the pelvis (`borneDrop`): past what its knees hold (`balance.dropLost`),
/// its balance is lost.
float aimStance(Rig &rig, const Pendulum &at, Vec3 shift, Quat turn, Quat bend, float was, float dt, bool touching) {
  Reflexes &r = rig.reflexes;
  Vec3 up = at.up;
  std::vector<RagdollPartState> &parts = rig.parts;
  aimTrunk(rig, shift, turn, bend);
  float reach = dropToReach(rig, up, Vec3::sZero(), 0);
  if (std::isinf(reach)) return reach;
  // From where its legs' reach aimed it, it rises at its pendulum's rate (`riseFrom`); what a
  // reaction or an act lowers the pelvis by comes on top at its legs' pace (`paceCrouch`) — on its
  // feet, as far as its weight brings it down at this step at most (`roomUnder`); off them its
  // holds move its centre none (`applyDrive`).
  reach = riseFrom(was, reach, at.omega, dt);
  float room = touching ? roomUnder(rig, up, at.pull, dt) : UNREACHED, drop = std::min(reach + r.crouch, room);
  if (drop != 0)
    for (size_t i = 0; i < parts.size(); ++i)
      if (parts[i].leg < 0) parts[i].aim -= up * drop;
  // The hands it stood up on reach where they bear from its shoulders as now aimed (`reachDown`).
  if (r.landing.hands) reachDown(rig, up);
  // The foot named to close, rolled on its toes, aimed once for all its moves (`namedOnToes`).
  OnToes toes = namedOnToes(rig);
  aimLegs(rig, toes);
  float centred = centreStance(rig, up, drop, room, toes);
  if (std::isinf(centred)) return centred;
  r.lowered = drop - r.crouch + centred;
  return borneDrop(rig, up, r.lowered + r.crouch);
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

/// Whether ground stands under the end of `rig`'s free arm `s` (`armFree`): what the ragdoll
/// collides with within `body.touchGap` under the lower end of the part that ends the arm, as a
/// sole's ground is read under it (`groundUnder`) — on a slope, a step or a crate as on the floor
/// its soles stand on, whatever their height.
bool groundUnderHand(const Rig &rig, int s, Vec3 up) {
  if (!armFree(rig, s)) return false;
  const RagdollPartState &end = rig.parts[endOf(rig.reflexes.arms[s])];
  Vec3 a = nowAt(end, end.endA), b = nowAt(end, end.endB), low = a.Dot(up) < b.Dot(up) ? a : b;
  return castScene(rig, low, up * -(end.radius + rig.tuned[TUNE_BODY_TOUCH_GAP])) >= 0;
}

/// Adds to `support`, across `up`, where each hand a stance stood up from its pose on still bears
/// (`bearsDown`): its tip where it stands, while ground stands under it (`groundUnderHand`), a
/// sole stands on the ground (`support` as its soles make it) and the body's weight stands past
/// the rounding of what they cover, no longer than a move of its rise strains (`rise.give`,
/// `Landing::held`). A hand off the ground — an arm too short to keep it there as its weight comes
/// back —, that weight over its soles, that strain spent, or no sole down — thrown, its feet
/// lifted: a hand bears with its soles —, bears no more and is never planted again: it hangs.
/// Between its soles and the hands that bear, its capture point meets no catch, and the ground's
/// force passes there as under its soles: a hand on the ground bears its share of the weight, not
/// a push across as one on a wall (`wallSupport`, `onSoles`).
void handsBear(Rig &rig, Vec3 up, Polygon &support) {
  Reflexes &r = rig.reflexes;
  Polygon soles = support;
  hullOf(soles, up);
  Vec3 nearest;
  bool done = soles.n == 0 || outside(soles, flat(r.centre, up), up, nearest) <= soles.pad ||
              r.landing.held > rig.tuned[TUNE_RISE_GIVE];
  for (int s = 0; s < 2; ++s) {
    if (!bearsDown(r, s)) continue;
    bool down = !done && groundUnderHand(rig, s, up);
    if (!down || support.n >= Polygon::MOST) r.landing.hands &= uint8_t(~(1u << s));
    else support.at[support.n++] = flat(handTip(rig, r.arms[s]), up);
  }
}

/// Whether `r`'s balance takes it up from the pose it stood up in (`standUp`, `Landing::posed`),
/// its crouch still rising (`AFOOT_RISEN`).
bool risesFromPose(const Reflexes &r) { return r.landing.posed && (r.afoot & AFOOT_RISEN); }

/// Plants `leg` coming down from the air where its sole touches the ground, at its ends `on`
/// (`standsOn`'s bits), `hangs` over it as `plantFeet` reads it: as it lies — its ankle where it
/// stands, its foot turned as it is —. But on a body its balance takes up from the pose it stood
/// up in (`risesFromPose`), a foot down at one end alone — its toes, or its heel — stands flat on
/// the ground that end touches, as a step sets a foot down (`swingStep`): its sole's lowest point
/// there, its ankle over where it stands as high as the animation holds it over its sole
/// (`ankleOver`), its foot turned as the animation holds it. Planted as it lies there, a foot on
/// its toes stood its stance that much higher (`Reflexes::level`), its ankle up over its toes. A
/// shin with no foot stands where its end does.
void plantDown(const Rig &rig, Leg &leg, uint32_t on, float hangs, Vec3 up) {
  Vec3 ankle = ankleNow(rig, leg) - up * hangs;
  bool lies = leg.foot < 0 || on == BOTH_ENDS || !risesFromPose(rig.reflexes);
  if (!lies) {
    float sole = lowestNow(rig.parts[leg.foot], up) - hangs;
    ankle = flat(ankle, up) + up * (sole + ankleOver(rig, leg, up));
  }
  plant(rig, leg, ankle, up);
  if (leg.foot < 0) return;
  const RagdollPartState &foot = rig.parts[leg.foot];
  leg.footTurn = lies ? foot.nowTurn : foot.atTurn;
}

/// Plants the legs whose soles touch the ground, where they touch (`plantDown`) — `feet` whether an
/// act asks anything of them (`FeetAsk`) —, and reads what the ground they stand on asks of the
/// step (`Reflexes::afoot`, `holds`); the hands a stance stood up from its pose on bear with them
/// while they do (`handsBear`); whether one touches.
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
      plantDown(rig, leg, on, hangs, up);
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
  if (r.landing.hands) handsBear(rig, up, support);
  wallSupport(rig, up, support);
  hullOf(support, up);
  return any;
}

/// How far `leg`'s sole stands over the height it was planted at.
float lifted(const Rig &rig, const Leg &leg, Vec3 up) {
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  return lowestNow(sole, up) - leg.plantLow;
}

/// How fast `sole` moves where it stands on the ground: at its capsule's lower end, along `up` the
/// lower — a sole turning about that end, a footless leg's shin about its ankle as its knee comes
/// up, leaves no ground.
Vec3 groundSpeed(const RagdollPartState &sole, Vec3 up) {
  Vec3 a = nowAt(sole, sole.endA), b = nowAt(sole, sole.endB);
  return speedAt(sole, a.Dot(up) < b.Dot(up) ? a : b);
}

/// Plants the legs whose soles touch the ground (`plantFeet`), counting the seconds none does;
/// off the ground — past `balance.letGo`, or a sole up past `balance.liftOff`: a jump, a throw —
/// its feet are let go of: they leave from where they stand, carried with the body, and stand anew
/// where they come down, a leg let go of coming to hang under it over `balance.hang`, `feet`
/// whether an act asks anything of them. A planted sole rising off its ground faster than a fall
/// from `balance.liftOff` under `pull` lands — thrown, never by a step nor an act's ask — is let go
/// of at once, its ground's own motion aside — read where it stands on the ground (`groundSpeed`):
/// its centre rises as it turns about that end, a footless shin's as its knee comes up over its
/// ankle, while the end it stands on leaves none —: it would be past that height before it was
/// read again, its holds damping the throw meanwhile; every sole so let go of, it touches none from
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
    bool leaves = !feet && (groundSpeed(rig.parts[size_t(soleOf(leg))], up) - floor).Dot(up) > leaving;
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

/// The lean a stance stood up from its pose (`standUp`) still asks of its trunk at this step, its
/// axis times its angle in the world: its trunk's lean from the animation's then (`Landing::lean`)
/// by the share of its crouch still to rise (`Landing::left`) while it rises (`AFOOT_RISEN`) — its
/// trunk comes up with its pelvis —; none else.
Vec3 leanLeft(const Reflexes &r) {
  return (r.afoot & AFOOT_RISEN) ? r.landing.lean * r.landing.left : Vec3::sZero();
}

/// That lean as a turn, in `turn` (`leanLeft`); false with none, `turn` as it was. Under a turn of
/// 1e-6 rad — a float's rounding of its axis —, it leans none.
bool stanceLean(const Reflexes &r, Quat &turn) {
  Vec3 lean = leanLeft(r);
  float angle = lean.Length();
  if (angle <= 1e-6f) return false;
  turn = Quat::sRotation(lean / angle, angle);
  return true;
}

/// The trunk's tilt from where it is asked to stand — the stance's own aims of the step before,
/// the animation's with none, leant as a stance stood up from its pose leans it (`stanceLean`) —,
/// as the cosine between their pelvis-to-chest axes (1 when no chest stands apart): a trunk the
/// stance itself bends has not fallen by it.
float trunkTilt(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &pelvis = rig.parts[r.pelvis], &chest = rig.parts[r.chest];
  Vec3 now = nowAt(chest, chest.centre) - nowAt(pelvis, pelvis.centre);
  Vec3 asked = r.aimedLast ? aimedBefore(chest, chest.centre) - pelvis.aimBefore - pelvis.aimBeforeTurn * pelvis.centre
                           : clipAt(chest, chest.centre) - clipAt(pelvis, pelvis.centre);
  if (Quat lean = Quat::sIdentity(); !r.aimedLast && stanceLean(r, lean)) asked = lean * asked;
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
/// across up, its stance closed (`closeStance`), its capture point no catch to answer (`out`:
/// within its soles, or held where it stands, `toAnswer`) — ends, once, as it has stood so for
/// `balance.steadyTime`: the stagger and a catch no step answered — a step, which alone starts
/// them, stands it unsteady again —; and a teeter, which
/// ends too once the body's weight is back from the edge, its capture point `xi` the teeter's lean
/// and reach (`teeterLean`, `teeterHolds`) behind it for `teeter.back`, still moving or not, a step
/// back on its way or not: with both feet at the edge that point stands past their heels.
void steadied(Rig &rig, Vec3 xi, float out, Vec3 moving, Vec3 up, float dt) {
  Reflexes &r = rig.reflexes;
  float speed = rig.tuned[TUNE_BALANCE_STEADY_SPEED], time = rig.tuned[TUNE_BALANCE_STEADY_TIME];
  bool steady = r.swing < 0 && r.closing < 0 && out <= 0 && moving.LengthSq() < speed * speed;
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

/// What its trunk and arms bring back of its capture point (`brought`), where its step reads it: a
/// catch weighed — no step on its way, that point `asks` past its soles by more than `slack`
/// (`balance`) —, or a closing step on its way judged again on it (`followClosing`); none else,
/// read by none.
float broughtBack(const Rig &rig, const Momentum &held, const Pendulum &at, float weight, float asks, float slack) {
  const Reflexes &r = rig.reflexes;
  bool read = r.swing < 0 ? asks > slack : r.swingKind == Swing::Closing;
  return read ? brought(rig, held, at.omega, weight) : 0.0f;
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

/// Whether the step leg `with` (-1: the one `stepLeg` chooses) would take to catch `xi`, running
/// from `runs`, is one in place (`stepsInPlace`), the body on its feet (`touching`) with no step on
/// its way: its sole covers where it would set its ankle already, and none is taken. Its feet then
/// hold that point where it stands — as a step there, which gains nothing, would leave it —: it is
/// no catch to answer, no reaction is counted toward it and no balance lost by it, its stumble
/// steadies as with that point within its soles (`toAnswer`), and its knees do not give way for
/// that foot (`kneesHold`); its pelvis rises where it stands. Read as a catch, a step none takes
/// would lose the balance, or be asked again at every step once its reaction had run. The step
/// read from `plans`, made there once at this step.
bool heldInPlace(Rig &rig, Vec3 xi, Vec3 runs, const Pendulum &at, bool touching, StepPlans &plans, int with = -1) {
  return touching && rig.reflexes.swing < 0 && stepsInPlace(rig, xi, runs, at, plans, with);
}

/// How far past its soles' rounding its capture point `xi`, running from `runs`, stands as a catch
/// to answer, `out` past them: none where its feet hold it where it stands (`heldInPlace`) — the
/// step of the leg that would take that catch (`stepLeg`; its stance open, the foot named to close,
/// as `chooseLeg` names it) one in place, or, its stance open, the sole that stays covering what
/// its own step would land on —; none while a hop is asked (`act('hop')`): its legs answer it —
/// their push off the ground, a flight drawn down under that point, a landing on them
/// (`ragdollActsStand.cpp`) — and no catch judges it, a hop no trip. Judged as one, an asked high
/// hop, on Earth as on the Moon, lost its balance by a step its stumble could not take. Judged on
/// the sole that stays alone, a body shoved aside — on calves' ends at a leg a second, on feet at
/// 1.6 —, its feet 8 to 11 cm apart and the foot named to close 10 to 12 cm from its place, read a
/// catch of a point 3 cm past its soles that the named foot, which takes it, would have taken in
/// place: refused, its balance was lost 0.05 to 0.07 s after that foot was named. Each leg's step
/// made once in `plans`, read again by what answers that catch (`canStep`, `startStep`).
float toAnswer(Rig &rig, Vec3 xi, Vec3 runs, const Pendulum &at, float out, bool touching, StepPlans &plans) {
  const Reflexes &r = rig.reflexes;
  if (out <= 0) return out;
  if (r.acts.live.test(ACT_HOP)) return 0.0f;
  bool held = heldInPlace(rig, xi, runs, at, touching, plans) ||
              (r.closing >= 0 && heldInPlace(rig, xi, runs, at, touching, plans, 1 - r.closing));
  return held ? 0.0f : out;
}

/// How far past `xi` along `away` the pressure that drives it back along that line stands within
/// `support`'s rounding, a share of `away`: `far` at most; where that line leaves the rounding
/// before, there (`PRESS_HALVINGS`); none where `xi` stands past it already.
float pressedAlong(const Polygon &support, Vec3 xi, Vec3 away, float far, Vec3 up) {
  Vec3 nearest;
  auto within = [&](float share) { return outside(support, xi + away * share, up, nearest) <= support.pad; };
  if (within(far)) return far;
  if (!within(0)) return 0;
  float in = 0, past = far;
  for (int k = 0; k < PRESS_HALVINGS; ++k) {
    float share = 0.5f * (in + past);
    (within(share) ? in : past) = share;
  }
  return in;
}

/// Where the stance drives its capture point `xi` while the foot named to close comes (law 1,
/// `closeStance`): onto the middle of the sole that stays (`soleMiddle`), there within the world's
/// step of `dt` — its pressure p held over that step brings it there, p + (ξ − p)·e^(ω·dt) on
/// it —, then held on it. That pressure stands on the line from that middle through ξ, past ξ by
/// its way over e^(ω·dt) − 1, and no farther along it than its soles press (`support`,
/// `pressedAlong`): ξ goes straight onto that middle. The pressure stands as far past ξ from that
/// reference as ξ stands from it (`balance`): that reference stands as far on the other side.
/// Driven toward it as a reference alone, that point's way left shrinking as e^(−ω·t), a body on
/// calves' ends shoved toward its front at 40 N·s stood 0.8 s with that point creeping onto the
/// foot that had caught it, the foot it left behind 0.5 m back, till that point passed the sole.
/// Asked past the soles, the pressure was set at the point of their rim nearest what was asked, off
/// that line, which pushes ξ across it: shoved aside, its feet nearly together, a body's ξ stood
/// 3 cm past its soles' rounding 0.07 s after the foot to close was named.
Vec3 closingOver(Rig &rig, const Polygon &support, Vec3 xi, const Pendulum &at, float dt) {
  const Reflexes &r = rig.reflexes;
  Polygon stays;
  Vec3 away = flat(xi - soleMiddle(rig, r.legs[1 - r.closing], at.up, stays), at.up);
  float grows = std::exp(at.omega * dt) - 1;
  float far = grows > 0 ? pressedAlong(support, xi, away, 1 / grows, at.up) : 0.0f;
  return xi - away * far;
}

/// Whether its ankles press (`anklesPress`): standing steady on its soles alone (`touching`) — no
/// stumble on (`Reflexes::steps`): its steps answer its capture point and close its stance —; no
/// act on its feet — they drive that point where they ask (`FeetAsk`) —; on still and sure ground
/// — riding a floor or wary of its footing, its push is held to what its soles grip
/// (`gripGround`) —; no hand on a wall: its support then reaches past its soles, where the
/// ground's force never passes (`onSoles`).
bool anklesBear(const Rig &rig, bool touching) {
  const Reflexes &r = rig.reflexes;
  bool feet = r.acts.live.any() && r.acts.feet.asked, unsure = (r.afoot & (AFOOT_RIDES | AFOOT_WARY)) != 0;
  return touching && r.steps <= 0 && r.swing < 0 && !feet && !unsure && !handsOnWall(rig);
}

/// The share of the way its capture point stands from its stance's goal that its ankles take back
/// over a step of `dt`: as fast as its muscles answer — that way shrinking as e^(−t/T), T the time
/// a muscle answers in, 1 / (2π·`muscle.frequency`): its spring's own —, 1 − e^(−dt/T): the same
/// way over any step of the world; all of it in one step for muscles that answer at once.
float anklesShare(const Rig &rig, float dt) {
  float lag = 1 / (2 * JPH_PI * rig.tuned[TUNE_MUSCLE_FREQUENCY]);
  return lag > 0 ? 1 - std::exp(-dt / lag) : 1.0f;
}

/// How far past its stance's goal its own drive holds its capture point under what pushes it
/// steadily and it does not lean into (`Acts::yields`), across its pendulum `at`'s up: a/ω², ω its
/// rate — driven to r at ω while a pushes it on, ξ stands where ω·(ξ − r) = a/ω: law 6's pendulum,
/// carried as far along the push as it leans into one it feels (`leanInto`) —; none with no act.
Vec3 yieldedLean(const Rig &rig, const Pendulum &at) {
  const Acts &a = rig.reflexes.acts;
  return a.live.any() ? flat(a.yields, at.up) / Square(at.omega) : Vec3::sZero();
}

/// How far a steady push it feels, `felt` (m/s² across up), leans its pendulum `at`: as a centre
/// felt/ω² further along the push would be, no further than `lean.into` — past it the push
/// carries it, and it steps (`leanInto`).
Vec3 leanOf(const Rig &rig, Vec3 felt, const Pendulum &at) {
  Vec3 carried = felt / Square(at.omega);
  float far = carried.Length(), most = rig.tuned[TUNE_LEAN_INTO];
  return far > most ? carried * (most / far) : carried;
}

/// How far the lean it takes into what pushes it steadily (`leanInto`, its pendulum `at`'s
/// `Pendulum::pushed`) grew at the step before, across up: that lean less the one the push it felt
/// then — what it feels now less what that grew by (`Acts::pushGrew`) — leant it (`leanOf`), on the
/// floor it stands on now; none with no act. A push that grows carries its capture point out by as
/// much at each step, on top of the way its pendulum runs.
Vec3 leanGrows(const Rig &rig, const Pendulum &at) {
  const Reflexes &r = rig.reflexes;
  if (!r.acts.live.any()) return Vec3::sZero();
  return at.pushed - leanOf(rig, r.acts.push - r.acts.pushGrew - r.floorFelt, at);
}

/// Where its ankles press, its capture point `xi` within its soles (`support`) and the pressure its
/// stance asks there, `want` — as far past `xi` as `xi` stands from where its stance means it —,
/// within them too: on the line from where its stance's own drive holds that point — that goal,
/// carried by what it yields to (`yieldedLean`) — through `xi`, as far past `xi` as takes back its
/// ankles' share of its way to that goal over the world's step of `dt` (`anklesShare`) — its
/// pressure p held over that step brings it to p + (ξ − p)·e^(ω·dt), ω its pendulum `at`'s rate:
/// p stands that share over e^(ω·dt) − 1 of that way past ξ —, no farther than its soles press
/// (`pressedAlong`), never short of what that drive asks where they reach it; then past that, as
/// far as they reach again, by what the lean it takes into a push it feels grew by at the step
/// before (`leanGrows`) over e^(ω·dt) − 1: that growth carries ξ as far out over the step, its goal
/// moving as the push comes on, and its ankles take it back with the rest. A body moved within its
/// feet comes back over them by its ankles: its centre of pressure carried toward its heels or its
/// toes as far as they reach, its capture point back on its goal as fast as its muscles answer, or
/// as its soles let it. Standing steady on its soles alone (`anklesBear`); else `want`. Pressing
/// for its way to its goal alone, a body leaning into a stream its act eased in over a quarter
/// second pressed its soles' edge only 0.1 s on, its capture point carried out by the push it felt
/// grow faster than they brought it back. Pressed at `want` alone, its capture
/// point came back at its pendulum's own rate and its centre as (1 + ω·t)·e^(−ω·t): a body that
/// had brought its arms before it as it stood was still coming 1.4 cm nearer its stance over the
/// 0.6 s after a second, 0.4 cm over the second after that; shot in the chest with 8 N·s, its
/// pelvis went 7.6 cm back with no step and stood 4.9 cm back 1.1 s later, its hand out of reach
/// of the bar it closed on. Pressed toward its stance's goal itself, a body whose trunk a forced
/// lean pushed aside at 6 % of its weight, which its stance's drive lets carry it, stood its chest
/// 4 mm from where it stands left alone: its ankles held it against what it yields to. Brought onto
/// that goal within the world's step, it pressed as much harder as that step was shorter — 18 times
/// that way past ξ at 60 Hz, 72 at 240 —: the same body stood the stiffer, the finer its world was
/// stepped.
Vec3 anklesPress(const Rig &rig, const Polygon &support, Vec3 xi, Vec3 want, const Pendulum &at, bool touching, float dt) {
  if (!anklesBear(rig, touching)) return want;
  float grows = std::exp(at.omega * dt) - 1;
  if (grows <= 0) return want;
  Vec3 asked = want - yieldedLean(rig, at), away = flat(asked - xi, at.up), nearest, pressed = asked;
  if (!away.IsNearZero(1e-12f)) {
    float far = pressedAlong(support, xi, away, anklesShare(rig, dt) / grows, at.up);
    pressed = xi + away * (outside(support, asked, at.up, nearest) <= support.pad ? std::max(far, 1.0f) : far);
  }
  Vec3 grown = leanGrows(rig, at) / grows;
  if (grown.IsNearZero(1e-12f)) return pressed;
  return pressed + grown * pressedAlong(support, pressed, grown, 1.0f, at.up);
}

/// Whether its knees hold the drop its planted legs ask of the pelvis, `drop` (`borneDrop`), its
/// stance aimed (`aimStance`): within what they hold, `most` (`balance.dropLost`); past it, where
/// the foot it left behind (`leftBehind`) stands where its step would put it already
/// (`heldInPlace`) and the other asks no more than they hold alone — what that step, taken, would
/// leave them bearing, a leg in the air asking no more than they hold (`legDrop`) —; past a planted
/// leg's length across up, never. That step read from `plans`.
bool kneesHold(Rig &rig, Vec3 xi, Vec3 runs, const Pendulum &at, Vec3 moving, bool touching, float drop, float most,
               StepPlans &plans) {
  const Reflexes &r = rig.reflexes;
  if (drop <= most) return true;
  int s = leftBehind(rig, at, moving);
  if (s < 0 || std::isinf(drop) || !heldInPlace(rig, xi, runs, at, touching, plans, s)) return false;
  return borneDrop(rig, at.up, r.lowered + r.crouch, s) <= most;
}

/// Stands `leg`, planted at this step where its swing came down (`swingStep`), in `support`: what
/// of its sole stands on the ground (`standsOn`, `footprint`, `feet` whether an act asks anything
/// of them) bears from this step. Whether any of it does.
bool landedOn(Rig &rig, Leg &leg, Vec3 up, Polygon &support, bool feet) {
  uint32_t on = standsOn(rig, leg, up);
  leg.on = uint8_t(on);
  if (!on) return false;
  footprint(rig, leg, on, up, support, feet);
  hullOf(support, up);
  return true;
}

/// Whether the trunk straightens at this step (`giveBack`): on its feet, no catch on its way — the
/// step that closes its stance is none (`closeStance`): its weight goes over the sole that stays,
/// and its trunk comes up as its pelvis comes back over it, the pose held about its centre
/// (`centreStance`) —, its capture point within its soles' rounding (`out`), the pressure it asks
/// there too (`beyond`, past its soles; `pad`, their rounding). Straightened only with no step on
/// its way, a body on calves' ends shoved toward its front at a leg a second stood 23° bowed from
/// its first catch to its seventh step, 2.4 s on, its trunk bringing none of its catches back.
bool straightens(const Reflexes &r, bool touching, float out, float beyond, float pad) {
  bool catching = r.swing >= 0 && r.swingKind != Swing::Closing;
  return touching && !catching && out <= 0 && beyond <= pad;
}

/// Whether its flight is over with no landing, under `pull` along `up`, `feet` whether an act asks
/// anything of them: off the ground it still lands on its feet from a drop its legs take
/// (`fall.land`): lost once no foot has been down for longer than a fall from that height lasts,
/// never sooner than `balance.aloft` — a hop past, at once when a lift or its own grip holds it up,
/// it waits for no landing, nor when it was thrown up faster than a fall from that height lands:
/// the speed it left the ground at, its speed up now and what its weight has taken of it since.
/// Asked to hop (`act('hop')` in the air, `FeetAsk::keep`), it waits its flight out however high:
/// up to its top at the speed it left at, then down past where it left by `fall.land`.
bool flownOut(const Rig &rig, Vec3 up, float pull, bool feet) {
  const Reflexes &r = rig.reflexes;
  if (r.unsupported <= rig.tuned[TUNE_BALANCE_ALOFT]) return false;
  float land = 2 * rig.tuned[TUNE_FALL_LAND], thrown = r.velocity.Dot(up) + pull * r.unsupported, g = std::max(pull, 1e-3f);
  bool hop = feet && (r.acts.feet.keep[0] || r.acts.feet.keep[1]);
  bool waits = !r.acts.borne && !hangs(rig) && (hop || thrown <= 0 || thrown * thrown <= land * pull);
  float rise = hop ? std::max(thrown, 0.0f) / g : 0.0f;
  return !waits || r.unsupported > (hop ? rise + std::sqrt(rise * rise + land / g) : std::sqrt(land / g));
}

/// Whether a wall its fall would go over may stand in its way across `up` (`meetWall`): its reflex
/// on, the body going at `overWall.speed` at least, and the broad phase — never a cast — finding
/// what a cast meets (`NotTheRig`, `MetByParts`) in the box every cast that looks for that wall
/// runs in (`AnyOf`): from its pelvis along its way to `overWall.reach` ahead, and its top's look
/// `overWall.behind` past that, from the lowest top it goes over up to its centre or its pelvis,
/// the higher. Plain ground ends under that box: over it, nothing is cast.
bool wallMayStand(const Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  Vec3 way = flat(r.velocity, up);
  float speed = way.Length();
  if (r.overWall <= 0 || speed < rig.tuned[TUNE_OVER_WALL_SPEED]) return false;
  const RagdollPartState &pelvis = rig.parts[r.pelvis];
  float reach = rig.tuned[TUNE_OVER_WALL_REACH] * (1 + rig.tuned[TUNE_OVER_WALL_BEHIND]);
  float lowest = feetHeight(rig, up) + rig.tuned[TUNE_OVER_WALL_LOW], highest = std::max(r.own.Dot(up), pelvis.nowCentre.Dot(up));
  Vec3 from = pelvis.nowCentre, to = from + way * (reach / speed);
  AABox box = AABox::sFromTwoPoints(from + up * (lowest - from.Dot(up)), to + up * (highest - to.Dot(up)));
  box.Encapsulate(from + up * (highest - from.Dot(up)));
  box.Encapsulate(to + up * (lowest - to.Dot(up)));
  NotTheRig others(rig);
  AnyOf met(others);
  world().system->GetBroadPhaseQuery().CollideAABox(box, met, {}, MetByParts(rig.settings->mParts[0].mObjectLayer));
  return met.found;
}

/// Whether a low wall bars the way its capture point `xi` runs, across `up`: one its fall would go
/// over (`meetWall`: its face in its way within `overWall.reach` of its pelvis, its top between
/// its knees and its centre — higher than a step takes, lower than what stops it) whose face stands
/// before that point by more than a step answers: a sole set against that face reaches it with its
/// rounding, and its trunk and arms bring back `back` past it — with `slack`, as a catch is read.
/// No step lands past it, nor goes round it in a step's time: its balance is lost to it, and it
/// goes over (`loseBalance`) — what was met here is let go of, its fall meets it anew. A face that
/// leaves that point within a step's answer is no bar: the step goes, and where the face stops its
/// foot it is set down (`catchSwing`). Looked for only where such a wall may stand
/// (`wallMayStand`): a step over plain ground casts no more for it. Read as a step to take, its
/// feet stood against the wall while its point ran on behind it: shoved at 2.7 m/s at a 0.9 m
/// wall half a metre ahead, a body came down on both soles at 1.4 m/s, its capture point 0.4 m
/// past the wall's face, a step a reaction away — and was back off the wall at 0.86 m/s 0.2 s
/// later, its balance never lost. Barred as soon as that point passed the face, a body shoved at
/// 0.5 m/s toward a 0.6 m face 0.2 m ahead lost its balance with no step, where its foot, stopped
/// by the face a few centimetres short of its aim, answered it; and five casts a step went to a
/// wall over plain ground for as long as a step's reaction ran.
bool wallBars(Rig &rig, Vec3 xi, float back, float slack, Vec3 up) {
  Reflexes &r = rig.reflexes;
  if (r.wallTime >= 0 || !wallMayStand(rig, up)) return false;
  meetWall(rig);
  if (r.wallTime < 0) return false;
  bool bars = flat(xi - r.wallTop, up).Dot(r.wallWay) > back + slack;
  endWall(r);
  return bars;
}

/// Reads what its ground asks of its stance at this step, `afoot` as a step come down at this one
/// left it (`swingStep`): each leg's knee as the animation bends it (`readKnee`), a planted foot on
/// a slope laid on the ground under it (`fitFoot`), read once a step; wary of its footing, it
/// stands lower on its bent knees (`slip.crouch`); what its acts and reactions give back of their
/// crouch rises at its legs' pace (`paceCrouch`); on its feet again from a landing, its legs give,
/// then rise (`ragdollRoll.cpp`), under `pull` over `dt`. False where its legs push no more than
/// its weight: they give way.
bool readFooting(Rig &rig, uint8_t afoot, Vec3 up, float pull, float dt) {
  Reflexes &r = rig.reflexes;
  for (int s = 0; s < 2; ++s) {
    Leg &leg = r.legs[s];
    readKnee(rig, leg);
    if ((afoot & AFOOT_SLOPE) && leg.planted && !leg.ground.level && leg.foot >= 0) r.laid[s] = fitFoot(rig, leg, up);
  }
  if (afoot & AFOOT_WARY) r.crouch += rig.tuned[TUNE_SLIP_CROUCH] * r.wary;
  r.crouch = paceCrouch(rig, r.crouch, pull, up, dt);
  if (!(afoot & AFOOT_RISEN)) return true;
  float push = legsPush(rig, pull);
  if (push <= 0) return false;
  r.crouch += landingCrouch(rig, push, dt);
  return true;
}

/// The way an act throws it across up (`Acts::goes`), a unit way — none with no act live, nor one
/// that throws it —, and in `share` that act's share of it.
Vec3 thrownWay(const Acts &a, float &share) {
  share = a.live.any() ? a.goes.Length() : 0.0f;
  return share > 0 ? a.goes / share : Vec3::sZero();
}

/// `pressure` brought within the rounding of what of `rig`'s planted soles stands on the ground
/// (`footprint`, as `plantFeet` read it at this step) across `up`: where the ground's force may
/// pass. What its support holds past them — its hands on a wall (`wallSupport`) — is borne by what
/// else it leans on.
Vec3 onSoles(Rig &rig, Vec3 pressure, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  Polygon soles;
  bool feet = r.acts.live.any() && r.acts.feet.asked;
  for (const Leg &leg : r.legs)
    if (leg.planted) footprint(rig, leg, leg.on, up, soles, feet);
  hullOf(soles, up);
  Vec3 nearest;
  float off = outside(soles, pressure, up, nearest);
  return off > soles.pad ? nearest + (pressure - nearest) * (soles.pad / off) : pressure;
}

/// The ground pushes through the soles on it alone (`pushOffGround`), at the `pressure` the stance
/// asks of them for its pendulum `at`, under `pull`, as far as their grip on it holds
/// (`gripGround`): past it they slide. Leaning less than every sole that grips holds
/// (`Reflexes::holds`) by what it feels of it (`slip.felt`), none sliding nor wary (`afoot`) and
/// none on ground leaning past its grip — `Reflexes::holds` none: there its weight is weighed
/// against its grip whatever is felt (`gripGround`) —, it gives the push as asked: no sole is
/// looked at. Its hands on a wall (`wallSupport`), what its stance asks past its soles toward them
/// is its arms' to give against the wall: the ground's force passes within its soles (`onSoles`).
/// While an act's legs throw it (`Acts::throws`), it pushes nothing against the way they throw it
/// (`Acts::goes`): their push that way is the throw's, which its stance would take back as a shove.
void pushStance(Rig &rig, const Pendulum &at, Vec3 pressure, uint8_t afoot, float pull, float dt) {
  if (handsOnWall(rig)) pressure = onSoles(rig, pressure, at.up);
  Vec3 accel = (at.centre - pressure) * (at.omega * at.omega);
  const Acts &a = rig.reflexes.acts;
  if (a.throws) {
    float thrown;
    Vec3 way = thrownWay(a, thrown);
    if (thrown > 0) accel -= way * std::min(accel.Dot(way), 0.0f);
  }
  float felt = rig.tuned[TUNE_SLIP_FELT], held = rig.reflexes.holds;
  bool still = !(afoot & (AFOOT_RIDES | AFOOT_WARY)) && held > 0;
  bool holds = still && accel.LengthSq() * (felt * felt) <= Square(held * pull);
  pushOffGround(rig, holds ? accel : gripGround(rig, accel, pressure, at, dt), pressure, at.up, pull, Pusher::Stance);
}

/// What pushes it steadily (`Acts::push`, none with no act) — and a floor's acceleration under it,
/// which pushes it the other way in that floor's frame (`Reflexes::floorFelt`) — carries a pendulum
/// as a centre a/ω² further along the push would be: its capture point is read there, so it leans
/// into the push by as much — no further than `lean.into`: past it the push carries it, and it
/// steps (`leanOf`). How far, set in its pendulum `at` (`Pendulum::pushed`).
Vec3 leanInto(const Rig &rig, Pendulum &at) {
  const Reflexes &r = rig.reflexes;
  at.pushed = leanOf(rig, r.acts.push - r.floorFelt, at);
  return at.pushed;
}

/// How far across up its stance's goal `goal` leans toward what its hands reach for, metres: a hand
/// reaching for a point within its reach, or holding on to it by a point (`reachingFor`), leans it
/// toward that point as far as brings it within the reach its posed arm keeps — `aim.farthest` of
/// its length to the wrist, and its hand: short of straight, its elbow keeps its bend —,
/// D − √(L² − H²), D and H that point's way across up and along it from where its shoulder would
/// stand were its centre (its pendulum `at`'s) on that goal — its shoulder now, carried back by how
/// far its centre stands from the goal: what a push, or this very lean, moved it by is no reach —,
/// L that reach; none for a point within it, nor for one its height alone holds out of it — a
/// crouch's or a rise's, no lean's —; each hand from where the leans before carry its shoulder,
/// its soles bounding them all (`stanceReference`). Held on its stance, a body whose arm came up to
/// a bar 0.49 m from its shoulder stood its shoulder 0.52 m from it — its pose carried back over
/// its feet by the arm come up before it —, its arm straight (0.53 m): its hand closed on the bar
/// at the end of a second, or never.
Vec3 reachLean(const Rig &rig, Vec3 goal, const Pendulum &at) {
  const Reflexes &r = rig.reflexes;
  Vec3 lean = Vec3::sZero(), point;
  for (int s = 0; s < 2; ++s) {
    if (!reachingFor(rig, s, point)) continue;
    const Arm &arm = r.arms[s];
    Vec3 way = point - shoulderOf(rig, arm, Pose::Loose) + flat(at.centre - goal, at.up) - lean;
    float reach = rig.tuned[TUNE_AIM_FARTHEST] * armOf(arm) + arm.handLength, high = way.Dot(at.up);
    if (std::abs(high) >= reach) continue;
    Vec3 across = flat(way, at.up);
    float far = across.Length(), past = far - std::sqrt(reach * reach - high * high);
    if (past > 0) lean += across * (past / far);
  }
  return lean;
}

/// How far along `way` the farthest of `r`'s planted ankles stands (`Leg::ankle`: where each was
/// planted, carried on by what it stands on and by its own slide alone, `rideGround`): what its
/// pose does moves its soles' ends under it (`footprint`), never these. With none planted, less
/// than any: every point stands infinitely past it.
float plantedReach(const Reflexes &r, Vec3 way) {
  float most = -UNREACHED;
  for (const Leg &leg : r.legs)
    if (leg.planted) most = std::max(most, leg.ankle.Dot(way));
  return most;
}

/// Where its capture point `xi` runs from as `support` stands, and in `out` how far past its soles
/// it stands (`runsFrom`), its pendulum `at`, `touching` whether a sole is down, at a step of `dt`;
/// thrown its way by an act (`Acts::goes`) and still on the feet it was thrown off — no step of its
/// stumble taken since that act began (`Acts::stepped`), none on its way (`Reflexes::steps`,
/// `swing`) —, read along that way against the farthest its soles' hull reaches, not their
/// rounding: a sole's capsule meets the ground under its axis alone, between its ends that stand on
/// it (`footprint`), and its rounding bears nothing past them. Past that reach it runs from it,
/// what pushes it steadily carrying it on (`Pendulum::pushed`): the catch that throw asks
/// (`Pendulum::thrown`) while that point stands no farther along that way than the throw alone
/// carries it from where it stood at the act's first step — both read from the farthest of its
/// planted ankles (`plantedReach`): how far past them it stood then (`Acts::thrownFrom`, read
/// then), on by `Acts::thrownReach` —; farther, a shove's or a hit's. Read from its soles' ends —
/// which drew back under it as its legs pushed, 0.016 m, much as far at a fifth, a third and 1.1
/// legs a second: its pose's doing, not its throw's —, the test humanoid thrown aside at a third of
/// a leg a second stood its capture point past them by up to 4 mm more than its throw alone carried
/// it, though that point went 0.126 m, 0.01 m short of that throw's reach: its catch was read as a
/// shove's, and its step left 10 frames after that point passed its calf's end, a reaction's time.
/// Read against their rounding, a cooked body 0.78 m in the leg on feet whose capsules are 0.116 m
/// thick, thrown aside at 0.79 m/s, stood its capture point up to 0.105 m past its feet's reach and
/// short of their rounding through its 0.7 s act — no step asked —: its centre went on past the
/// ankle of the foot on that side at 0.19 m/s and tipped over it as over an edge; its first step,
/// its far foot closing 1.07 s on, came too late. Once a step is taken, its stumble reads its soles
/// as any (`chooseLeg`, `closeStance`): with the rounding its stance presses them to (`pressureOf`)
/// and its steps run from (`runsWithout`) — still once that stumble has steadied (`steadied` counts
/// its steps anew) while the act lasts on: read against their ends again, a point come to rest
/// within their rounding past them would be a catch at once (`reactedFor`), a step more.
Vec3 thrownRuns(Rig &rig, const Polygon &support, Vec3 xi, Pendulum &at, bool touching, float &out,
                float dt) {
  Vec3 runs = runsFrom(support, xi, at, touching, out);
  Reflexes &r = rig.reflexes;
  float thrown;
  Vec3 way = thrownWay(r.acts, thrown);
  at.thrown = false;
  if (thrown <= 0 || !touching || r.steps > 0 || r.acts.stepped || r.swing >= 0 || support.n == 0)
    return runs;
  float reach = support.at[0].Dot(way);
  for (int k = 1; k < support.n; ++k) reach = std::max(reach, support.at[k].Dot(way));
  // Within that reach, its soles hold it as they do any (`runsFrom`): none of it is a catch.
  float lead = xi.Dot(way) - reach;
  // How far past its planted ankles that point stands (`plantedReach`) — as the throw begins,
  // before its legs push: where its throw alone carries it from.
  float ahead = xi.Dot(way) - plantedReach(r, way);
  if (r.acts.thrownFor <= dt) r.acts.thrownFrom = ahead;
  if (lead <= std::max(out, 0.0f)) return runs;
  out = lead;
  at.thrown = ahead <= r.acts.thrownFrom + r.acts.thrownReach;
  return xi - way * lead + at.pushed;
}

/// A step on its way moves on first (`swingStep`), its capture point running from where its soles
/// stand now (`thrownRuns`); come down at this step, the foot it came down on stands in its support
/// from this step (`landedOn`): the catch it answers, the stance it closes, the foot it leaves
/// behind and the ground's push all read it there. Read against the sole it had left, a point that
/// foot caught still stood a stride past its soles, the stride the foot it left behind, its knees
/// at their limit, was then weighed against (`goesOn`): shoved back or aside at 1.6 legs a second,
/// a 1.8 m body lost its balance in the frame its first step came down. Where its capture point
/// `xi` runs from, `out` past its soles, `touching` whether a sole is down, and in its pendulum
/// `at` whether it is the catch an act asks by throwing it (`Pendulum::thrown`).
Vec3 swingOn(Rig &rig, Vec3 xi, Pendulum &at, Polygon &support, bool &touching, float &out, bool feet, float dt) {
  Reflexes &r = rig.reflexes;
  Vec3 runs = thrownRuns(rig, support, xi, at, touching, out, dt);
  if (int swung = r.swing; swung >= 0) {
    swingStep(rig, xi, runs, at, dt);
    if (r.swing < 0 && r.legs[swung].planted && landedOn(rig, r.legs[swung], at.up, support, feet)) {
      touching = true;
      r.unsupported = 0;
      runs = thrownRuns(rig, support, xi, at, touching, out, dt);
    }
  }
  return runs;
}

/// Its stance's reference, where it drives its capture point `xi` (`balance`), from the animation's
/// centre carried to where its feet stand, `stance` (`pendulumOf`): leant away from an edge that
/// holds it back (`teeterLean`), as an act leans it, `acting` whether one is live (`Acts::lean`),
/// toward what its hands reach for (`reachLean`), and along the way an act throws it as far as
/// its capture point (`Acts::goes`), at an edge too; `feet` whether an act asks
/// anything of them, `touching` whether a sole is down.
Vec3 stanceReference(Rig &rig, const Polygon &support, Vec3 stance, Vec3 xi, const Pendulum &at, bool touching, bool acting, bool feet, float dt) {
  const Reflexes &r = rig.reflexes;
  // Closing its stance (`closeStance`), its weight is brought onto the sole that stays and held
  // there while the other foot comes to its place (`closingOver`): nothing else leans it.
  if (r.closing >= 0 && !feet) return closingOver(rig, support, xi, at, dt);
  Vec3 reference = stance + teeterLean(rig), within;
  if (acting) reference += r.acts.lean;
  // On its feet, what its hands reach for past their arms leans it — an act on its feet brings it
  // where that act asks.
  if (touching && !feet) reference += reachLean(rig, reference, at);
  // Thrown its way, it means to go where it is thrown: along that way its reference is never
  // behind its capture point, by the throw's share — it comes to rest where that point stands,
  // and is not brought back over the feet it threw itself off. At an edge too: its lean away from
  // the edge (`teeterLean`) is part of that reference, and along that way the carry undoes it, up
  // to that point.
  float thrown;
  if (Vec3 way = thrownWay(r.acts, thrown); thrown > 0)
    reference += way * (std::max((xi - reference).Dot(way), 0.0f) * thrown);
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
  return reference;
}

/// Its stumble on, the foot it left behind comes to its place beside the other as soon as the
/// stance it closes holds its capture point, as its stance stands turned — on its way, it is the
/// catch where that stance would leave that point past what it and its trunk bring back
/// (`closeStance`) —; an act on its feet asks its own, and off them there is none to close.
void closeOnFeet(Rig &rig, Vec3 xi, float back, const Pendulum &at, Quat turn, bool feet, bool touching) {
  if (feet || !touching) rig.reflexes.closing = -1;
  else closeStance(rig, xi, back, at, turn);
}

/// Reads where `rig` stands at a step of `dt` (`balance`): its support and its pendulum `at`, its
/// planted soles gone with what moves them; `feet` whether an act asks anything of them, `pull` the
/// pull of gravity on it, `touching` whether a sole is down; its capture point `xi` from its
/// velocity over the floor it stands on (`moving`), where that point runs from (`runs`, `out` past
/// its soles: `swingOn`) and its stance's reference for it (`stanceReference`); `walks` whether an
/// act walks it (`walking`). False when it is lost first: its trunk tipped past upright, or its
/// flight outlasting a landing (`flownOut`).
bool readCapture(Rig &rig, Pendulum &at, Polygon &support, bool &feet, float &pull, bool &touching, Vec3 &moving,
                 Vec3 &xi, bool &walks, float &out, Vec3 &runs, Vec3 &reference, float dt) {
  Reflexes &r = rig.reflexes;
  at.up = upward();
  // Held back at an edge, it leans its weight away from it (`ragdollEdge.cpp`); an act leans it
  // its own way, and may leave it part of its weight (`Acts::lean`, `Acts::weigh`); an act on its
  // feet asks what it asks of them (`FeetAsk`).
  bool acting = r.acts.live.any();
  feet = acting && r.acts.feet.asked;
  // Its planted soles go with what moves them: a floor that moves, their own slide
  // (`ragdollGround.cpp`) — on still ground that holds them, nothing to ask.
  if (r.afoot & AFOOT_RIDES) rideGround(rig, at.up, dt);
  // No sole down, a step on its way or not, counts toward the fall: a step leaves from a foot.
  pull = pullOn(rig);
  touching = feetDown(rig, at.up, support, feet, pull, dt);
  if (trunkTilt(rig) < rig.tuned[TUNE_BALANCE_UPRIGHT]) return false;
  // Off the ground, lost once its flight outlasts a landing (`flownOut`).
  if (flownOut(rig, at.up, pull, feet)) return false;
  Vec3 stance = pendulumOf(rig, at, pull);
  // Its capture point in the frame of the floor it stands on: from its velocity over that floor.
  bool rides = (r.afoot & AFOOT_RIDES) && r.rode;
  moving = flat(rides ? r.velocity - r.floorVelocity : r.velocity, at.up);
  xi = at.centre + moving / at.omega;
  // It leans into what pushes it steadily, its capture point read where it carries it (`leanInto`).
  if (acting || rides) xi += leanInto(rig, at);
  walks = walking(r);
  // A step on its way moves on first, the foot it comes down on in its support (`swingOn`).
  runs = swingOn(rig, xi, at, support, touching, out, feet, dt);
  reference = stanceReference(rig, support, stance, xi, at, touching, acting, feet, dt);
  // As the acts on its feet read it (`ragdollActsStand.cpp`), asked of it at the step before: from
  // its centre, and from where it means it — what presses it past its own walk (`Reflexes::pressed`).
  if (feet) {
    r.capture = xi - at.centre;
    r.pressed = xi - reference;
  }
  return true;
}

/// The centre of pressure `rig` asks of its soles (`support`) at a step of `dt` (`balance`): its
/// capture point `xi` driven to its stance's `reference` — `want`, `beyond` how far past its soles
/// — within them, or past them at their edge, as far as its trunk and arms spend what they take of
/// it (`held` their momentum, `taking` what they take at this step: none as an act walks it,
/// `walks`); `front` the way it faces, `weight` the weight it stands on — gravity's `pull` on it —,
/// `touching` whether a sole is down, `out` how far past its soles its capture point runs from.
Vec3 pressureOf(Rig &rig, const Pendulum &at, const Polygon &support, Vec3 xi, Vec3 reference, float pull, bool walks,
                bool touching, float out, Vec3 &want, Vec3 &front, float &weight, float &beyond, Momentum &held,
                Momentum &taking, float dt) {
  const Reflexes &r = rig.reflexes;
  // The centre of pressure: the capture point driven to the reference, within the soles; past
  // them, the line of the ground's force goes on while its trunk and arms take the momentum.
  want = xi + (xi - reference);
  Vec3 nearest;
  front = facing(rig, at.up);
  weight = r.loaded * pull;
  beyond = outside(support, want, at.up, nearest);
  Vec3 way = (want - nearest).NormalizedOr(Vec3::sZero());
  // Walking (`FeetAsk::upright`), its trunk takes none: no catch, it answers by its feet alone —
  // what it took before, it still gives back as it straightens (`giveBack`, `hipBend`). Closing
  // its stance (`closeStance`), it takes as in a catch what its feet cannot press of its weight's
  // way onto the sole that stays: taking none there, a capture point caught at that sole's outer
  // rim — its step cut short by its reach, its trunk bringing the rest back — could never come
  // within it, nor the foot left behind leave. Its capture point within its soles (`out`), the
  // pressure at their edge stands past it on its way and brings it back alone — its ankles hold it,
  // its hips are for a fall —: its trunk spends nothing (`spend`). Spending there, a body whose 5 kg
  // crate's stand was taken from its hands, its capture point at its soles' edge, asked its
  // pressure a hair past them every other step: what its trunk took grew to 15 N·m·s in 36 steps,
  // it bowed, its arms took the crate 0.24 m down, and a step left.
  held = momentumOf(rig, way, bendWay(rig, way, front), at.up, at.omega, weight);
  taking = walks ? Momentum{0, 0, 0} : held;
  float spent = touching && out > 0 && beyond > support.pad ? spend(rig, taking, beyond - support.pad, way, weight, dt) : 0.0f;
  return !touching || beyond <= support.pad ? anklesPress(rig, support, xi, want, at, touching, dt) : nearest + way * (support.pad + spent);
}

/// How long its reaction to a catch has run at a step of `dt`, `reacts` whether it reacts to one at
/// this step, `thrown` whether that catch is the one an act of its own asks by throwing it
/// (`Pendulum::thrown`: its capture point read along that way past the ends of the soles it was
/// thrown off, carried no farther than that throw alone carries it from where it stood, read from
/// their planted ankles, `thrownRuns`): a step more of it, none off it. A body its own act throws
/// knew where it went as it asked it: its reaction to that catch has run since that act's first
/// step (`Acts::thrownFor`), not since its capture point left its soles. To a catch the throw does
/// not ask — a shove, a hit, while the act lasts —, it reacts as to any. Counted from where that
/// point left its soles, a cooked body 0.78 m in the leg thrown aside at 0.79 m/s stood it past its
/// feet's ends 0.15 s on and lifted its far foot 0.1 s later, its reaction still running: its catch
/// was then read as that foot's step, held on its own side of the other, one in place (`toAnswer`)
/// — none to react to —, no foot stepped, and it tipped over the foot on its way and fell 1.1 s on.
float reactedFor(const Reflexes &r, bool reacts, bool thrown, float dt) {
  if (!reacts) return 0;
  float known = thrown ? r.acts.thrownFor : 0.0f;
  return std::max(r.reacting + dt, known);
}

/// Answers `rig`'s capture point `xi` at a step of `dt` (`balance`), running from `runs` (`out`
/// past its soles, `touching` whether a sole is down): a step it takes, begins or keeps on, else
/// held back at an edge, else lost — false —; `back` what its trunk and arms bring back of that
/// point from what they take (`taking`) of its `weight` (`broughtBack`), its steps for it planned
/// once (`plans`), its velocity over its floor `moving` steadied (`steadied`); `feet` whether an
/// act asks anything of them.
bool answerCatch(Rig &rig, const Pendulum &at, Vec3 xi, Vec3 runs, float out, bool touching, bool feet, Vec3 moving,
                 const Momentum &taking, float weight, StepPlans &plans, float &back, float dt) {
  Reflexes &r = rig.reflexes;
  float slack = rig.tuned[TUNE_STEP_SLACK];
  // Its capture point past what its feet and that momentum bring back, it steps a reaction later
  // (`body.reaction`) — at once when it already stumbles; a reaction after the act that throws it
  // began, for its own throw's catch (`reactedFor`) —, from a foot on the ground: the reaction
  // runs on while a foot hops. With no step to take it is lost — at once when no steps would catch
  // it (`canStep`), its reaction is to what it can answer; once its steps no longer gain on that
  // point (`startStep`) —, unless an edge holds it back and its weight is not yet over it. The step
  // is aimed at where that point stands as its foot comes down (`landsAt`): past its soles it runs
  // from their nearest edge — the nearest the ground's force can pass, whatever pressure its
  // stance asks: one that leans it on purpose asks it at the far edge, and the point goes where it
  // is meant, not away —; no sole down, from its centre; within its soles they hold it, and it
  // stays. Its stance's reference for that point stands within its soles
  // (`balance.leanWithin`), behind a point past them: the pressure that point asks stands farther
  // out still, and it falls away from their edge — no nearer that reference as it goes. What its
  // trunk and arms still bring back of it (`brought`) is no fall: it steps only for what they leave
  // of it. But it aims that step at where the point itself lands: what they hold, they spend while
  // the foot swings — the ground's force carried past the sole it stands on (`spend`) —, which
  // slows that point, and its foot comes down past where it comes to. Aimed short by what they
  // would bring back, the foot came down short twice over — that momentum gone by the landing, and
  // the shortfall grown e^(ω·T) by the forecast —: shoved toward its front, a body took six steps,
  // the last four of 7 cm, its capture point never back within its feet, its trunk never straight.
  // What a push leans it by (`Pendulum::pushed`) runs with none of it: its speed alone carries that
  // point on, and a push that ends as its foot comes down — a swung weapon's — strode it 0.8 m at
  // 0.6 m/s, into a split. A walk's steps (`FeetAsk::upright`) are no catch: each lands behind
  // where that point comes to by what keeps the walk at its pace (`walkBehind`), its legs in turn
  // (`chooseLeg`). Where the step that would catch it is one in place, its feet hold that point
  // where it stands: no catch to answer (`toAnswer`). Where a low wall's face stands before that
  // point past what a step set against it answers, no step does: it goes over (`wallBars`).
  float asks = toAnswer(rig, xi, runs, at, out, touching, plans);
  back = broughtBack(rig, taking, at, weight, asks, slack);
  bool past = r.swing < 0 && asks > slack && asks > back + slack;
  if (past && touching && wallBars(rig, xi, back, slack, at.up)) return false;
  // An asked hop's flight (`FeetAsk::keep`, no sole down) is no reaction's: it comes down where its
  // flight takes it, both feet together. Counted through it, its 0.25 s flight answered its first
  // sole down with a step at once, the other leg swung up as it landed and the body sank on one.
  bool flies = feet && !touching && (r.acts.feet.keep[0] || r.acts.feet.keep[1]);
  r.reacting = reactedFor(r, past && !flies, at.thrown, dt);
  bool steps = past && touching && (r.steps > 0 || r.reacting > reactionOf(rig));
  // A step begun at this step — at the one the last came down at, in a row — moves on at once.
  bool began = steps && startStep(rig, xi, runs, at, out, plans);
  bool answered = !past || !touching || (steps ? began : canStep(rig, xi, runs, at, out, plans));
  if (!answered && !teeterHolds(rig, out)) return false;
  if (began) swingStep(rig, xi, runs, at, dt);
  steadied(rig, xi, asks, moving, at.up, dt);
  return true;
}

/// The balance of a standing body over a step of `dt`: false when it is lost.
bool balance(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  Pendulum at;
  Polygon support;
  bool feet, touching, walks;
  float pull, out;
  Vec3 moving, xi, runs, reference;
  // Where it stands, its capture point, and where its stance drives that point (`readCapture`).
  if (!readCapture(rig, at, support, feet, pull, touching, moving, xi, walks, out, runs, reference, dt)) return false;
  Vec3 want, front;
  float weight, beyond;
  Momentum held, taking;
  // The pressure that point asks of its soles, and what its trunk and arms take (`pressureOf`).
  Vec3 pressure = pressureOf(rig, at, support, xi, reference, pull, walks, touching, out, want, front, weight, beyond, held, taking, dt);
  StepPlans plans;
  float back;
  // That point past what its feet and its trunk bring back, it steps or is lost (`answerCatch`).
  if (!answerCatch(rig, at, xi, runs, out, touching, feet, moving, taking, weight, plans, back, dt)) return false;
  Quat turn = stanceTurn(r, at.up);
  // Its stumble on, the foot it left behind comes to its place beside the other (`closeOnFeet`).
  closeOnFeet(rig, xi, back, at, turn, feet, touching);
  // Its capture point and the pressure it asks within its feet, its trunk straightens (`straightens`).
  if (straightens(r, touching, out, beyond, support.pad)) giveBack(rig, support, want, front, at, weight, dt);
  Quat bend = hipBend(rig, held.trunk, front, at.up, dt);
  // Its pose is held about its centre: across up on its feet, at the level they stand
  // (`Reflexes::level`); whole off the ground, where nothing but its weight moves it.
  Vec3 shift = r.own - at.clipCentre;
  // What its ground asks of the step, as a step come down at this one left it (`swingStep`).
  uint8_t afoot = r.afoot;
  if (!readFooting(rig, afoot, at.up, pull, dt)) return false;
  // Stood up from its pose, its stance leans its pelvis and its trunk as they leant, coming up with
  // its crouch (`stanceLean`), then turns them as its heading asks.
  Quat lean = Quat::sIdentity(), posed = stanceLean(r, lean) ? (lean * turn).Normalized() : turn;
  // Its stance rises from where the step before aimed its pelvis (`riseFrom`), aimed anew or not.
  Vec3 stood = touching ? flat(shift, at.up) + at.up * r.level : shift;
  float was = r.lowered, most = rig.tuned[TUNE_BALANCE_DROP_LOST] * legLength(r);
  float drop = aimStance(rig, at, stood, posed, bend, was, dt, touching);
  // Its legs asking the pelvis lower than they hold it, the foot it left behind closes on the other
  // (`closeBehind`), its stance aimed anew; still past it, or none closing, its knees give way
  // (`kneesHold`) unless a foot left down stands where its step puts it, the other's drop held.
  if (drop > most && closeBehind(rig, xi, runs, at, out, moving, turn, plans))
    drop = aimStance(rig, at, stood, posed, bend, was, dt, touching);
  if (!kneesHold(rig, xi, runs, at, moving, touching, drop, most, plans)) return false;
  float swingHold = rig.tuned[TUNE_STEP_HOLD];
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    part.carry = touching ? 1.0f : 0.0f;
    if (r.swing >= 0 && part.leg == r.swing) part.driveHold *= swingHold;
  }
  // The ground pushes through the soles on it alone (`pushStance`).
  if (touching) pushStance(rig, at, pressure, afoot, pull, dt);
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

/// Its balance let go of — the reflex set to 0, its legs taken back by the animation —, its trunk
/// gives back no momentum it took, nor does its pelvis rise from the drop it was aimed at; the step
/// it was taking and the feet it stood on are no more: it neither stumbles nor teeters, nor rides a
/// floor or minds its footing — what only its balance sets, forgotten once.
void unbalanced(Rig &rig) {
  Reflexes &r = rig.reflexes;
  r.hips = r.taken = Vec3::sZero();
  r.lowered = r.crouched = 0;
  // Nor do the hands a stance stood up from its pose on bear with its soles (`handsBear`).
  r.landing.hands = 0;
  if (r.afoot || r.tripped) forgetGround(r);
  if (!(r.swing >= 0 || (r.bits & (RAGDOLL_STATUS_STUMBLING | RAGDOLL_STATUS_TEETERING)) || r.legs[0].planted || r.legs[1].planted))
    return;
  r.swing = r.closing = -1;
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

/// A head or an arm posed anew over the stance moved the pose's centre (`Reflexes::reposed`): it
/// is set back under the body's (`centreStance`), the pose held where the body stands — on its
/// feet lowered no faster than its weight brings it down over `dt` (`roomUnder`). False past a
/// planted leg's reach: it is lost.
bool centreReposed(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  Vec3 up = upward();
  float dropped = r.lowered + r.crouch, room = r.aloft ? UNREACHED : dropped + roomUnder(rig, up, pullOn(rig), dt);
  float centred = centreStance(rig, up, dropped, room, namedOnToes(rig));
  if (std::isinf(centred)) return false;
  r.lowered += centred;
  return true;
}

/// Its first step aimed — stood again (`standUp`), its balance taken anew —, each part's aim moves
/// as the part does, a planted sole's not at all: its holds carry on what it moves at, stopped no
/// harder than they pull — and a landing's no harder than its legs brake it —, never at once, over
/// `dt`.
void settleAims(Rig &rig, float dt) {
  if (rig.reflexes.aimedLast) return;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    part.aimBefore = fixedPart(rig, int(i)) ? part.aim : part.aim - part.speed * dt;
    part.aimBeforeTurn = part.aimTurn;
  }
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
  // What each leg's hip swings (`swingPush`), read once: a leg lost swings none.
  for (int s = 0; s < 2; ++s) r.legsInertia[s] = r.legs[s].thigh >= 0 ? legInertia(rig, r.legs[s]) : 0.0f;
  // Its centre's, as what reads it reads the chest now — its centre's path cast to the ground
  // (`impactOf`): its bone's origin stands a half chest lower, which read a drop's feet 0.15 m
  // higher than they were.
  const RagdollPartState &chest = rig.parts[size_t(r.chest)];
  r.chestHeight = (chest.restAt + chest.restTurn * chest.centre).GetY() - rig.low;
}

uint8_t handsOnGround(const Rig &rig, Vec3 up, Vec3 (&at)[2], Quat (&turn)[2]) {
  uint8_t down = 0;
  for (int s = 0; s < 2; ++s) {
    if (!groundUnderHand(rig, s, up)) continue;
    const RagdollPartState &end = rig.parts[endOf(rig.reflexes.arms[s])];
    at[s] = end.now;
    turn[s] = end.nowTurn;
    down |= uint8_t(handBit(s));
  }
  return down;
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
  r.swing = r.closing = -1;
  r.closed = false;
  for (Leg &leg : r.legs) leg.planted = false;
  // The level its feet stood at is not the one it stands up at: its model is put where it rises;
  // nor does its next stance rise from the drop its pelvis was aimed at (`riseFrom`), nor from
  // the crouch it took (`paceCrouch`).
  r.level = r.lowered = r.crouched = 0;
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
  // Its balance let go of, what only its balance sets is forgotten (`unbalanced`).
  if (!balancing) unbalanced(rig);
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
  // A head or an arm posed anew moved the pose's centre: set back under the body's
  // (`centreReposed`) — past a planted leg's reach, it is lost.
  if (balancing && r.reposed && !centreReposed(rig, dt)) return loseBalance(rig);
  anchorLegs(rig, dt);
  turnToAims(rig);
  settleAims(rig, dt);
  rig.aimed = true;
}

}  // namespace trillion
