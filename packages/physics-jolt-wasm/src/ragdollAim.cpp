// The aim (`ragdollReflexes.h`, control law 10): an arm held out on the line from the eyes to a
// point, its hand turned so what it holds — its weapon's line of fire, else its own axis — passes
// through the point, its forearm turning the hand over as far as it turns, a held weapon held as
// one body with the hand and its weight borne as the arm's own (`holdWeapons`); a weapon the other
// hand supports shouldered, held level from the shoulder under the eyes, that hand's tip on its
// support. The elbow bends to the side its joint bends it to, swung about the line from the
// shoulder to the wrist as far as keeps the upper arm's twist within its shoulder's range; the arm
// and what it holds sweep as one about the shoulder from where its wrist is, coming up to the arm's
// speed and slowing from it. A shoulder points its arm no further round than across the chest, up,
// down and out past its side, never behind the back; a point nearer than the hand draws it in.
#include "ragdollArms.h"

#include <Jolt/Physics/Body/BodyLock.h>

#include <cmath>
#include <limits>

using namespace JPH;

namespace trillion {

namespace {

/// How far across its shoulder-to-wrist line a way must reach, a sine, to name a side the elbow
/// bends to: nearer the line, none.
constexpr float SIDE_NAMED = 0.05f;

/// A weapon's frame in the world now; false when its body is gone or it names none.
bool weaponFrame(const Weapon &weapon, Vec3 &position, Quat &turn) {
  if (weapon.body.IsInvalid()) return false;
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), weapon.body);
  if (!lock.Succeeded()) return false;
  position = Vec3(lock.GetBody().GetPosition());
  turn = lock.GetBody().GetRotation();
  return true;
}

/// `way` held within `most` radians of `axis`, both unit vectors.
Vec3 withinCone(Vec3 way, Vec3 axis, float most) {
  float along = way.Dot(axis);
  if (along >= std::cos(most)) return way;
  Vec3 across = (way - axis * along).NormalizedOr(axis.GetNormalizedPerpendicular());
  return axis * std::cos(most) + across * std::sin(most);
}

/// An arm's aim once there: its wrist, and its elbow from its shoulder (with no hand).
struct Hold {
  Vec3 wrist, pole;
};

/// Where `arm`'s wrist is held to aim along `way` from `shoulder` at `target`, `out` from the
/// shoulder: on the line from the eyes to the target — the hand on the line of sight —, unless what
/// it holds is `shouldered` — its stock at the shoulder, under the eyes — or that line passes
/// further than `out` from the shoulder: then along `way` from the shoulder. With no hand to turn,
/// the forearm itself points along the aim, its tip as near the line of sight as the upper arm
/// brings it — the elbow raised toward the eyes.
Hold aimedWrist(const Rig &rig, const Arm &arm, Vec3 shoulder, Vec3 way, Vec3 target, float out, bool shouldered,
                Pose pose) {
  const Reflexes &r = rig.reflexes;
  Hold hold{shoulder + way * out, Vec3::sZero()};
  if (r.head < 0 || shouldered) return hold;
  const RagdollPartState &head = rig.parts[r.head];
  Vec3 eye = centreAs(head, pose);
  Vec3 line = (target - eye).NormalizedOr(way), off = eye - shoulder;
  if (arm.hand < 0) {
    Vec3 centre = shoulder + way * arm.lowerLength, near = eye + line * (centre - eye).Dot(line) - centre;
    float away = near.Length(), upper = arm.upperLength;
    hold.pole = away > upper ? near * (upper / away) : near + line * std::sqrt(upper * upper - away * away);
    hold.wrist = centre + hold.pole;
    return hold;
  }
  float along = off.Dot(line), inside = along * along - off.LengthSq() + out * out;
  if (inside > 0) hold.wrist = eye + line * (std::sqrt(inside) - along);
  return hold;
}

/// The side `arm`'s elbow bends out to from the line from its shoulder along `reach`: the side it
/// stands to in the animation — off the animation's own line by `aim.elbowBent` of its upper arm or
/// more; where the animation holds the arm straighter, the side its joint bends it to, away from
/// where its forearm bends about its hinge (`Arm::hinge`) as the animation turns the upper arm; for
/// an elbow that bends both ways, `back`, else down —, carried round onto `reach` by the least turn,
/// as its upper arm is turned the least from the animation's: the side its joint bends it to, its
/// upper arm untwisted.
Vec3 elbowSide(const Rig &rig, const Arm &arm, Vec3 reach, Vec3 back, Vec3 up) {
  const RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
  Vec3 shoulder = clipAt(upper, upper.joint), elbow = clipAt(lower, lower.joint) - shoulder;
  Vec3 line = (clipAt(lower, lower.tip) - shoulder).NormalizedOr(reach);
  Vec3 bent = elbow - line * elbow.Dot(line);
  if (bent.Length() >= rig.tuned[TUNE_AIM_ELBOW_BENT] * arm.upperLength) return Quat::sFromTo(line, reach) * bent;
  if (arm.oneWay) bent = upper.atTurn * (upper.tip - upper.joint).NormalizedOr(Vec3::sAxisY()).Cross(arm.hinge);
  else bent = back - line * back.Dot(line);
  if (bent.Length() < SIDE_NAMED) bent = line * up.Dot(line) - up;
  return Quat::sFromTo(line, reach) * bent;
}

/// What a hand aims, in its own frame: its line — from `muzzle` along `fire` — and the way across
/// that line to the support of the weapon it holds (`under`; zero for none).
struct Line {
  Vec3 muzzle, fire, under;
};

/// The line `arm`'s hand aims: `weapon`'s where it is held (`armed`, its body at `held` turned
/// `heldTurn`), with the way to its support; else the hand's own axis from its wrist: its tip on the
/// line from the wrist through the point, on the point itself one hand's length away — a support held.
Line lineOf(const Rig &rig, const Arm &arm, const Weapon &weapon, bool armed, Vec3 held, Quat heldTurn) {
  const RagdollPartState &hand = rig.parts[arm.hand];
  if (!armed) return {hand.joint, (hand.tip - hand.joint).NormalizedOr(Vec3::sAxisY()), Vec3::sZero()};
  Quat into = hand.nowTurn.Conjugated();
  Line line{into * (held + heldTurn * weapon.muzzle - hand.now), into * heldTurn * weapon.direction, Vec3::sZero()};
  if (weapon.supported) {
    Vec3 off = into * heldTurn * (weapon.support - weapon.muzzle);
    line.under = off - line.fire * off.Dot(line.fire);
  }
  return line;
}

/// `turn`, a hand's, rolled about the line it gives `line` so that the way to the support points
/// down: a weapon held level, its support under its line. As it is with no support off the line,
/// or the line straight up or down.
Quat levelled(Quat turn, const Line &line, Vec3 up) {
  if (line.under.IsNearZero(1e-8f)) return turn;
  Vec3 fire = (turn * line.fire).Normalized(), under = turn * line.under, down = fire * up.Dot(fire) - up;
  if (down.IsNearZero(1e-6f)) return turn;
  return (Quat::sRotation(fire, std::atan2(fire.Dot(under.Cross(down)), under.Dot(down))) * turn).Normalized();
}

/// The twist of `joint` — a part's turn on its parent as its joint's constraint reads it, from the
/// joint's frame on the parent to its frame on the part — about the joint's twist axis, radians,
/// within a half turn either way.
float twistOf(Quat joint) {
  Quat swing, twist;
  joint.Normalized().GetSwingTwist(swing, twist);
  return std::remainder(2 * std::atan2(twist.GetX(), twist.GetW()), 2 * JPH_PI);
}

/// The turn about `axis` (a unit vector in the joint's frame on the parent) that brings `joint`
/// (`twistOf`) to twist `end` radians, within a half turn either way. Turned ψ about that axis, the
/// joint's x and w are each c·(their value at none) + s·(their rate), c and s the cosine and sine
/// of ψ/2: its twist, 2·atan2(x, w), is `end` where x·cos(end/2) = w·sin(end/2) — one turn.
float swivelTo(Quat joint, Vec3 axis, float end) {
  Vec3 v = joint.GetXYZ();
  float x = joint.GetX(), w = joint.GetW(), c = std::cos(0.5f * end), s = std::sin(0.5f * end);
  float xRate = w * axis.GetX() + axis.Cross(v).GetX(), wRate = -axis.Dot(v);
  return std::remainder(2 * std::atan2(s * w - c * x, c * xRate - s * wRate), 2 * JPH_PI);
}

/// Swings `arm`, as `poseArm` posed it for `pose` from `shoulder` to `wrist`, about the line
/// between them — the one turn that leaves its wrist where it is, its elbow swung about that line —
/// the least that brings its upper arm's twist on its parent within its shoulder's range, onto the
/// end the lesser swing reaches: a hold its shoulder can take, which no turn of the trunk under the
/// arm sends to the other end of that range. None within the range, nor once that joint is gone.
void withinShoulder(Rig &rig, const Arm &arm, Vec3 shoulder, Vec3 wrist, Pose pose) {
  RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
  Vec3 line = (wrist - shoulder).NormalizedOr(Vec3::sZero());
  if (!upper.constraint || line.IsNearZero()) return;
  Quat parentTurn = turnAs(rig.parts[upper.parent], pose);
  Quat turn = pose == Pose::Aimed ? upper.aimTurn : (parentTurn * upper.local).Normalized();
  Quat from = (parentTurn * upper.constraint->GetConstraintToBody1()).Conjugated();
  Quat joint = from * turn * upper.constraint->GetConstraintToBody2();
  float turned = twistOf(joint);
  if (turned >= upper.twistMin && turned <= upper.twistMax) return;
  Vec3 axis = from * line;
  float least = swivelTo(joint, axis, upper.twistMin), most = swivelTo(joint, axis, upper.twistMax);
  Quat about = Quat::sRotation(line, std::abs(least) <= std::abs(most) ? least : most);
  if (pose == Pose::Loose) {
    // Its motors' targets: the upper arm's on its parent, the forearm's on the upper arm as it
    // stands (`poseArm`).
    upper.local = (parentTurn.Conjugated() * about * turn).Normalized();
    lower.local = (upper.nowTurn.Conjugated() * about * upper.nowTurn * lower.local).Normalized();
    return;
  }
  // Its aims: each of its bones carried about the line, its joint with it.
  for (int i : {arm.upper, arm.lower, arm.hand}) {
    if (i < 0) continue;
    RagdollPartState &part = rig.parts[i];
    Vec3 carried = shoulder + about * (aimedAt(part, part.joint) - shoulder);
    aimAt(part, carried, (about * part.aimTurn).Normalized());
  }
}

/// `over`, a turn of `part` turned `turn` about its own axis, cut to what its joint's twist range
/// lets it turn from its parent turned `parentTurn`: a forearm turns the hand over no further than
/// it turns, its hold never pushing it against that limit.
Quat withinTwist(const RagdollPartState &part, Quat parentTurn, Quat turn, Quat over) {
  if (!part.constraint) return over;
  Quat toPart = part.constraint->GetConstraintToBody2();
  Quat joint = (parentTurn * part.constraint->GetConstraintToBody1()).Conjugated() * over * turn * toPart;
  float turned = twistOf(joint);
  float past = turned - Clamp(turned, part.twistMin, part.twistMax);
  if (past == 0) return over;
  return (Quat::sRotation((over * turn * toPart * Vec3::sAxisX()).Normalized(), -past) * over).Normalized();
}

/// Turns `arm`'s hand, its wrist at `wrist`, so that its line passes through `point`, a weapon with
/// a support held level; a weapon's line starts off the wrist and moves with the turn, so it is found
/// twice. Its forearm takes the turn about its own axis as far as its joint lets it (`withinTwist`)
/// — a forearm turns the hand over —, its wrist bends the rest, at `aim.wrist` of the page's muscle.
void turnHand(Rig &rig, const Arm &arm, Vec3 wrist, const Line &line, Vec3 point, Vec3 up, Pose pose) {
  RagdollPartState &hand = rig.parts[arm.hand], &lower = rig.parts[arm.lower];
  const RagdollPartState &upper = rig.parts[lower.parent];
  Quat upperTurn = turnAs(upper, pose);
  Quat forearm = pose == Pose::Aimed ? lower.aimTurn : (upperTurn * lower.local).Normalized();
  Quat from = pose == Pose::Aimed ? hand.aimTurn : (lower.nowTurn * hand.local).Normalized(), turn = from;
  for (int k = 0; k < 2; ++k) {
    Vec3 to = point - (wrist + turn * (line.muzzle - hand.joint));
    if (to.IsNearZero(1e-8f)) break;
    turn = levelled((Quat::sFromTo((turn * line.fire).Normalized(), to.Normalized()) * turn).Normalized(), line, up);
  }
  Vec3 axis = forearm * (lower.tip - lower.joint).NormalizedOr(Vec3::sAxisY());
  Quat over = withinTwist(lower, upperTurn, forearm, (turn * from.Conjugated()).Normalized().GetTwist(axis));
  Quat rolled = (over * forearm).Normalized();
  if (pose == Pose::Aimed) {
    aimAt(lower, aimedAt(lower, lower.joint), rolled);
    aimAt(hand, wrist, turn);
  } else {
    // The hand's motor's target on its forearm's, the forearm rolled.
    lower.local = (upperTurn.Conjugated() * rolled).Normalized();
    hand.local = (rolled.Conjugated() * turn).Normalized();
  }
  tone(hand, rig.tuned[TUNE_AIM_WRIST]);
}

/// The other hand of arm `s` on the support of `weapon`, its body at `held` turned `heldTurn`, its
/// tip there, its elbow out as a gripping arm's (`elbowPole`), at `aim.supportArm` and
/// `aim.supportElbow` of the page's muscle, unless that hand aims elsewhere of its own
/// (`supportsAim`) or is not free (`handFree`).
void supportWeapon(Rig &rig, int s, const Weapon &weapon, Vec3 held, Quat heldTurn, Vec3 up, Pose pose) {
  const Targets &t = rig.reflexes.targets;
  const Arm &other = rig.reflexes.arms[1 - s];
  if (((t.aims & handBit(1 - s)) && !supportsAim(t, 1 - s)) || !handFree(rig, 1 - s)) return;
  Vec3 hold = held + heldTurn * weapon.support, from = shoulderOf(rig, other, pose);
  Vec3 back = (from - hold).NormalizedOr(-t.aimWay[s]) * other.handLength;
  Vec3 wrist = wristFrom(rig, other, from, hold + back, elbowPole(rig, 1 - s, pose, up), pose, rig.tuned[TUNE_AIM_STRAIGHT]);
  toneArm(rig, other, rig.tuned[TUNE_AIM_SUPPORT_ARM], rig.tuned[TUNE_AIM_SUPPORT_ELBOW]);
  if (other.hand >= 0) turnHand(rig, other, wrist, lineOf(rig, other, weapon, false, held, heldTurn), hold, up, pose);
}

}  // namespace

float sweepTime(float angle, float fastest, float rise) {
  // Up to its speed and down again within the turn when it is short; else at that speed between.
  if (fastest <= 0) return std::numeric_limits<float>::infinity();
  return angle <= fastest * rise ? 2 * std::sqrt(angle * rise / fastest) : angle / fastest + rise;
}

bool sweepArm(Rig &rig, int s, Vec3 want, float dt, float fastest, float rising) {
  Targets &t = rig.reflexes.targets;
  if (!t.aiming[s]) {
    const Arm &arm = rig.reflexes.arms[s];
    const RagdollPartState &upper = rig.parts[arm.upper];
    t.aiming[s] = true;
    t.aimSpeed[s] = 0;
    t.aimWay[s] = (wristNow(rig, arm) - nowAt(upper, upper.joint)).NormalizedOr(want);
  }
  if (fastest <= 0) fastest = rig.tuned[TUNE_AIM_SPEED];
  if (rising <= 0) rising = rig.tuned[TUNE_AIM_RISE];
  Vec3 axis;
  float left, rise = fastest / rising;
  Quat::sFromTo(t.aimWay[s], want).GetAxisAngle(axis, left);
  t.aimSpeed[s] = std::min({fastest, t.aimSpeed[s] + rise * dt, std::sqrt(2 * rise * left)});
  float most = t.aimSpeed[s] * dt;
  bool reached = left <= most;
  t.aimWay[s] = reached ? want : (Quat::sRotation(axis, most) * t.aimWay[s]).Normalized();
  return reached;
}

bool aimArm(Rig &rig, int s, Vec3 point, Vec3 up, float dt, Pose pose) {
  Reflexes &r = rig.reflexes;
  Targets &t = r.targets;
  const Arm &arm = r.arms[s];
  if (arm.lower < 0) return true;
  Vec3 shoulder = shoulderOf(rig, arm, pose), want = point - shoulder;
  float far = want.Length();
  if (far < 1e-4f) return true;
  Vec3 front = frontAs(rig, pose), side = rightAs(rig, pose) * signOf(s);
  // The point, no further round than its shoulder points (`aim.cone`).
  Vec3 way = withinCone(want / far, (front + side).NormalizedOr(front), rig.tuned[TUNE_AIM_CONE]), target = shoulder + way * far;
  // The wrist is held out at arm's length, drawn in when the other hand holds the weapon too, and
  // for a point nearer than the hand would reach past it — no nearer than `aim.nearest` of its arm.
  const Weapon &weapon = t.weapons[s];
  float length = armOf(arm), nearest = rig.tuned[TUNE_AIM_NEAREST], straight = rig.tuned[TUNE_AIM_STRAIGHT];
  float out = std::min(rig.tuned[weapon.supported ? TUNE_AIM_SHOULDERED : TUNE_AIM_REACH], straight * length);
  out = std::min(out, std::max(far - arm.handLength, nearest * length));
  Hold hold = aimedWrist(rig, arm, shoulder, way, target, out, weapon.supported, pose);
  // The arm and what it holds sweep as one about the shoulder from where its wrist points toward
  // there, its elbow bent to the side its joint bends it to.
  Vec3 reach = hold.wrist - shoulder, toWrist = reach.NormalizedOr(way);
  bool reached = sweepArm(rig, s, toWrist, dt);
  Quat swept = Quat::sFromTo(toWrist, t.aimWay[s]);
  // What it fires kicks (`Acts::kick`): its wrist is drawn back toward its shoulder by that far —
  // no nearer than an aim holds it —, the arm and its line raised about the shoulder by
  // `recoil.climb` of it.
  if (float back = r.acts.kick[s], held = reach.Length(); back > 0 && held > 1e-4f) {
    Vec3 across = t.aimWay[s].Cross(up);
    if (!across.IsNearZero(1e-6f))
      swept = (Quat::sRotation(across.Normalized(), rig.tuned[TUNE_RECOIL_CLIMB] * back / held) * swept).Normalized();
    reach *= std::max(held - back, std::min(held, nearest * length)) / held;
  }
  Vec3 pole = arm.hand < 0 ? swept * hold.pole : elbowSide(rig, arm, t.aimWay[s], -front, up);
  Vec3 wrist = wristFrom(rig, arm, shoulder, shoulder + swept * reach, pole, pose, straight);
  // Its elbow swung about the line to its wrist as far as its shoulder twists its upper arm.
  withinShoulder(rig, arm, shoulder, wrist, pose);
  toneArm(rig, arm, rig.tuned[TUNE_AIM_ARM], rig.tuned[TUNE_AIM_ELBOW]);
  Vec3 held = Vec3::sZero();
  Quat heldTurn = Quat::sIdentity();
  bool armed = weaponFrame(weapon, held, heldTurn);
  // What the hand holds points through the point turned with the arm: through it once there.
  Vec3 sight = shoulder + swept * (target - shoulder);
  if (arm.hand >= 0) turnHand(rig, arm, wrist, lineOf(rig, arm, weapon, armed, held, heldTurn), sight, up, pose);
  if (!armed || !weapon.supported) return reached;
  // Standing, the other hand goes to the support where the aim carries the weapon — held as one
  // with what holds it, it comes there too (`holdWeapons`) —, not where it is on its way.
  if (pose == Pose::Aimed) {
    const RagdollPartState &bearer = rig.parts[endOf(arm)];
    Quat into = bearer.nowTurn.Conjugated();
    held = aimedAt(bearer, into * (held - bearer.now));
    heldTurn = (bearer.aimTurn * into * heldTurn).Normalized();
  }
  supportWeapon(rig, s, weapon, held, heldTurn, up, pose);
  return reached;
}

}  // namespace trillion
