// The fall's reflexes (`ragdollReflexes.h`, control laws 2 and 3): the impact predicted along the
// chest's and the head's ballistic paths through the scene, the hands reaching for it, elbows soft,
// the head guarded by the arms and the chin dropped when it would strike first or was hit.
#include "ragdollArms.h"
#include "ragdollScene.h"
#include "ragdollStep.h"

using namespace JPH;

namespace trillion {

namespace {

/// A falling body's muscle, a share of the page's: its shape kept loosely, its knees giving.
constexpr float FALL_TONE = 0.35f;
/// How far ahead the impact is predicted, seconds, in how many chords of the path.
constexpr float PREDICT_TIME = 1.0f;
constexpr int PREDICT_CHORDS = 2;
/// The bracing shoulders' and elbows' muscle at brace 1, the elbows' once the impact comes — the
/// shoulders' too once a hand is down —; seconds before the impact the elbows give.
constexpr float BRACE_ARM = 2.5f, BRACE_ELBOW = 1.0f, ELBOW_SOFT = 0.3f;
constexpr float BRACE_SOON = 0.1f;
/// The head is guarded when its impact comes within these seconds and no later than the chest's
/// by the slack; the chin drops this far, radians; the hands stand this far past the head, metres.
constexpr float PROTECT_TIME = 0.8f, HEAD_FIRST_SLACK = 0.03f, CHIN = 0.6f, GUARD_AHEAD = 0.12f;
/// A hand this close to the ground's height, metres, with ground under it, has braced; none down
/// for this long, s, the body tumbles on and braces anew.
constexpr float TOUCH = 0.03f, BRACE_LOST = 0.3f;
/// Seconds a standing body's guard takes to come up, and to go down.
constexpr float GUARD_RISE = 0.15f;
/// Landed: slower than this, m/s, for this long, s, once fallen or this long into the fall.
constexpr float LAND_SPEED = 0.5f, LAND_TIME = 0.25f, FALL_LONGEST = 3.0f;

/// When the ballistic path from `from` at `speed` meets what the ragdoll collides with, seconds
/// (-1: not within `PREDICT_TIME`), and where (`point`).
float impactOf(const Rig &rig, Vec3 from, Vec3 speed, Vec3 &point) {
  Vec3 gravity = world().system->GetGravity(), start = from;
  float t0 = 0;
  for (int k = 1; k <= PREDICT_CHORDS; ++k) {
    float t1 = PREDICT_TIME * float(k) / PREDICT_CHORDS;
    Vec3 end = from + speed * t1 + gravity * (0.5f * t1 * t1);
    // A terrain's hole is no impact: the body falls through it (`terrain.cpp`).
    if (float share = castScene(rig, start, end - start); share >= 0) {
      point = start + (end - start) * share;
      return t0 + (t1 - t0) * share;
    }
    start = end;
    t0 = t1;
  }
  return -1;
}

/// Where arm `s`'s hand guards the head, centred `head`, on the side `toward`, the body's right
/// `right`: beside it, `GUARD_AHEAD` past it.
Vec3 guardOf(const RagdollPartState &head, Vec3 centre, Vec3 toward, Vec3 right, float side) {
  return centre + toward * (head.radius + GUARD_AHEAD) + right * (side * (head.radius + GUARD_AHEAD * 0.5f));
}

/// Drops the chin by `weight` of `CHIN`, the head's muscle at least `weight` of the page's.
void dropChin(Rig &rig, float weight) { bowHead(rig, CHIN * weight, weight); }

/// How strongly `rig` guards its head: its reflex, or the guard an act raises.
float guardOn(const Reflexes &r) { return std::max(r.protectHead, r.acts.guard); }

/// The weight, N, each hand of `hands` (`handBit`s) down carries of `rig`: the body a plank between
/// those hands and its legs' ends on the ground — a sole, a knee —, its weight shared as its centre
/// stands between them across up; all of it with no leg down.
float handLoad(const Rig &rig, uint32_t hands, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  Vec3 at = Vec3::sZero(), feet = Vec3::sZero();
  int down = 0, legs = 0;
  for (int s = 0; s < 2; ++s) {
    if (hands & handBit(s)) at += flat(handTip(rig, r.arms[s]), up), ++down;
    if (r.legs[s].calf < 0) continue;
    const RagdollPartState &calf = rig.parts[r.legs[s].calf];
    Vec3 a = nowAt(calf, calf.endA), b = nowAt(calf, calf.endB), end = a.Dot(up) < b.Dot(up) ? a : b;
    if ((end - r.impact).Dot(up) < calf.radius + TOUCH) feet += flat(end, up), ++legs;
  }
  if (!down) return 0;
  float weight = r.mass * world().system->GetGravity().Length() / float(down);
  if (!legs) return weight;
  feet /= float(legs);
  Vec3 span = at / float(down) - feet;
  if (span.LengthSq() < 1e-6f) return weight;
  return weight * Clamp((flat(r.own, up) - feet).Dot(span) / span.LengthSq(), 0.0f, 1.0f);
}

/// Arm `arm`, its hand down carrying `load` N of the body, a strut that gives: its shoulder and its
/// elbow at most the torque that load makes about them — the elbow's off the shoulder–hand line, the
/// shoulder's across up —: it holds that weight still and gives under a harder blow, never throwing
/// the body back up.
void carryOn(Rig &rig, const Arm &arm, float load, Vec3 up) {
  RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
  Vec3 shoulder = nowAt(upper, upper.joint), elbow = nowAt(lower, lower.joint), hand = handTip(rig, arm);
  Vec3 line = (hand - shoulder).NormalizedOr(-up), off = elbow - shoulder;
  float bent = (off - line * off.Dot(line)).Length(), across = flat(hand - shoulder, up).Length();
  upper.driveMuscle = std::max(upper.driveMuscle, upper.muscle * load * across / (MUSCLE_LOADS * std::max(upper.load, 1e-3f)));
  lower.driveMuscle = std::max(lower.driveMuscle, lower.muscle * load * bent / (MUSCLE_LOADS * std::max(lower.load, 1e-3f)));
}

/// Each arm of the falling `rig` toward its brace goal — the chest's impact beside its shoulder,
/// led along the fall by the chest's height as a toppling body lands —, its guard's by `guard` of
/// the way, its muscles from the fall's `tone` toward the brace's by `weight`; a hand of `hands`
/// down on the ground carries its share of the body (`carryOn`).
void reachInFall(Rig &rig, float tone, float weight, float guard, Vec3 up, uint32_t hands) {
  Reflexes &r = rig.reflexes;
  if (weight <= 0) return;
  Vec3 right = rightNow(rig), front = rig.parts[r.pelvis].nowTurn * r.front;
  const RagdollPartState &chest = rig.parts[r.chest];
  float height = std::max(0.0f, (chest.nowCentre - r.impact).Dot(up));
  Vec3 lead = flat(chest.speed, up) / std::max(chest.speed.Length(), 0.1f) * height;
  Vec3 fallWay = (flat(r.velocity, up).NormalizedOr(flat(front, up)) - up).NormalizedOr(-up);
  Vec3 toward = r.headTime >= 0 && r.head >= 0 ? (r.headImpact - rig.parts[r.head].nowCentre).NormalizedOr(-up) : r.hitFrom;
  bool soon = r.impactTime >= 0 && r.impactTime < BRACE_SOON, braced = (r.bits & RAGDOLL_STATUS_BRACED) != 0;
  // Braced and kept to the ground, the shoulders give with the elbows: the trunk comes down onto
  // its arms rather than being thrown back up off them.
  float shoulderTone = braced && guard <= 0 ? ELBOW_SOFT : BRACE_ARM;
  float load = braced && guard <= 0 ? handLoad(rig, hands, up) * weight : 0.0f;
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    // A hand that aims, or is not free (`handFree`), keeps to it.
    if ((r.targets.aims & handBit(s)) || !handFree(rig, s)) continue;
    RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
    Vec3 shoulder = nowAt(upper, upper.joint);
    Vec3 brace = r.impactTime >= 0 ? r.impact + lead + flat(shoulder - chest.nowCentre, up)
                                   : shoulder + fallWay * (arm.upperLength + arm.lowerLength);
    // Braced, a hand reaches no more for an impact re-predicted ahead of the moving chest, out of
    // the arm's reach, which swung it up: it is pressed onto the ground where it stands, there when
    // the chest lands.
    if (braced) {
      Vec3 tip = handTip(rig, arm);
      brace = tip - up * (tip - r.impact).Dot(up);
    }
    float side = s ? 1.0f : -1.0f;
    // Its hand down and carrying, the arm reaches on through it to its length: its elbow pushes.
    bool carries = load > 0 && (hands & handBit(s));
    Vec3 goal = carries ? shoulder + (brace - shoulder).NormalizedOr(-up) * (arm.upperLength + arm.lowerLength) : brace;
    Vec3 pole = right * side - front;
    if (guard > 0 && r.head >= 0) {
      goal = brace + (guardOf(rig.parts[r.head], rig.parts[r.head].nowCentre, toward, right, side) - brace) * guard;
      pole = right * side - toward * guard;
    }
    armTo(rig, arm, goal, pole, Pose::Loose);
    upper.driveMuscle = upper.muscle * (tone + (shoulderTone - tone) * weight);
    float elbow = braced || soon ? ELBOW_SOFT : BRACE_ELBOW;
    lower.driveMuscle = lower.muscle * (tone + (elbow - tone) * weight);
    if (carries) carryOn(rig, arm, load, up);
  }
}

/// The hands of `rig` down on what its fall strikes (`handBit`s): an end's lowest point no higher
/// than the impact predicted — lying flat as well as pointing down —, and a surface under it — a
/// hand hanging lower than a table its chest will strike is not on it.
uint32_t handsDown(const Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  uint32_t down = 0;
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    if (arm.lower < 0) continue;
    const RagdollPartState &hand = rig.parts[arm.hand >= 0 ? arm.hand : arm.lower];
    // Its end's centre: a radius back from its tip, toward its joint.
    Vec3 tip = handTip(rig, arm), end = tip - (tip - nowAt(hand, hand.joint)).NormalizedOr(up) * hand.radius;
    if ((end - r.impact).Dot(up) - hand.radius < TOUCH && castScene(rig, end, up * -(hand.radius + 2 * TOUCH)) >= 0)
      down |= handBit(s);
  }
  return down;
  return false;
}

/// Whether `rig`'s centre of mass stands off its feet: no sole stands on the ground (`standsOn`), or
/// across up it lies past the hull of their ends by more than they are thick — still there, what
/// bears it is not its feet.
bool offFeet(const Rig &rig, Vec3 up) {
  Polygon soles;
  for (const Leg &leg : rig.reflexes.legs) {
    if (leg.calf < 0 || !standsOn(rig, leg, up)) continue;
    const RagdollPartState &sole = rig.parts[soleOf(leg)];
    for (Vec3 end : {sole.endA, sole.endB}) soles.at[soles.n++] = flat(nowAt(sole, end), up);
    soles.pad = std::max(soles.pad, sole.radius);
  }
  hullOf(soles, up);
  Vec3 nearest;
  return outside(soles, flat(rig.reflexes.own, up), up, nearest) > soles.pad;
}

/// The falling arms: out for the impact predicted, about the head when it would strike first or
/// was hit, or circling while the ground is still far (`ragdollWindmill.cpp`).
void armsInFall(Rig &rig, float tone, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  const RagdollPartState &chest = rig.parts[r.chest];
  r.impactTime = impactOf(rig, chest.nowCentre, chest.speed, r.impact);
  // Its head's path is cast for its guard alone.
  r.headTime = r.head >= 0 && r.protectHead > 0 ? impactOf(rig, rig.parts[r.head].nowCentre, rig.parts[r.head].speed, r.headImpact) : -1;
  bool headFirst = r.headTime >= 0 && r.headTime < PROTECT_TIME && (r.impactTime < 0 || r.headTime <= r.impactTime + HEAD_FIRST_SLACK);
  bool hit = r.headHit > 0 && r.headHit <= HEAD_HIT_TIME;
  float guard = headFirst || hit ? guardOn(r) : 0.0f;
  // Braced while a hand is down — from the step it touches: no reach drives it on into the ground —;
  // none down for `BRACE_LOST`, it reaches for its next impact.
  uint32_t hands = r.brace > 0 && r.impactTime >= 0 ? handsDown(rig, up) : 0;
  bool down = hands != 0;
  r.unbraced = down ? 0 : r.unbraced + dt;
  if (down) r.bits |= RAGDOLL_STATUS_BRACED;
  else if (r.unbraced > BRACE_LOST) r.bits &= ~uint32_t(RAGDOLL_STATUS_BRACED);
  // Braced, its hands on the ground are its head's guard: a hit on the head alone lifts them to it.
  float lift = (r.bits & RAGDOLL_STATUS_BRACED) && !hit ? 0.0f : guard;
  if (guard <= 0 && windmillTime(rig)) windmillArms(rig, r.windmill, dt, Pose::Loose);
  else reachInFall(rig, tone, std::max(r.brace, guard), lift, up, hands);
  dropChin(rig, guard);
}

/// What the page and a shot ask of a falling body's head and arms, over the fall's own.
void poseFalling(Rig &rig, float dt) {
  if (rig.reflexes.shot.time < 0 && !targetsRun(rig)) return;
  poseTargets(rig, dt, Pose::Loose);
  poseShot(rig, dt, Pose::Loose);
  grabStep(rig, dt, Pose::Loose);
}

}  // namespace

void bowHead(Rig &rig, float angle, float muscle) {
  if (rig.reflexes.head < 0 || angle <= 0) return;
  RagdollPartState &head = rig.parts[rig.reflexes.head];
  Quat chin = Quat::sRotation((head.nowTurn.Conjugated() * rightNow(rig)).NormalizedOr(Vec3::sAxisX()), -angle);
  head.local = (head.local * chin).Normalized();
  // Its aim turns about its joint, as its motor's target does: turned about its own frame's
  // origin, the aim leaves its neck and a standing body's hold pulls the head — and the body
  // after it — off it.
  aimAt(head, aimedAt(head, head.joint), (head.aimTurn * chin).Normalized());
  rig.reflexes.reposed = true;
  head.driveMuscle = std::max(head.driveMuscle, head.muscle * muscle);
}

void fall(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  // Gone limp on its knees after a shot (`ragdollShot.cpp`), or its muscles gone (`Acts::out`),
  // nothing holds nor poses it as it falls on, what the page asks of its head and hands included.
  bool limp = r.shot.limp || r.acts.out;
  float tone = rig.mode == RAGDOLL_ACTIVE && !limp ? FALL_TONE : 0.0f;
  // Falling, no part is the animation's: each is simulated, held by its muscle alone.
  for (RagdollPartState &part : rig.parts) {
    part.driveMuscle = part.muscle * tone;
    part.driveHold = 0;
    part.driveKinematic = false;
  }
  Vec3 up = upward();
  // On its knees it neither lands nor braces: it holds there, then falls on (`ragdollShot.cpp`);
  // gone limp there, nothing poses it.
  if (kneel(rig, dt)) {
    if (!limp) poseFalling(rig, dt);
    return;
  }
  // What hangs by its hands, or is borne off its feet by a pull (`Acts::borne`), has not landed, and
  // neither braces nor circles its free arm. Landed:
  // slow once fallen or long into the fall; still off its feet (`fall.landStill`), on whatever bears
  // it — across a wall, a rail, a car's bonnet —, its clock held while its speed rises: a topple
  // begun next to its pivot gathers speed from none, however slow it still is.
  bool gripping = r.targets.grip[0] || r.targets.grip[1] || r.acts.borne, fallen = (rig.status & RAGDOLL_STATUS_FALLEN) != 0;
  bool down = fallen || r.time > FALL_LONGEST;
  float speed = r.velocity.Length(), was = r.lastSpeed;
  r.lastSpeed = speed;
  bool landing = !gripping && (down ? speed < LAND_SPEED : speed < rig.tuned[TUNE_FALL_LAND_STILL] && offFeet(rig, up));
  r.slow = !landing ? 0 : !down && speed > was ? r.slow : r.slow + dt;
  if (r.slow > LAND_TIME) return beginLying(rig);
  overWall(rig, dt);
  if (!gripping && !limp && (r.brace > 0 || guardOn(r) > 0 || r.windmill > 0)) armsInFall(rig, tone, dt, up);
  if (!limp) poseFalling(rig, dt);
}

void guardStanding(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  float strength = guardOn(r);
  bool wanted = r.head >= 0 && strength > 0 && r.headHit > 0 && r.headHit <= HEAD_HIT_TIME;
  r.guard = wanted ? std::min(1.0f, r.guard + dt / GUARD_RISE) : std::max(0.0f, r.guard - dt / GUARD_RISE);
  if (r.guard <= 0 || r.head < 0) return;
  // Each hand goes from where the stance holds it to beside the head, its elbow out and away from
  // the hit, by the guard's weight: a hand's own speed, no jump of its aim.
  float weight = smooth(r.guard) * strength;
  Vec3 right = rig.parts[r.pelvis].aimTurn * r.right;
  const RagdollPartState &head = rig.parts[r.head];
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    // A hand that aims, or is not free (`handFree`) — cuffed, welded to what it carries —, keeps to it.
    if ((r.targets.aims & handBit(s)) || !handFree(rig, s)) continue;
    RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
    float side = s ? 1.0f : -1.0f;
    Vec3 wrist = aimedAt(lower, lower.tip), bent = (aimedAt(upper, upper.tip) - shoulderOf(rig, arm, Pose::Aimed)).NormalizedOr(right * side);
    Vec3 goal = wrist + (guardOf(head, aimedAt(head, head.centre), r.hitFrom, right, side) - wrist) * weight;
    armTo(rig, arm, goal, bent + (right * side - r.hitFrom - bent) * weight, Pose::Aimed, 1.0f);
    upper.driveMuscle = std::max(upper.driveMuscle, upper.muscle * (1 + (BRACE_ARM - 1) * weight));
  }
  dropChin(rig, weight);
}

}  // namespace trillion

/// Casts through the scene since the module started: a diagnostic count.
extern "C" uint32_t jolt_scene_cast_visits() { return trillion::sceneCasts; }
