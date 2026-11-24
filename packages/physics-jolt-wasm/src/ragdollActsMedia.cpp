// The acts of a ragdoll in a medium (`ragdollActs.h`, law 16): behaving in the world's water
// (`world.physics.water`, `buoyancy.cpp`) — which alone bears each part up by the water it displaces,
// slows it and, a medium that yields (mud), holds it —, more than half under floating, on its feet
// in it wading, swimming afloat in it; and bouncing on what gives under its feet — a trampoline's
// bed. What it reads of the water is each part's share under it, which the water's own pass tells it
// at each step (`noteRagdollWater`); what moves it is the medium's own forces on its own parts and
// what gives under it, through its muscles, its stance's steps and the landing law
// (`ragdollRoll.cpp`): nothing pushed on it from outside. Word layouts:
// `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "ragdollArms.h"
#include "ragdollStep.h"

#include <Jolt/Physics/Body/BodyLock.h>

#include <cmath>
#include <limits>

using namespace JPH;

namespace trillion {

namespace {

/// A bounce's stages (`stageOf`): in the air, and on what gives under it — a sole down on it.
enum Stage : int { AIR, BED };

/// A stroke as long both ways: an untrained swimmer's, which pushes the water no more one way than
/// the other.
constexpr float EVEN = 0.5f;

/// Whether a bounce's law has `r`: a trained landing's muscle (`FallReflexes::trained`) and its
/// landing not missed — neither rolling out of it nor meeting the ground spread (law 16 of
/// `ragdollReflexes.h`).
bool bouncing(const Reflexes &r) {
  const Landing &l = r.landing;
  return r.inFall.trained > 0 && l.roll < 0 && l.take != Take::Roll && l.take != Take::Spread;
}

/// Whether a planted sole of `r` stands on what gives under it (`Met::gives`): a dynamic body.
bool onWhatGives(const Reflexes &r) {
  for (const Leg &leg : r.legs)
    if (leg.planted && leg.ground.gives) return true;
  return false;
}

/// Whether the world's water told `rig` of its parts at this step (`noteRagdollWater`): their
/// shares under it (`RagdollPartState::wet`) are this step's.
bool inWater(const Rig &rig) { return rig.reflexes.acts.media.wetAt == world().step; }

/// What the medium `rig` stands in holds its planted `leg` by as it starts to lift it, N: each of
/// its parts by the share of it under (`mudHold`, the medium's own law); none in water.
float legHeld(const Rig &rig, const Leg &leg, Vec3 up) {
  const Media &media = rig.reflexes.acts.media;
  if (media.yield <= 0 && media.suction <= 0) return 0;
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  float held = 0;
  for (int i : {leg.thigh, leg.calf, leg.foot}) {
    if (i < 0 || rig.parts[i].wet <= 0) continue;
    if (const Body *body = locks.TryGetBody(rig.ragdoll->GetBodyID(i))) held += mudHold(*body, up, rig.parts[i].wet, media.yield, media.suction);
  }
  return held;
}

/// WADE through the world's water — or mud —, standing in it: its foot lifted `water.wade` over
/// its surface as it steps — as many times a step's lift as that takes; none for a body that lifts
/// no foot (`step.lift` 0) —, its step as much longer as its foot's way over it, up and down again
/// over a step a leg long; a planted leg the medium holds past what that leg pulls out with
/// (`water.pull` of its weight as its strength and that leg's leave it) stays: it steps no more
/// with it (`FeetAsk::stuck`). How deep it wades is kept for its arms (`Media::waded`); with
/// `water.wade` none, it steps as on dry ground.
void wade(Rig &rig, float w, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Acts &a = r.acts;
  a.media.waded = 0;
  float clear = rig.tuned[TUNE_WATER_WADE];
  if (clear <= 0 || a.floats || r.phase != Phase::Standing || !twoLegs(rig) || !inWater(rig)) return;
  // It wades where the medium covers a planted sole, over its own thickness: a puddle is stood in.
  float level = a.media.level, deep = 0;
  for (const Leg &leg : r.legs)
    if (float over = level - leg.plantLow; leg.planted && over > 2 * rig.parts[soleOf(leg)].radius) deep = std::max(deep, over);
  if (deep <= 0) return;
  a.media.waded = deep;
  FeetAsk &feet = a.feet;
  float legs = legLength(r), lift = rig.tuned[TUNE_STEP_LIFT] * legs, high = deep + clear;
  if (lift > 0) feet.stepLift *= 1 + (std::max(high / lift, 1.0f) - 1) * w;
  float longer = std::sqrt(legs * legs + 4 * high * high) / std::sqrt(legs * legs + 4 * lift * lift);
  for (float &time : feet.stepTime) time *= 1 + (std::max(longer, 1.0f) - 1) * w;
  float pulls = rig.tuned[TUNE_WATER_PULL] * weightOf(rig) * strengthOf(rig);
  for (int s = 0; s < 2; ++s)
    if (r.legs[s].planted) feet.stuck[s] = feet.stuck[s] || legHeld(rig, r.legs[s], up) * w > pulls * a.leg[s];
  feet.asked = true;
}

/// A BOUNCE's step on what gives under it (`Bounce`): on its feet on it, asked to bounce some
/// height, trained, it leaves its stance for it (`leaveFeet`) — its legs ride it; off its feet, its
/// law has it while it is bouncing (`bouncing`), its stage read from a sole down on it or none: come
/// down after a flight, how high that flight went over where it comes down, how fast it met the bed —
/// no slower than the height asked lands it —, and how it drives the bed this time (`Bounce::drive`):
/// its flight under the height asked, it pumps it, over it, it gives to it, by their difference over
/// the higher of the two.
void askBounce(Rig &rig, Act &act, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Bounce &b = r.acts.media.bounce;
  bool on = (act.flags & ACT_FLAG_ON) != 0;
  if (r.phase == Phase::Standing && on && act.value > 0 && r.inFall.trained > 0 && onWhatGives(r)) leaveFeet(rig);
  if (r.phase != Phase::Falling || !bouncing(r)) {
    b.held = false;
    return;
  }
  bool down = soleOnGround(rig, up);
  float high = r.centre.Dot(up), rising = r.velocity.Dot(up);
  if (!b.held) {
    b = Bounce{};
    b.held = true;
    b.top = high;
    toStage(act, down ? BED : AIR);
  }
  if (stageOf(act) == BED) {
    if (down) return;
    b.top = high;
    toStage(act, AIR);
    return;
  }
  b.top = std::max(b.top, high);
  if (!down) return;
  float flight = b.top - high, most = std::max(act.value, flight);
  b.drive = most > 0 ? (act.value - flight) / most : 0.0f;
  b.met = std::max(-rising, std::sqrt(2 * pullOn(rig) * act.value));
  toStage(act, BED);
}

/// Holds `rig`'s head up to breathe: its face turned from where the animation holds it on its
/// pelvis the least way onto `look`, level along its way — tipped back toward the sky by the share
/// of its head under the water (`RagdollPartState::wet`), as a body does that cannot keep its mouth
/// out —, its muscle at least `muscle` of the page's, no further than its neck turns.
void headUp(Rig &rig, Vec3 look, Vec3 up, float muscle) {
  const Reflexes &r = rig.reflexes;
  if (r.head < 0) return;
  RagdollPartState &head = rig.parts[r.head];
  const RagdollPartState &pelvis = rig.parts[r.pelvis];
  float sunk = head.wet;
  look = (look * (1 - sunk) + up * sunk).NormalizedOr(up);
  Quat held = (pelvis.nowTurn * pelvis.atTurn.Conjugated() * head.atTurn).Normalized();
  Quat turn = (Quat::sFromTo(held * r.face, look) * held).Normalized();
  head.local = (rig.parts[head.parent].nowTurn.Conjugated() * turn).Normalized();
  tone(head, muscle);
}

/// The share of `swim.strength` a stroking arm bears at `turn` of its stroke, `power` of it
/// pulling: all of it as it pulls; brought back over the rest, what moves it as far in that longer
/// time — the water's drag on it and its own inertia each go as the square of its speed there:
/// (power / (1 − power))² of it —, a swimmer's recovery relaxed. An arm at its strength's end goes
/// no faster asked faster: borne as much both ways, it comes back as fast as it pulled and its
/// stroke pushes nothing on. An even stroke bears as much both ways.
float bearsAt(float turn, float power) { return turn < power ? 1.0f : Square(power / (1 - power)); }

/// Its free arms' stroke at `turn` of it, `power` of it pulling: each hand from `swim.reach` along
/// `along` from its shoulder back to `swim.pull` past it, sweeping `swim.sweep` out to its side
/// and in again, then brought straight back over the rest of the stroke, its elbow out; each joint
/// of the arm bearing `swim.strength` of its weight as it pulls, as it comes back what moves it
/// there in that longer time (`bearsAt`), by `w`. As trained as `skill`, the whole stroke let down
/// along `up` as far as its reach would bring its hand out of the water — its wrist its hand's
/// length and its end's radius under the surface (`Media::level`) —, a reach let down within its
/// folded arm of its shoulder moved out to its side at that height (`folded`): a hand in the air
/// pulls on nothing. Its pull fast and its recovery slow, the water's drag on its own hand and arm
/// (the world's water, `buoyancy.cpp`) is more back than forth: what carries it along.
void strokeArms(Rig &rig, Vec3 along, Vec3 up, float turn, float power, float skill, float w) {
  const Reflexes &r = rig.reflexes;
  Vec3 right = rightNow(rig), across = (right - along * right.Dot(along)).NormalizedOr(along.GetNormalizedPerpendicular());
  float reach = rig.tuned[TUNE_SWIM_REACH], pull = rig.tuned[TUNE_SWIM_PULL], sweep = rig.tuned[TUNE_SWIM_SWEEP];
  float straight = rig.tuned[TUNE_AIM_STRAIGHT], level = r.acts.media.level;
  float bears = rig.tuned[TUNE_SWIM_STRENGTH] * bearsAt(turn, power);
  for (int s = 0; s < 2; ++s) {
    if (!armFree(rig, s)) continue;
    const Arm &arm = r.arms[s];
    float side = signOf(s), clear = arm.handLength + rig.parts[endOf(arm)].radius;
    Vec3 shoulder = shoulderOf(rig, arm, Pose::Loose), forth = shoulder + along * reach, back = shoulder - along * pull, goal;
    if (float under = skill * std::max(0.0f, forth.Dot(up) + clear - level); under > 0) {
      forth = folded(arm, shoulder, forth - up * under, arm.lowerLength, up, across * side);
      back -= up * under;
    }
    if (turn < power) {
      float u = turn / power;
      goal = forth + (back - forth) * smooth(u) + across * (side * sweep * std::sin(JPH_PI * u));
    } else
      goal = back + (forth - back) * smooth((turn - power) / (1 - power));
    armTo(rig, arm, goal, across * side, Pose::Loose, straight);
    bearArm(rig, arm, bears, w);
  }
}

/// The angle `leg`'s hip folds its thigh by about the body's right — forward > 0, back < 0 — from
/// where the animation holds it on its parent as that parent stands now, to lay it along `way`; no
/// farther either way than `most`.
float hipTo(const Rig &rig, const Leg &leg, Vec3 way, float most) {
  const RagdollPartState &thigh = rig.parts[leg.thigh], &parent = rig.parts[thigh.parent];
  Vec3 right = rightNow(rig);
  Vec3 hang = (parent.nowTurn * parent.atTurn.Conjugated() * thigh.atTurn) * (thigh.tip - thigh.joint);
  hang -= right * hang.Dot(right);
  way -= right * way.Dot(right);
  return Clamp(std::atan2(hang.Cross(way).Dot(right), hang.Dot(way)), -most, most);
}

/// Its legs' kick `swim.lag` of a stroke after its arms, at `turn` of the stroke, `power` of it
/// kicking: drawn up — hips `swim.hips`, knees `swim.knees` — over the rest of it, slow, then kicked
/// straight back, fast; each joint bearing `swim.strength` of its weight, by `w`. As trained as
/// `skill`, drawn up and kicked from its legs laid along its stroke behind it (`hipTo`, `along`
/// back) as far as its hips swing them — no farther either way than they fold to draw up —: a
/// swimmer lies along its way by the weight it trails behind it, and its kick drives the water
/// back along it as far as its hips let its legs lie along it. A spared leg drags.
void kickLegs(Rig &rig, Vec3 along, float turn, float power, float skill, float w) {
  const Reflexes &r = rig.reflexes;
  float kick = std::fmod(turn + rig.tuned[TUNE_SWIM_LAG], 1.0f);
  float drawn = kick < power ? 1 - smooth(kick / power) : smooth((kick - power) / (1 - power)), spared = rig.tuned[TUNE_INJURED_SPARED];
  float hips = rig.tuned[TUNE_SWIM_HIPS];
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    if (leg.calf < 0 || r.acts.leg[s] <= spared) continue;
    float hip = hips * drawn;
    if (skill > 0) hip += skill * hipTo(rig, leg, -along, hips);
    foldLeg(rig, leg, hip, rig.tuned[TUNE_SWIM_KNEES] * drawn);
    bearOn(rig, leg, rig.tuned[TUNE_SWIM_STRENGTH], w);
  }
}

/// SWIM afloat in the world's water, by `w`: along its way rising `swim.climb` over level — with
/// none, straight up: it treads water —, its trunk held straight, its head up to breathe, its arms
/// pulling and its legs kicking; trained (`swim.skill`), each pulls and kicks in `swim.power` of a
/// stroke, its arms brought back relaxed, its stroke kept in the water and its legs laid along its
/// way behind it; untrained, in half: no faster one way than the other, its strokes push nothing on
/// and it struggles where the water leaves it.
void poseSwim(Rig &rig, const Act &act, float w) {
  const Reflexes &r = rig.reflexes;
  Vec3 up = upward();
  if (!inWater(rig)) return;
  Vec3 way = wayOf(rig, act, r.own, up), facing = flat(frontAs(rig, Pose::Loose), up).NormalizedOr(frontOf(rig, up));
  float climb = rig.tuned[TUNE_SWIM_CLIMB], skill = Clamp(rig.tuned[TUNE_SWIM_SKILL], 0.0f, 1.0f);
  Vec3 along = way.IsNearZero() ? up : way * std::cos(climb) + up * std::sin(climb);
  float power = EVEN + (rig.tuned[TUNE_SWIM_POWER] - EVEN) * skill, turn = act.kept.GetX();
  holdTrunk(rig, w);
  headUp(rig, way.IsNearZero() ? facing : way, up, w);
  strokeArms(rig, along, up, turn, power, skill, w);
  kickLegs(rig, along, turn, power, skill, w);
}

/// BOUNCE off its feet by `w`, as trained as its landing (`roll.skill`, `FallReflexes::trained`):
/// its trunk held upright on its pelvis (`bounce.tone`), its legs bearing `bounce.strength` of its
/// weight — straight in the air, its hips folded as far as its trunk leans forward, its feet so
/// under it —; on the bed, pumping it, its knees bending `bounce.pump` as it comes down to its
/// lowest and straightening as it rises, driving the bed down; giving to it, its knees straight as it
/// comes down and bending as it rises: as far as its drive (`Bounce::drive`), its hips `bounce.hips`
/// as far — a squat that keeps its trunk over its feet —; its arms spread `bounce.arms` from its
/// sides.
void poseBounce(Rig &rig, const Act &act, float w) {
  const Reflexes &r = rig.reflexes;
  float k = w * r.inFall.trained * Clamp(rig.tuned[TUNE_ROLL_SKILL], 0.0f, 1.0f);
  if (r.phase != Phase::Falling || !bouncing(r) || k <= 0) return;
  const Bounce &b = r.acts.media.bounce;
  Vec3 up = upward();
  holdTrunk(rig, rig.tuned[TUNE_BOUNCE_TONE] * k);
  float bend = 0;
  if (b.held && stageOf(act) == BED) {
    float rising = r.velocity.Dot(up), s = b.met > 0 ? Clamp(1 - std::abs(rising) / b.met, 0.0f, 1.0f) : 1.0f;
    float pump = rig.tuned[TUNE_BOUNCE_PUMP] * std::abs(b.drive);
    if (b.drive > 0) bend = pump * (rising < 0 ? smooth(s) : s * s);
    else bend = rising < 0 ? 0.0f : pump * (1 - s);
  }
  Vec3 trunk = trunkLine(rig, Pose::Loose), front = flat(frontAs(rig, Pose::Loose), up).NormalizedOr(frontOf(rig, up));
  float lean = std::atan2(trunk.Dot(front), trunk.Dot(up)), hips = rig.tuned[TUNE_BOUNCE_HIPS], spared = rig.tuned[TUNE_INJURED_SPARED];
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    if (leg.calf < 0 || r.acts.leg[s] <= spared) continue;
    foldLeg(rig, leg, hips * bend + lean, bend);
    bearOn(rig, leg, rig.tuned[TUNE_BOUNCE_STRENGTH], k);
  }
  spreadArms(rig, rig.tuned[TUNE_BOUNCE_ARMS], k, Pose::Loose, up);
}

/// The share of `rig`'s mass under the world's water at this step, as the water told its parts
/// (`noteRagdollWater`); none out of it.
float sunk(const Rig &rig) {
  if (!inWater(rig)) return 0;
  float mass = 0;
  for (const RagdollPartState &part : rig.parts) mass += part.mass * part.wet;
  return mass / rig.reflexes.mass;
}

}  // namespace

void askMedia(Rig &rig, uint32_t kind, Act &act, float w, float dt, Vec3 up) {
  Acts &a = rig.reflexes.acts;
  switch (kind) {
    case ACT_AFLOAT:
    case ACT_SWIM:
      // Enough of it under the world's water — `weightless.floats` of its mass —, the water bears it:
      // it floats as one nothing weighs on (law 8); on its feet in it, afloat, it may wade.
      a.floats = a.floats || sunk(rig) * w >= rig.tuned[TUNE_WEIGHTLESS_FLOATS];
      if (kind == ACT_AFLOAT) wade(rig, w, up);
      // Its stroke's cycle moved on, from 0 to 1: a stroke's time changed goes on from where it is.
      else act.kept.SetX(act.time > 0 ? std::fmod(act.kept.GetX() + stepShare(rig.tuned[TUNE_SWIM_STROKE], dt), 1.0f) : 0.0f);
      break;
    case ACT_BOUNCE: askBounce(rig, act, up); break;
    default: break;
  }
}

bool ragdollReadsWater(uint32_t index) {
  const Rig *rig = rigOfSlot(index);
  // A body asked no act is borne up by the water alone: nothing of it is read.
  return rig && rig->controller && rig->reflexes.acts.live.any();
}

void noteRagdollWater(uint32_t index, float share, float level, float yield, float suction) {
  Rig &rig = *rigOfSlot(index);
  Media &media = rig.reflexes.acts.media;
  // The first of its parts told at this step: the others the water does not reach are dry.
  if (media.wetAt != world().step) {
    for (RagdollPartState &part : rig.parts) part.wet = 0;
    media.wetAt = world().step;
    media.level = level;
  } else media.level = std::max(media.level, level);
  media.yield = yield;
  media.suction = suction;
  rig.parts[size_t(rankOfSlot(rig, index))].wet = share;
}

void poseMedia(Rig &rig, Pose pose, Vec3 up) {
  const Acts &a = rig.reflexes.acts;
  // Wading on its feet, its arms out as when wary of its footing (`slip.arms`), wholly as deep as it
  // lifts its feet over the surface.
  if (pose == Pose::Aimed) {
    float clear = rig.tuned[TUNE_WATER_WADE];
    if (a.media.waded > 0 && clear > 0)
      spreadArms(rig, rig.tuned[TUNE_SLIP_ARMS], shareOf(a, ACT_AFLOAT) * std::min(1.0f, a.media.waded / clear), Pose::Aimed, up);
    return;
  }
  if (float w = shareOf(a, ACT_SWIM); w > 0 && a.floats) poseSwim(rig, a.all[ACT_SWIM], w);
  if (float w = shareOf(a, ACT_BOUNCE); w > 0) poseBounce(rig, a.all[ACT_BOUNCE], w);
}

void endMedia(Rig &rig, uint32_t kind) {
  Media &media = rig.reflexes.acts.media;
  if (kind == ACT_AFLOAT) media.waded = 0;
  if (kind == ACT_BOUNCE) media.bounce = Bounce{};
}

bool ridesBed(const Rig &rig, Vec3 up) {
  const Acts &a = rig.reflexes.acts;
  const Act &act = a.all[ACT_BOUNCE];
  if (shareOf(a, ACT_BOUNCE) <= 0 || !(act.flags & ACT_FLAG_ON) || act.value <= 0) return false;
  return soleOnGround(rig, up, std::numeric_limits<float>::infinity(), true);
}

}  // namespace trillion
