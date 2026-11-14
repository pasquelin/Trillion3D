// The fall's reflexes (`ragdollReflexes.h`, control laws 2 and 3): the impact predicted along the
// chest's and the head's ballistic paths through the scene, the hands reaching for it, elbows soft,
// the head guarded by the arms and the chin dropped when it would strike first or was hit.
#include "ragdollArms.h"
#include "ragdollScene.h"
#include "ragdollStep.h"

using namespace JPH;

namespace trillion {

namespace {

/// How far ahead the impact is predicted, seconds, in how many chords of the path: the casts that
/// read the fall's path, not what the body does of it.
constexpr float PREDICT_TIME = 1.0f;
constexpr int PREDICT_CHORDS = 2;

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

}  // namespace

Vec3 guardOf(const Rig &rig, const RagdollPartState &head, Vec3 centre, Vec3 toward, Vec3 right, float side) {
  float ahead = rig.tuned[TUNE_FALL_GUARD_AHEAD], aside = ahead * rig.tuned[TUNE_FALL_GUARD_SIDE];
  return centre + toward * (head.radius + ahead) + right * (side * (head.radius + aside));
}

namespace {

/// Drops the chin by `weight` of `fall.chin`, the head's muscle at least `weight` of the page's.
void dropChin(Rig &rig, float weight) { bowHead(rig, rig.tuned[TUNE_FALL_CHIN] * weight, weight); }

/// How strongly a body guards its head: its reflex at `reflex` — standing, its own; falling, as
/// strongly as it reacts (`FallReflexes::guard`) —, or the guard an act raises.
float guardOn(const Reflexes &r, float reflex) { return std::max(reflex, r.acts.guard); }

/// The weight, N, each hand of `hands` (`handBit`s) down carries of `rig`: the body a plank between
/// those hands and its legs' ends on the ground — a sole, a knee, within `fall.touch` of it —, its
/// weight shared as its centre stands between them across up; all of it with no leg down.
float handLoad(const Rig &rig, uint32_t hands, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  Vec3 at = Vec3::sZero(), feet = Vec3::sZero();
  int down = 0, legs = 0;
  float touch = rig.tuned[TUNE_FALL_TOUCH];
  for (int s = 0; s < 2; ++s) {
    if (hands & handBit(s)) at += flat(handTip(rig, r.arms[s]), up), ++down;
    if (r.legs[s].calf < 0) continue;
    const RagdollPartState &calf = rig.parts[r.legs[s].calf];
    Vec3 a = nowAt(calf, calf.endA), b = nowAt(calf, calf.endB), end = a.Dot(up) < b.Dot(up) ? a : b;
    if ((end - r.impact).Dot(up) < calf.radius + touch) feet += flat(end, up), ++legs;
  }
  if (!down) return 0;
  float weight = weightOf(rig) / float(down);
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
  upper.driveMuscle = std::max(upper.driveMuscle, muscleFor(rig, upper, load * across));
  lower.driveMuscle = std::max(lower.driveMuscle, muscleFor(rig, lower, load * bent));
}

/// Each arm of the falling `rig` toward its brace goal — the chest's impact beside its shoulder,
/// led along the fall by the chest's height as a toppling body lands —, its guard's by `guard` of
/// the way, its muscles from the fall's `tone` toward the brace's by `weight`; a hand of `hands`
/// down on the ground carries its share of the body (`carryOn`).
void reachInFall(Rig &rig, float tone, float weight, float guard, Vec3 up, uint32_t hands) {
  Reflexes &r = rig.reflexes;
  if (weight <= 0) return;
  Vec3 right = rightNow(rig), front = frontAs(rig, Pose::Loose);
  const RagdollPartState &chest = rig.parts[r.chest];
  float height = std::max(0.0f, (chest.nowCentre - r.impact).Dot(up));
  Vec3 lead = flat(chest.speed, up) / std::max(chest.speed.Length(), 0.1f) * height;
  Vec3 fallWay = (flat(r.velocity, up).NormalizedOr(flat(front, up)) - up).NormalizedOr(-up);
  Vec3 toward = r.headTime >= 0 && r.head >= 0 ? (r.headImpact - rig.parts[r.head].nowCentre).NormalizedOr(-up) : r.hitFrom;
  bool soon = r.impactTime >= 0 && r.impactTime < rig.tuned[TUNE_FALL_BRACE_SOON], braced = (r.bits & RAGDOLL_STATUS_BRACED) != 0;
  // At brace 1 its shoulders at `fall.braceArm` of the page's muscle and its elbows at
  // `fall.braceElbow`, softened to `fall.elbowSoft` as the impact comes. Braced and kept to the
  // ground, the shoulders give with the elbows: the trunk comes down onto its arms rather than
  // being thrown back up off them.
  float soft = rig.tuned[TUNE_FALL_ELBOW_SOFT], shoulderTone = braced && guard <= 0 ? soft : rig.tuned[TUNE_FALL_BRACE_ARM];
  float elbow = braced || soon ? soft : rig.tuned[TUNE_FALL_BRACE_ELBOW];
  float load = braced && guard <= 0 ? handLoad(rig, hands, up) * weight : 0.0f, farthest = rig.tuned[TUNE_AIM_FARTHEST];
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    // A hand that aims, or is not free (`handFree`), keeps to it.
    if ((r.targets.aims & handBit(s)) || !handFree(rig, s)) continue;
    RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
    Vec3 shoulder = nowAt(upper, upper.joint);
    Vec3 brace = r.impactTime >= 0 ? r.impact + lead + flat(shoulder - chest.nowCentre, up)
                                   : shoulder + fallWay * armOf(arm);
    // Braced, a hand reaches no more for an impact re-predicted ahead of the moving chest, out of
    // the arm's reach, which swung it up: it is pressed onto the ground where it stands, there when
    // the chest lands.
    if (braced) {
      Vec3 tip = handTip(rig, arm);
      brace = tip - up * (tip - r.impact).Dot(up);
    }
    float side = signOf(s);
    // Its hand down and carrying, the arm reaches on through it to its length: its elbow pushes.
    bool carries = load > 0 && (hands & handBit(s));
    Vec3 goal = carries ? shoulder + (brace - shoulder).NormalizedOr(-up) * armOf(arm) : brace;
    Vec3 pole = right * side - front;
    if (guard > 0 && r.head >= 0) {
      goal = brace + (guardOf(rig, rig.parts[r.head], rig.parts[r.head].nowCentre, toward, right, side) - brace) * guard;
      pole = right * side - toward * guard;
    }
    armTo(rig, arm, goal, pole, Pose::Loose, farthest);
    upper.driveMuscle = upper.muscle * (tone + (shoulderTone - tone) * weight);
    lower.driveMuscle = lower.muscle * (tone + (elbow - tone) * weight);
    if (carries) carryOn(rig, arm, load, up);
  }
}

/// The hands of `rig` down on what its fall strikes (`handBit`s): an end's lowest point within
/// `fall.touch` of the impact predicted — lying flat as well as pointing down —, and a surface
/// under it — a hand hanging lower than a table its chest will strike is not on it.
uint32_t handsDown(const Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  uint32_t down = 0;
  float touch = rig.tuned[TUNE_FALL_TOUCH];
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    if (arm.lower < 0) continue;
    const RagdollPartState &hand = rig.parts[endOf(arm)];
    // Its end's centre: a radius back from its tip, toward its joint.
    Vec3 tip = handTip(rig, arm), end = tip - (tip - nowAt(hand, hand.joint)).NormalizedOr(up) * hand.radius;
    if ((end - r.impact).Dot(up) - hand.radius < touch && castScene(rig, end, up * -(hand.radius + 2 * touch)) >= 0)
      down |= handBit(s);
  }
  return down;
}

/// The legs of `rig` that bear it, a bit a leg: those whose sole stands on the ground (`standsOn`),
/// none when across up its centre of mass lies past the hull of their ends by more than they are
/// thick — still there, what bears it is not its feet. Past the hull of every sole's ends, it is
/// past that of those standing: toppled or lying, no cast asks which stand.
uint32_t feetBearing(const Rig &rig, Vec3 up) {
  auto past = [&](uint32_t legs) {
    Polygon soles;
    for (int s = 0; s < 2; ++s) {
      const Leg &leg = rig.reflexes.legs[s];
      if (leg.calf < 0 || !(legs & (1u << s))) continue;
      const RagdollPartState &sole = rig.parts[soleOf(leg)];
      for (Vec3 end : {sole.endA, sole.endB}) soles.at[soles.n++] = flat(nowAt(sole, end), up);
      soles.pad = std::max(soles.pad, sole.radius);
    }
    hullOf(soles, up);
    Vec3 nearest;
    return outside(soles, flat(rig.reflexes.own, up), up, nearest) > soles.pad;
  };
  if (past(3u)) return 0;
  uint32_t standing = 0;
  for (int s = 0; s < 2; ++s)
    if (rig.reflexes.legs[s].calf >= 0 && standsOn(rig, rig.reflexes.legs[s], up)) standing |= 1u << s;
  return past(standing) ? 0 : standing;
}

/// The falling arms, the chest's impact predicted at this step: out for it, about the head when it
/// would strike first or was hit, or circling while the ground is still far
/// (`ragdollWindmill.cpp`) — feet first, a trained body's on through its impact
/// (`ragdollRoll.cpp`) —; each as strongly as it reacts (`FallReflexes`).
void armsInFall(Rig &rig, float tone, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  float brace = r.inFall.brace;
  // Its head's path is cast for its guard alone.
  r.headTime = r.head >= 0 && r.inFall.guard > 0 ? impactOf(rig, rig.parts[r.head].nowCentre, rig.parts[r.head].speed, r.headImpact) : -1;
  // Its head guarded when its impact comes within `fall.protectTime` and no later than the chest's
  // by `fall.headFirst`.
  bool soon = r.headTime >= 0 && r.headTime < rig.tuned[TUNE_FALL_PROTECT_TIME];
  bool headFirst = soon && (r.impactTime < 0 || r.headTime <= r.impactTime + rig.tuned[TUNE_FALL_HEAD_FIRST]);
  bool hit = r.headHit > 0 && r.headHit <= rig.tuned[TUNE_FALL_HEAD_GUARD];
  float guard = headFirst || hit ? guardOn(r, r.inFall.guard) : 0.0f;
  // Braced while a hand is down — from the step it touches: no reach drives it on into the ground —;
  // none down for `fall.braceLost`, it reaches for its next impact.
  uint32_t hands = brace > 0 && r.impactTime >= 0 ? handsDown(rig, up) : 0;
  bool down = hands != 0;
  r.unbraced = down ? 0 : r.unbraced + dt;
  if (down) r.bits |= RAGDOLL_STATUS_BRACED;
  else if (r.unbraced > rig.tuned[TUNE_FALL_BRACE_LOST]) r.bits &= ~uint32_t(RAGDOLL_STATUS_BRACED);
  // Braced, its hands on the ground are its head's guard: a hit on the head alone lifts them to it.
  float lift = (r.bits & RAGDOLL_STATUS_BRACED) && !hit ? 0.0f : guard;
  // Feet first, a trained body's arms circling go on circling through its impact: none begins then.
  bool circles = guard <= 0 && (windmillTime(rig) || (r.circled && feetFirst(r)));
  if (circles) windmillArms(rig, r.inFall.windmill, dt, Pose::Loose, up, true);
  else reachInFall(rig, tone, std::max(brace, guard), lift, up, hands);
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
  aimHead(rig, head.aimTurn * chin, muscle);
}

void aimHead(Rig &rig, Quat turn, float muscle) {
  RagdollPartState &head = rig.parts[rig.reflexes.head];
  // Its aim turns about its joint, as its motor's target does: turned about its own frame's
  // origin, the aim leaves its neck and a standing body's hold pulls the head — and the body
  // after it — off it.
  aimAt(head, aimedAt(head, head.joint), turn.Normalized());
  rig.reflexes.reposed = true;
  tone(head, muscle);
}

void fall(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  // Gone limp on its knees after a shot (`ragdollShot.cpp`), or its muscles gone (`Acts::out`),
  // nothing holds nor poses it as it falls on, what the page asks of its head and hands included.
  bool limp = r.shot.limp || r.acts.out;
  // Its muscle as strongly as it reacts (`FallReflexes::tone`): slack in a dead fall.
  float tone = rig.mode == RAGDOLL_ACTIVE && !limp ? r.inFall.tone : 0.0f;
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
  // Its legs still bearing it — their soles on the ground, its centre over them (`feetBearing`) —
  // keep the stance's muscle until it is off its feet: a shoved body topples over them or steps,
  // its knees never giving under its weight to set it on them.
  // Read once a step, and only where its muscle or its landing asks (-1: unread).
  int64_t bearing = tone > 0 ? int64_t(feetBearing(rig, up)) : -1;
  for (int s = 0; bearing > 0 && s < 2; ++s)
    if (bearing & (int64_t(1) << s))
      for (int i : {r.legs[s].thigh, r.legs[s].calf, r.legs[s].foot})
        if (i >= 0) rig.parts[size_t(i)].driveMuscle = rig.parts[size_t(i)].muscle;
  // Limp, nothing poses its arms, but a hand that feels its load (`grip.load`) feels its grip all
  // the same (`gripGives`): it gives as its strength goes — a body knocked out lets go of what it
  // held —; as made, one feels none, nor the page's strength, and holds on.
  for (int s = 0; limp && rig.tuned[TUNE_GRIP_LOAD] > 0 && s < 2; ++s)
    if (r.targets.grip[s]) gripGives(rig, s, dt);
  // What hangs by its hands (`hangs`) — not what it carries in them, which falls with it —, or is
  // borne off its feet by a pull (`Acts::borne`), has not landed, and neither braces nor circles its
  // free arm. Landed, `fall.landTime` that slow:
  // slower than `fall.landSpeed` once fallen or `fall.longest` into the fall; still off its feet
  // (`fall.landStill`), on whatever bears it — across a wall, a rail, a car's bonnet —, its clock
  // held while its speed rises: a topple begun next to its pivot gathers speed from none, however
  // slow it still is.
  bool gripping = ((r.targets.grip[0] || r.targets.grip[1]) && hangs(rig)) || r.acts.borne;
  bool fallen = (rig.status & RAGDOLL_STATUS_FALLEN) != 0;
  bool down = fallen || r.time > rig.tuned[TUNE_FALL_LONGEST];
  float speed = r.velocity.Length(), was = r.lastSpeed;
  r.lastSpeed = speed;
  bool landing = !gripping && (down ? speed < rig.tuned[TUNE_FALL_LAND_SPEED] : speed < rig.tuned[TUNE_FALL_LAND_STILL] &&
                                     (bearing < 0 ? feetBearing(rig, up) == 0 : bearing == 0));
  r.slow = !landing ? 0 : !down && speed > was ? r.slow : r.slow + dt;
  if (r.slow > rig.tuned[TUNE_FALL_LAND_TIME]) return beginLying(rig);
  overWall(rig, dt);
  const FallReflexes &in = r.inFall;
  bool reacts = !gripping && !limp && (in.brace > 0 || guardOn(r, in.guard) > 0 || in.windmill > 0);
  // A trained landing reads its ground from the same impact (law 16, `ragdollRoll.cpp`): stood
  // again, its fall is over.
  bool trained = !gripping && !limp && in.trained > 0;
  if (reacts || trained) {
    const RagdollPartState &chest = rig.parts[r.chest];
    r.impactTime = impactOf(rig, chest.nowCentre, chest.speed, r.impact);
  }
  if (trained && landTrained(rig, dt, up)) return;
  if (reacts) armsInFall(rig, tone, dt, up);
  if (!limp) poseFalling(rig, dt);
}

void readFall(Rig &rig) {
  Reflexes &r = rig.reflexes;
  FallReflexes &in = r.inFall;
  float reactions = rig.tuned[TUNE_FALL_REACTIONS];
  in.brace = r.brace * reactions;
  in.guard = r.protectHead * reactions;
  in.windmill = r.windmill * reactions;
  in.writhe = r.writhe * reactions;
  in.tone = rig.tuned[TUNE_FALL_TONE] * reactions;
  // A trained landing stands it again: active, on its balance and two legs.
  bool stands = rig.mode == RAGDOLL_ACTIVE && r.balance > 0 && twoLegs(rig);
  in.trained = stands && rig.tuned[TUNE_ROLL_SKILL] > 0 ? reactions : 0.0f;
}

void guardStanding(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  float strength = guardOn(r, r.protectHead);
  // Its guard comes up over `fall.guardRise`, and goes down as fast.
  bool wanted = r.head >= 0 && strength > 0 && r.headHit > 0 && r.headHit <= rig.tuned[TUNE_FALL_HEAD_GUARD];
  float rise = rig.tuned[TUNE_FALL_GUARD_RISE];
  r.guard = wanted ? std::min(1.0f, r.guard + dt / rise) : std::max(0.0f, r.guard - dt / rise);
  if (r.guard <= 0 || r.head < 0) return;
  // Each hand goes from where the stance holds it to beside the head, its elbow out and away from
  // the hit, by the guard's weight: a hand's own speed, no jump of its aim; its shoulder toward a
  // brace's muscle (`fall.braceArm`).
  float weight = smooth(r.guard) * strength, shoulder = 1 + (rig.tuned[TUNE_FALL_BRACE_ARM] - 1) * weight;
  Vec3 right = rightAs(rig, Pose::Aimed);
  const RagdollPartState &head = rig.parts[r.head];
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    // A hand that aims, or is not free (`handFree`) — cuffed, welded to what it carries —, keeps to it.
    if ((r.targets.aims & handBit(s)) || !handFree(rig, s)) continue;
    RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
    float side = signOf(s);
    Vec3 wrist = aimedAt(lower, lower.tip), bent = (aimedAt(upper, upper.tip) - shoulderOf(rig, arm, Pose::Aimed)).NormalizedOr(right * side);
    Vec3 goal = wrist + (guardOf(rig, head, aimedAt(head, head.centre), r.hitFrom, right, side) - wrist) * weight;
    armTo(rig, arm, goal, bent + (right * side - r.hitFrom - bent) * weight, Pose::Aimed, 1.0f);
    tone(upper, shoulder);
  }
  dropChin(rig, weight);
}

}  // namespace trillion

/// Casts through the scene since the module started: a diagnostic count.
extern "C" uint32_t jolt_scene_cast_visits() { return trillion::sceneCasts; }
