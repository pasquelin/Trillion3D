// The fall's reflexes (`ragdollReflexes.h`, control laws 2 and 3): the impact predicted along the
// chest's and the head's ballistic paths through the scene, the hands reaching for where the chest
// comes down about what bears it, elbows soft, the head guarded by the arms and the chin dropped
// when it would strike first or was hit; its legs and its hands giving under it as it comes down
// onto them, its hips turning its trunk the way it leans about its soles or its knees; off its feet
// — nothing bearing it — its legs kept toward the pose it stood in, its hips holding its trunk on
// them; laid out as it stood once it is down, no knee holding a shin up off the ground.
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

/// Whether `part` of `rig` is down on what its fall strikes: its lowest point within `fall.touch`
/// of the height its chest's impact is cast to (`Reflexes::impact`), over it or under it — a part
/// hanging past the edge of a table its chest will strike is not on it.
bool onImpact(const Rig &rig, const RagdollPartState &part, Vec3 up) {
  return std::abs(lowestNow(part, up) - rig.reflexes.impact.Dot(up)) < rig.tuned[TUNE_FALL_TOUCH];
}

/// The lower end of `part`'s capsule along `up` where it stands now: a sole's, a shin's.
Vec3 lowerEnd(const RagdollPartState &part, Vec3 up) {
  Vec3 a = nowAt(part, part.endA), b = nowAt(part, part.endB);
  return a.Dot(up) < b.Dot(up) ? a : b;
}

/// Whether a part of `rig`'s trunk is down on what its fall strikes (`onImpact`) — its seat, its
/// back, its belly —, read only with an impact within the time it is cast for; `at`, where asked,
/// the first down from its pelvis up: what it pivots on.
bool trunkDown(const Rig &rig, Vec3 up, Vec3 *at = nullptr) {
  if (rig.reflexes.impactTime < 0) return false;
  for (const RagdollPartState &part : rig.parts) {
    if (!ofTrunk(part) || part.torn || !onImpact(rig, part, up)) continue;
    if (at) *at = part.nowCentre;
    return true;
  }
  return false;
}

/// Whether the knee of `rig`'s leg `s` — its shin's upper end — is down: within `fall.touch` of the
/// ground its sole was last found on in this fall (`Reflexes::footing`), else of the height its
/// chest's impact is cast to, read only with one within the time it is cast for.
bool kneeDown(const Rig &rig, int s, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  const Leg &leg = r.legs[s];
  if (leg.calf < 0 || rig.parts[leg.calf].torn) return false;
  bool footed = (r.footed & (1u << s)) != 0;
  if (!footed && r.impactTime < 0) return false;
  const RagdollPartState &calf = rig.parts[leg.calf];
  float knee = nowAt(calf, calf.joint).Dot(up) - calf.radius, ground = footed ? r.footing[s] : r.impact.Dot(up);
  return std::abs(knee - ground) < rig.tuned[TUNE_FALL_TOUCH];
}

/// How fast `rig`'s own centre (`Reflexes::own`) comes onto `point`, where a limb bears it on what
/// it stands, kneels or leans on, m/s along the way between them; drawing away, less than none.
float onto(const Rig &rig, Vec3 point) {
  const Reflexes &r = rig.reflexes;
  return -r.ownVelocity.Dot((r.own - point).NormalizedOr(Vec3::sZero()));
}

/// How fast the shoulder of `rig`'s arm `arm` comes onto its hand, m/s along the arm — the rate the
/// arm is pressed shorter, its muscles stretched, as it bears the body down onto that hand —;
/// drawing away, less than none. A trunk pitching about its knees brings its shoulders down onto its
/// hands while its centre, over its knees, comes onto them barely: their share read off that centre
/// (`onto`), the hands of the test humanoid felled forward at 180 N·s, down at frame 30 as its trunk
/// pitched about its knees, rose off the ground again, and its chest struck at 2.77 m/s — at
/// 2.73 m/s with no brace.
float shoulderOnto(const Rig &rig, const Arm &arm) {
  const RagdollPartState &upper = rig.parts[arm.upper], &end = rig.parts[endOf(arm)];
  Vec3 shoulder = nowAt(upper, upper.joint), tip = handTip(rig, arm);
  Vec3 comes = speedAt(upper, shoulder), hand = speedAt(end, tip);
  return (comes - hand).Dot((tip - shoulder).NormalizedOr(Vec3::sZero()));
}

/// The share of what its load asks that a limb bearing the falling `rig` carries — a leg on its
/// sole or its knee, an arm on its hand —, what it bears coming onto it at `closing` m/s — its
/// centre onto a leg (`onto`), its shoulder onto a hand (`shoulderOnto`) —: the
/// fall's tone (`FallReflexes::tone`) coming on slowly, more the faster it comes — a lengthening
/// muscle pulls the harder the faster it is stretched —, all it reacts with (`fall.reactions`) once
/// it comes as fast as the highest drop its legs land from lands, √(2·g·`fall.land`). So borne it
/// comes down onto its limbs giving, slower than a fall and no faster than its legs take a
/// landing; and since what bears it gives no more than that load asks — each joint the torque its
/// share makes about it, on its lever now (`leverAbout`, `carryOn`), a knee's target where it
/// stands —, nothing thrusts it back up. Carried by the fall's tone alone at every speed, a body toppling
/// back from standing comes down as one 35 % borne: from a pelvis 0.98 m up, on its seat in
/// 0.52 s at 3.3 m/s, where a person's takes 0.6 to 0.9 s and strikes at 2 to 3 m/s.
float giving(const Rig &rig, float closing) {
  float tone = rig.reflexes.inFall.tone, most = std::max(tone, rig.tuned[TUNE_FALL_REACTIONS]);
  float lands = std::sqrt(2 * pullOn(rig) * std::max(rig.tuned[TUNE_FALL_LAND], 0.0f));
  float fast = lands > 0 ? Clamp(closing / lands, 0.0f, 1.0f) : 0.0f;
  return tone + (most - tone) * fast;
}

/// Brings joint `part` of the falling `rig` to bear `torque` N·m: its muscle raised to the one that
/// gives it (`muscleFor`) — never under what it holds already, the fall's tone at least —, its motor
/// giving it within `muscle.give` of its target as any joint bearing a load does
/// (`RagdollPartState::bearing`). At its muscle's own rate, the softer the less it carries, the
/// light parts a limb pressing on the ground turns give way long before that torque.
void bearAt(Rig &rig, RagdollPartState &part, float torque) {
  part.driveMuscle = std::max(part.driveMuscle, muscleFor(rig, part, torque));
  part.bearing = std::max(part.bearing, 1.0f);
}

/// The lever, m, a load the falling `rig` bears at `at` — a sole's end, a knee on the ground — has
/// about the joint standing at `joint`: how far that joint stands off the line from `at` to its own
/// centre (`Reflexes::own`), along which what bears the body pushes it.
float leverAbout(const Rig &rig, Vec3 at, Vec3 joint, Vec3 up) {
  Vec3 line = (rig.reflexes.own - at).NormalizedOr(up), off = joint - at;
  return (off - line * off.Dot(line)).Length();
}

/// The share of `rig`'s weight its hands down (`hands`, `handBit`s) carry together: what else of it
/// that bears on the ground leaves them — its legs' ends: a sole standing (`Reflexes::feet`), or a
/// shin's lower end within `fall.touch` of the ground its fall strikes (a knee); the parts of its
/// trunk down on it (`onImpact`: its seat, its back, its belly) —: none while its centre stands
/// within their hull across up, borne there without them; past it, the body a plank between those
/// hands and that hull's point nearest its centre, its weight shared as its centre stands between
/// them — none of it with its hands on the hull's side of that point —; all of it with nothing else
/// down, none with no hand down. A body come down on its seat sits on it: read as a plank to its
/// legs' ends alone, its hands behind it were given the share its seat bears, and their arms,
/// reaching on through it to their length, could push its trunk back up off its seat — the test
/// humanoid shoved back at 2.3 legs a second sat upright there from 0.55 to 0.7 s. Read as a plank
/// to the one of those nearest its centre, a body sat on its seat, its legs out before it and its
/// hands down beside its hips, gave its hands all of it as soon as its centre stood past their
/// middle from its seat, its centre between its seat and its heels all the while.
float handsShare(const Rig &rig, uint32_t hands, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  Vec3 at = Vec3::sZero();
  int down = 0;
  Polygon bears;
  float touch = rig.tuned[TUNE_FALL_TOUCH];
  for (int s = 0; s < 2; ++s) {
    if (hands & handBit(s)) at += flat(handTip(rig, r.arms[s]), up), ++down;
    if (r.legs[s].calf < 0) continue;
    const RagdollPartState &calf = rig.parts[r.legs[s].calf];
    Vec3 end = lowerEnd(calf, up);
    if ((r.feet & (1u << s)) || (end - r.impact).Dot(up) < calf.radius + touch) bears.at[bears.n++] = flat(end, up);
  }
  if (!down) return 0;
  for (const RagdollPartState &part : rig.parts)
    if (bears.n < Polygon::MOST && ofTrunk(part) && !part.torn && onImpact(rig, part, up)) bears.at[bears.n++] = flat(part.nowCentre, up);
  if (!bears.n) return 1;
  hullOf(bears, up);
  Vec3 centre = flat(r.own, up), edge;
  if (outside(bears, centre, up, edge) <= 0) return 0;
  Vec3 span = at / float(down) - edge;
  if (span.LengthSq() < 1e-6f) return 1;
  return Clamp((centre - edge).Dot(span) / span.LengthSq(), 0.0f, 1.0f);
}

/// The weight, N, each hand of `hands` (`handBit`s) down carries of `rig`: its hands' `share`
/// (`handsShare`), shared among them.
float handLoad(const Rig &rig, uint32_t hands, float share) {
  int down = int(hands & 1u) + int((hands >> 1) & 1u);
  return down ? weightOf(rig) * share / float(down) : 0.0f;
}

/// What the falling `rig` pivots on, `at`, and whether it pivots: on its feet (`Reflexes::feet`)
/// the middle of its soles standing; come down (`Reflexes::landed`), the first part of its trunk
/// down from its pelvis up — its seat —, else the middle of its knees down; nothing of it bearing it
/// — in the air, or down on its head or an arm alone —, none.
bool pivotOf(const Rig &rig, Vec3 up, Vec3 &at) {
  const Reflexes &r = rig.reflexes;
  Vec3 sum = Vec3::sZero();
  float n = 0;
  if (r.feet) {
    for (int s = 0; s < 2; ++s) {
      if (!(r.feet & (1u << s))) continue;
      const RagdollPartState &sole = rig.parts[soleOf(r.legs[s])];
      sum += nowAt(sole, sole.endA) + nowAt(sole, sole.endB);
      n += 2;
    }
  } else if (r.landed) {
    if (trunkDown(rig, up, &at)) return true;
    for (int s = 0; s < 2; ++s) {
      if (!kneeDown(rig, s, up)) continue;
      const RagdollPartState &calf = rig.parts[r.legs[s].calf];
      sum += nowAt(calf, calf.joint);
      n += 1;
    }
  }
  if (n <= 0) return false;
  at = sum / n;
  return true;
}

/// Where the falling `rig`'s chest comes down, at the height its impact is cast to: pivoting about
/// what bears it (`pivotOf`) — its soles on its feet; come down, its seat, else its knees —, as far
/// from it as it stands now, along the way it moves across up — else the way it leans past it, else
/// its front —, through none of the flight its ballistic path reads; bearing on nothing, where that
/// path meets the scene (`Reflexes::impact`). Led on by its height along its fall from where that
/// path lands, a body shoved off its feet had its fall counted twice — its flight read on the
/// path, its topple added on —, and its hands reached for ground past their arms and their
/// shoulders' range. Read off that path once down on its seat or its knees — its chest slow over
/// them, the path dropping it straight down —, its hands reached for the ground under its
/// shoulders: beside its hips, never behind them where its back comes down, the test humanoid
/// toppled back at a leg a second sitting up on them till 0.75 s; and short of the ground under a
/// body on its knees, toppled forward, down only 0.3 s after its knees.
Vec3 landingOf(const Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  Vec3 pivot = Vec3::sZero();
  if (!pivotOf(rig, up, pivot)) return r.impact;
  const RagdollPartState &chest = rig.parts[r.chest];
  Vec3 out = chest.nowCentre - pivot;
  Vec3 way = flat(chest.speed, up).NormalizedOr(flat(out, up).NormalizedOr(flat(frontAs(rig, Pose::Loose), up).NormalizedOr(Vec3::sZero())));
  return flat(pivot, up) + way * out.Length() + up * r.impact.Dot(up);
}

/// Arm `arm`, its hand down carrying `load` N of the body, a strut that gives: its shoulder and its
/// elbow at most the torque that load makes about them — the elbow's off the shoulder–hand line, the
/// shoulder's across up —, each giving it within `muscle.give` of its target (`bearAt`): it holds
/// no more than that weight, and gives under a harder blow, never throwing the body back up. Its
/// muscles raised to that torque at their own rate — a spring the softer the less its share asks
/// —, its arms gave way under the body. So carried, the test humanoid on a person's joints falling
/// forward onto its hands at 3.8 m/s, its hands down carrying 0.61 of its weight, comes down onto
/// them no faster — 3.57 m/s two steps on, 4.00 with its arms carrying nothing —, is caught with
/// its chest's lowest point 16 cm over the ground and sinks on its giving arms at 1.26 m/s at most,
/// where with no brace its chest strikes its forearm at 3.93 m/s.
void carryOn(Rig &rig, const Arm &arm, float load, Vec3 up) {
  RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
  Vec3 shoulder = nowAt(upper, upper.joint), elbow = nowAt(lower, lower.joint), hand = handTip(rig, arm);
  Vec3 line = (hand - shoulder).NormalizedOr(-up), off = elbow - shoulder;
  float bent = (off - line * off.Dot(line)).Length(), across = flat(hand - shoulder, up).Length();
  bearAt(rig, upper, load * across);
  bearAt(rig, lower, load * bent);
}

/// The hands of `rig` its brace poses (`handBit`s): free (`handFree`) and aiming at nothing — those
/// of its hands down that bear it. A hand cuffed, gripping, reaching for a grip or holding a weapon
/// keeps to that and carries none of the body: counted as bearing, it left its legs less to carry
/// than its weight while no arm of its took the rest, and the body came down onto it the harder.
uint32_t bracing(const Rig &rig) {
  uint32_t free = 0;
  for (int s = 0; s < 2; ++s)
    if (!(rig.reflexes.targets.aims & handBit(s)) && handFree(rig, s)) free |= handBit(s);
  return free;
}

/// Where arm `arm` of the falling `rig` braces: where its chest comes down (`lands`, `landingOf`)
/// beside its shoulder, an impact cast for; else down the way it falls (`fallWay`), an arm's length
/// from its shoulder. Braced (`braced`), a hand reaches no more for an impact re-predicted ahead of
/// the moving chest, out of the arm's reach, which swung it up: it is pressed onto the ground where
/// it stands, there when the chest lands.
Vec3 braceOf(const Rig &rig, const Arm &arm, Vec3 lands, Vec3 fallWay, bool braced, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  if (braced) {
    Vec3 tip = handTip(rig, arm);
    return tip - up * (tip - r.impact).Dot(up);
  }
  const RagdollPartState &upper = rig.parts[arm.upper];
  Vec3 shoulder = nowAt(upper, upper.joint);
  return r.impactTime >= 0 ? lands + flat(shoulder - rig.parts[r.chest].nowCentre, up) : shoulder + fallWay * armOf(arm);
}

/// Each arm of the falling `rig` toward its brace goal (`braceOf`), its guard's by `guard` of the
/// way, its muscles from the fall's `tone` toward the brace's by `weight`; a hand of `hands` — down
/// on the ground, one its brace poses (`bracing`) — carries of its share of the body what an arm
/// gives as the body comes onto it (`carryOn`, `giving`): it brakes the body coming down, never
/// holds it up. Holding its whole share however slowly the body came, a hand behind a body down on
/// its seat propped its trunk up as a post holds a load still. Returns the share of its weight its
/// arms take: of the share its hands carry (`handsShare`), `weight` braced with its hands kept to
/// the ground, none lifted toward its head — its legs are left the rest (`legsInFall`).
float reachInFall(Rig &rig, float tone, float weight, float guard, Vec3 up, uint32_t hands) {
  Reflexes &r = rig.reflexes;
  if (weight <= 0) return 0;
  Vec3 right = rightNow(rig), front = frontAs(rig, Pose::Loose);
  bool soon = r.impactTime >= 0 && r.impactTime < rig.tuned[TUNE_FALL_BRACE_SOON], braced = (r.bits & RAGDOLL_STATUS_BRACED) != 0;
  // Where its chest comes down, read only where a hand reaches for it (`braceOf`): unbraced, an
  // impact cast for.
  Vec3 lands = braced || r.impactTime < 0 ? r.impact : landingOf(rig, up);
  Vec3 fallWay = (flat(r.velocity, up).NormalizedOr(flat(front, up)) - up).NormalizedOr(-up);
  Vec3 toward = r.headTime >= 0 && r.head >= 0 ? (r.headImpact - rig.parts[r.head].nowCentre).NormalizedOr(-up) : r.hitFrom;
  // At brace 1 its shoulders at `fall.braceArm` of the page's muscle and its elbows at
  // `fall.braceElbow`, softened to `fall.elbowSoft` as the impact comes. Braced and kept to the
  // ground, the shoulders give with the elbows: the trunk comes down onto its arms rather than
  // being thrown back up off them.
  float soft = rig.tuned[TUNE_FALL_ELBOW_SOFT], shoulderTone = braced && guard <= 0 ? soft : rig.tuned[TUNE_FALL_BRACE_ARM];
  float elbow = braced || soon ? soft : rig.tuned[TUNE_FALL_BRACE_ELBOW];
  float carried = braced && guard <= 0 ? weight : 0.0f;
  // Its hands' share, read once — for what each carries and what its legs are left — where its
  // arms take some of it.
  float share = carried > 0 ? handsShare(rig, hands, up) : 0.0f;
  float load = handLoad(rig, hands, share) * carried, farthest = rig.tuned[TUNE_AIM_FARTHEST];
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    // A hand that aims, or is not free (`handFree`), keeps to it.
    if ((r.targets.aims & handBit(s)) || !handFree(rig, s)) continue;
    RagdollPartState &upper = rig.parts[arm.upper], &lower = rig.parts[arm.lower];
    Vec3 shoulder = nowAt(upper, upper.joint), brace = braceOf(rig, arm, lands, fallWay, braced, up);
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
    if (carries) carryOn(rig, arm, load * giving(rig, shoulderOnto(rig, arm)), up);
  }
  return carried * share;
}

/// The ground under limb end `k` of the falling `rig` (`Reflexes::footing`: its soles 0 and 1, its
/// hands 2 and 3), cast for from `end` down `up` as far as `reach`: found, where it stands is kept
/// and its `footed` bit set; none, that bit cleared (`soleStands`, `handDown`). Whether it was.
bool findFooting(Rig &rig, int k, Vec3 end, float reach, Vec3 up) {
  Reflexes &r = rig.reflexes;
  uint8_t bit = uint8_t(1u << k);
  float met = castScene(rig, end, up * -reach);
  if (met < 0) {
    r.footed &= uint8_t(~bit);
    return false;
  }
  r.footing[k] = end.Dot(up) - met * reach;
  r.footed |= bit;
  return true;
}

/// Whether the end of `rig`'s arm `s` is down on what its fall strikes: its lowest point within
/// `fall.touch` of the impact predicted — lying flat as well as pointing down —, and a surface
/// within twice that under it — a hand hanging lower than a table its chest will strike is not on
/// it. The surface a cast finds is known as a sole's is (`Reflexes::footing`, its `footed` bit 4 the
/// left hand's, 8 the right's): while the hand lies within that reach over it, no lower than
/// `fall.touch` under it, it is down with no cast. Cast for at each step, a hand resting on the
/// ground cost a cast a step till the body lay: the test humanoid felled at 180 N·s cast 171 times
/// with its head unguarded, 223 guarded: its head's path, 52 casts, under a quarter of its fall's.
bool handDown(Rig &rig, int s, Vec3 up) {
  Reflexes &r = rig.reflexes;
  const Arm &arm = r.arms[s];
  if (arm.lower < 0) return false;
  const RagdollPartState &hand = rig.parts[endOf(arm)];
  // Its end's centre: a radius back from its tip, toward its joint.
  Vec3 tip = handTip(rig, arm), end = tip - (tip - nowAt(hand, hand.joint)).NormalizedOr(up) * hand.radius;
  float touch = rig.tuned[TUNE_FALL_TOUCH], low = end.Dot(up) - hand.radius, reach = hand.radius + 2 * touch;
  if (low - r.impact.Dot(up) >= touch) return false;
  int k = 2 + s;
  uint8_t bit = uint8_t(1u << k);
  if ((r.footed & bit) && low - r.footing[k] <= 2 * touch && low > r.footing[k] - touch) return true;
  return findFooting(rig, k, end, reach, up);
}

/// The hands of `rig` down on what its fall strikes (`handBit`s, `handDown`).
uint32_t handsDown(Rig &rig, Vec3 up) {
  uint32_t down = 0;
  for (int s = 0; s < 2; ++s)
    if (handDown(rig, s, up)) down |= handBit(s);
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

/// Whether the sole of `rig`'s leg `s` stands on the ground at this step of its fall: its lowest
/// point within `fall.touch` over the ground it was last found on in this fall
/// (`Reflexes::footing`) — and over that by as far as its animation holds its soles over the
/// ground (`Reflexes::clear`, a sole's thickness at most): a body standing on its stance's ground
/// —, read with no cast; over it by more, off it. Under it by more — slid off an edge, down a slope
/// —, or on no ground found yet, it is looked for under that point as far: on the fall's `first`
/// step where its stance planted it (`Leg::plantLow`, within `fall.touch`) — a sole a step had in
/// the air, or one under a body its stance never stood, a rider thrown from its seat, is off it —,
/// after it only once it comes as low as its chest's impact is cast to (`Reflexes::impact`), or
/// lower — a fall in the air casts for its soles as it comes down, not all the way. Looked for
/// within `fall.touch` alone, the soles of the test humanoid, its calves' ends 5 cm over the ground
/// its animation stands it on, were found by no cast: its fall began in the air, its legs folding
/// toward their rest — lifting its soles 1.7 cm — till about 0.2 s, when they had come within 3 cm
/// of the ground: by then its knees were folded and its pelvis dropping as a body its legs bear
/// nothing of.
bool soleStands(Rig &rig, int s, bool first, Vec3 up) {
  Reflexes &r = rig.reflexes;
  const Leg &leg = r.legs[s];
  const RagdollPartState &sole = rig.parts[soleOf(leg)];
  Vec3 end = lowerEnd(sole, up);
  float low = end.Dot(up) - sole.radius, touch = rig.tuned[TUNE_FALL_TOUCH], over = touch + r.clear;
  uint8_t bit = uint8_t(1u << s);
  if (r.footed & bit) {
    if (low >= r.footing[s] + over) return false;
    if (low > r.footing[s] - touch) return true;
  } else if (first ? low - leg.plantLow >= touch : (r.impactTime < 0 || low - r.impact.Dot(up) >= over)) {
    return false;
  }
  return findFooting(rig, s, end, sole.radius + over, up);
}

/// Whether anything of the falling `rig` is down but what bears it — its soles, which stand on the
/// ground, and its arms' ends, which brace it (`handsShare`) —: a part of its trunk, its neck or
/// its head, an upper arm, a forearm a hand ends, any part no limb's, down on what its fall strikes
/// (`onImpact`); or a knee (`kneeDown`). Read only with an impact within the time it is cast for.
bool landedOn(const Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  if (r.impactTime < 0) return false;
  auto braces = [&](int i) {
    for (const Arm &arm : r.arms)
      if (arm.lower >= 0 && i == endOf(arm)) return true;
    return false;
  };
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    if (part.leg < 0 && !part.torn && !braces(int(i)) && onImpact(rig, part, up)) return true;
  }
  return kneeDown(rig, 0, up) || kneeDown(rig, 1, up);
}

/// The way the falling `rig`'s capture point (law 1) stands across `up` from a point its own centre
/// (`Reflexes::own`) leans `lean` from: that offset times ω — ω·flat(lean) + flat(v), its centre's
/// lean carried on by its speed —: its way alone is read, none divided by a pull a weightless body
/// has not (`trunkTurn`, `comesOnto`).
Vec3 fallsFrom(const Rig &rig, Vec3 lean, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  return flat(lean, up) * omegaOf(r, lean.Dot(up), pullOn(rig)) + flat(r.ownVelocity, up);
}

/// The turn, in the world, that lays the falling `rig`'s trunk — its pelvis's centre to its
/// chest's (`trunkLine`) — the way it falls on what bears it, `at` what it pivots on (`pivotOf`):
/// onto its trunk's line as its animation stands it, turned as the line from `at` to its own centre
/// (`Reflexes::own`) is turned from up — over its soles it stands as it stood; leaning past them or
/// past its knees, it leans as far with them —, never back against the way it falls about `at`:
/// the way its capture point (law 1) stands from it, its centre's lean carried on by its speed
/// across up. A trunk leaning further that way than that line is held where it stands, its turn
/// none: it falls on with the body, never raised against its fall. None for a trunk of one part, or
/// a centre not over `at`. Turned onto its centre's lean however far its trunk led it, the test
/// humanoid felled forward at 180 N·s came down on its knees at frame 18, its trunk 32–37° from
/// upright and its shins folded behind its knees, its centre near over them: its hips turned its
/// trunk back to 2–6° of upright by frame 29, its thighs thrown forward under it — kneeling up —,
/// before it went down on its face, 72–82° at frames 39–41.
bool trunkTurn(const Rig &rig, Vec3 at, Vec3 up, Quat &turn) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &pelvis = rig.parts[r.pelvis], &chest = rig.parts[r.chest];
  Vec3 lean = r.own - at, now = trunkLine(rig, Pose::Loose);
  if (r.chest == r.pelvis || chest.torn || lean.Dot(up) <= 0 || now.IsNearZero(1e-8f)) return false;
  Vec3 stood = (clipAt(chest, chest.centre) - clipAt(pelvis, pelvis.centre)).NormalizedOr(up);
  Vec3 aim = Quat::sFromTo(up, lean.Normalized()) * stood;
  // Its capture point's offset from `at` across up, times ω (`fallsFrom`).
  Vec3 falls = fallsFrom(rig, lean, up);
  now = now.Normalized();
  turn = now.Dot(falls) > aim.Dot(falls) ? Quat::sIdentity() : Quat::sFromTo(now, aim);
  return true;
}

/// The torque, N·m, each of `hips` hips of the falling `rig` holds its trunk on the legs that bear
/// it with — all of it but its legs, its head and its arms with it —, those hips' middle at `at`:
/// the fall's tone (`FallReflexes::tone`) of `muscle.loads` times what it weighs held out on them,
/// shared among them — as each joint holds its limb in the fall at that tone of what the limb
/// weighs held out on it (`RagdollPartState::load`): while its legs bear it they are the base its
/// trunk hangs from, where its asset's tree hangs its legs from its pelvis and sizes its hips' muscle
/// by a leg's weight. One walk of its parts, its sums about `at`: no world coordinate summed.
float trunkHold(const Rig &rig, Vec3 at, int hips) {
  Vec3 moment = Vec3::sZero();
  for (const RagdollPartState &part : rig.parts)
    if (part.leg < 0 && !part.torn) moment += (part.nowCentre - at) * part.mass;
  float held = rig.reflexes.inFall.tone * rig.tuned[TUNE_MUSCLE_LOADS] * pullOn(rig) * moment.Length();
  return hips > 0 ? held / float(hips) : 0.0f;
}

/// The middle of the hips of `rig`'s legs `legs` (bits) whose thigh it has, and how many (`n`).
Vec3 hipsOf(const Rig &rig, uint8_t legs, int &n) {
  Vec3 sum = Vec3::sZero();
  n = 0;
  for (int s = 0; s < 2; ++s) {
    int i = rig.reflexes.legs[s].thigh;
    if (!(legs & (1u << s)) || i < 0 || rig.parts[size_t(i)].torn) continue;
    const RagdollPartState &thigh = rig.parts[size_t(i)];
    sum += nowAt(thigh, thigh.joint);
    ++n;
  }
  return n ? sum / float(n) : sum;
}

/// The legs of the falling `rig` that bear it at this step, a bit a leg: on its feet — nothing else
/// of it down (`landedOn`, `Reflexes::landed`) —, those whose sole stands on the ground
/// (`soleStands`), kept as `Reflexes::feet`; come down, none of its trunk down (`trunkDown`), those
/// whose knee is (`kneeDown`). `first`, its fall's first step.
uint8_t legsBearing(Rig &rig, bool first, Vec3 up) {
  Reflexes &r = rig.reflexes;
  r.landed = r.landed || landedOn(rig, up);
  bool trunk = r.landed && trunkDown(rig, up);
  uint8_t knees = 0;
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    if (leg.thigh < 0 || leg.calf < 0) continue;
    if (!r.landed) {
      if (!rig.parts[soleOf(leg)].torn && soleStands(rig, s, first, up)) r.feet |= uint8_t(1u << s);
    } else if (!trunk && kneeDown(rig, s, up)) {
      knees |= uint8_t(1u << s);
    }
  }
  return uint8_t(r.feet | knees);
}

/// Whether the falling `rig`, down on a knee at `knee`, comes down onto the sole whose lower end
/// stands at `sole`: its capture point (law 1) across up — its centre's lean from that knee carried
/// on by its speed, as its trunk reads the way it falls (`trunkTurn`) — on that sole's side of the
/// knee. Two ends bearing a body share its weight as that point stands between them, and the ground
/// only pushes: past the knee from the sole, nothing of it presses that sole — the body turns over
/// the knee alone, the foot it leaves behind lifted or dragged —, as a person pitching forward over
/// one knee leans on the foot before it, never on the one trailing behind. Read on either side, the
/// sole a body toppled forward left behind the knee it came down on bore half of it as on its feet,
/// that leg held stiff behind it: the test humanoid shoved forward at 2.9 m/s, down on its leading
/// knee at 3.7 m/s, so bore 6 steps on its trailing sole and rose from its face 0.310 m, short of
/// its rise's 0.315; its wrists cuffed 0.15 m apart, they parted 0.161 m.
bool comesOnto(const Rig &rig, Vec3 knee, Vec3 sole, Vec3 up) {
  return fallsFrom(rig, rig.reflexes.own - knee, up).Dot(flat(sole - knee, up)) > 0;
}

/// The legs of the falling `rig`, come down on a knee of its other leg — `bears` (`legsBearing`)
/// once down: none of its trunk down —, whose sole still stands on the ground (`soleStands`) on the
/// side of that knee the body comes down onto (`comesOnto`), a bit a leg: a body down on one knee,
/// its other foot on the ground before it, bears on that sole as on that knee; a sole it leaves
/// behind bears none of it, read before any cast for it. Read as bearing nothing once its knee was
/// down, the leg it stood on before it was let go under the body coming over it, its knee drawn
/// toward the pose it stood in: the test humanoid on a person's joints felled forward at 180 N·s,
/// both its legs read as bearing none 0.1 s after its balance was lost, took 27 N·s back from the
/// ground over the next two steps, its leading shin thrown up off it at 2 m/s.
uint8_t solesBeside(Rig &rig, uint8_t bears, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  uint8_t soles = 0;
  for (int s = 0; r.landed && s < 2; ++s) {
    const Leg &leg = r.legs[s];
    bool knelt = (bears & (1u << (1 - s))) != 0, own = (bears & (1u << s)) != 0;
    if (!knelt || own || leg.thigh < 0 || leg.calf < 0 || rig.parts[size_t(soleOf(leg))].torn) continue;
    const RagdollPartState &shin = rig.parts[size_t(r.legs[1 - s].calf)];
    Vec3 knee = nowAt(shin, shin.joint), sole = lowerEnd(rig.parts[size_t(soleOf(leg))], up);
    if (comesOnto(rig, knee, sole, up) && soleStands(rig, s, false, up)) soles |= uint8_t(1u << s);
  }
  return soles;
}

/// The torque, N·m, each hip of the legs `bears` (bits) bearing the falling `rig` holds its trunk
/// with about their middle (`trunkHold`), its trunk laid by `turn` the way it falls about what it
/// pivots on (`pivotOf`, `trunkTurn`); none, `turn` none, with no leg bearing it or no turn read.
float trunkOnLegs(const Rig &rig, uint8_t bears, Vec3 up, Quat &turn) {
  Vec3 pivot = Vec3::sZero();
  int bearing = 0;
  Vec3 hips = hipsOf(rig, bears, bearing);
  turn = Quat::sIdentity();
  if (!bearing || !pivotOf(rig, up, pivot) || !trunkTurn(rig, pivot, up, turn)) return 0;
  return trunkHold(rig, hips, bearing);
}

/// The torque, N·m, each hip of the falling `rig` holds its trunk with toward the pose it stood in
/// off its feet — no leg of it bearing it (`bears`) and nothing of it down (`Reflexes::landed`) —:
/// what it holds it with on its feet (`trunkHold`), about the middle of its hips; none else. So
/// held, its legs and its trunk turn as one, thrown off its feet. Its hips at the fall's tone of a
/// leg's weight alone, the legs a shove at its trunk swung went alone: tackled back at 2.3 legs a
/// second, the test humanoid's legs went up before it, straight, as its trunk stood upright, and it
/// came down on its seat at 0.42 s, its trunk 5.9° from upright, its legs up before it; it sat up
/// there 0.28 s.
float hipsAloft(const Rig &rig, uint8_t bears) {
  if (bears || rig.reflexes.landed) return 0;
  int n = 0;
  Vec3 hips = hipsOf(rig, uint8_t(3), n);
  return trunkHold(rig, hips, n);
}

/// The targets of leg `leg` of the falling `rig`, and the most its knee and ankle hold with: a hip
/// bearing it — on its sole (`stands`) or its knee (`kneels`) — turns its trunk by `turn`, its parent
/// turned so and its thigh where it stands; a knee and an ankle on a sole hold where they stand;
/// else each keeps the pose it stood in, as the pose follower set it at this step. Down, its knee
/// and its ankle hold with no more than `most` (`holdsAtMost`).
void aimFallingLeg(Rig &rig, const Leg &leg, bool stands, bool kneels, Quat turn, const std::vector<float> *most) {
  for (int i : {leg.thigh, leg.calf, leg.foot}) {
    if (i < 0) continue;
    RagdollPartState &part = rig.parts[size_t(i)];
    if (part.torn || !part.constraint) continue;
    const Quat parent = rig.parts[size_t(part.parent)].nowTurn;
    bool hip = i == leg.thigh;
    if (hip && (stands || kneels)) part.local = ((turn * parent).Conjugated() * part.nowTurn).Normalized();
    else if (stands) part.local = (parent.Conjugated() * part.nowTurn).Normalized();
    if (most && !hip) part.driveMuscle = std::min(part.driveMuscle, (*most)[size_t(i)]);
  }
}

/// Leg `leg` of the falling `rig` bearing it — on its sole (`stands`), else on its knee — carries
/// `share` of its weight as a limb gives as the body comes onto it there (`giving`), each joint at
/// the torque that load makes about it on its lever (`leverAbout`) — its hip, `hold` at least
/// (`trunkOnLegs`); on its sole its knee, and its ankle where it has a foot —, giving it within
/// `muscle.give` (`bearAt`). Its target read anew at each step where it stands (`aimFallingLeg`), a
/// joint so held brakes a turn under that load and lets a slow one through. Its ankle left at the
/// fall's tone under a leg that carried, the foot of the test humanoid felled forward at 180 N·s,
/// come down on its toes ahead of it, was turned over them in a step from 12 to 39 rad/s, 1.2 cm
/// into the ground — then 3.1 —: no contact meets its heel's swing within a step (the world casts a
/// part's move along its path, never its turn), and it bounds a body's turn at 47 rad/s.
void legCarries(Rig &rig, const Leg &leg, bool stands, float share, float hold, Vec3 up) {
  RagdollPartState &thigh = rig.parts[size_t(leg.thigh)], &calf = rig.parts[size_t(leg.calf)];
  if (thigh.torn || calf.torn || !thigh.constraint || !calf.constraint) return;
  Vec3 at = stands ? lowerEnd(rig.parts[soleOf(leg)], up) : nowAt(calf, calf.joint);
  float load = weightOf(rig) * share * giving(rig, onto(rig, at));
  bearAt(rig, thigh, std::max(hold, load * leverAbout(rig, at, nowAt(thigh, thigh.joint), up)));
  if (!stands) return;
  bearAt(rig, calf, load * leverAbout(rig, at, nowAt(calf, calf.joint), up));
  if (leg.foot < 0) return;
  RagdollPartState &foot = rig.parts[size_t(leg.foot)];
  if (!foot.torn && foot.constraint) bearAt(rig, foot, load * leverAbout(rig, at, nowAt(foot, foot.joint), up));
}

/// The legs of the falling `rig` at the fall's tone (`FallReflexes::tone`), those of `bears`
/// bearing it (`legsBearing`), its arms taking `taken` of its weight off them — of what its hands
/// down carry of it (`handsShare`), as far as they take it (`reachInFall`) —. WHAT BEARS
/// IT carries of its share of the weight what a limb gives as the body comes onto it (`giving`),
/// each joint of it at the torque that load makes about it now — on its lever off the line from
/// where the limb bears to the body's centre (`leverAbout`), as a hand down carries its own share
/// (`carryOn`) —, giving it within `muscle.give` (`bearAt`): what it does not carry folds it, so it
/// carries that share at every bend, never all of the body still nor thrust back up. ON ITS FEET —
/// a sole standing on the ground (`soleStands`), nothing else of it down (`landedOn`) —, each leg
/// whose sole stands goes on carrying the body as it topples about it, yielding: what its arms
/// leave of its weight — their hands' share (`handsShare`), as far as they take it —, shared among
/// the soles standing, its knee and its ankle holding the pose they stand in (`legCarries`), their
/// targets read anew at each step:
/// toppling back, where the ground's force passes behind its knees, it sits down on them, its seat
/// coming down near its heels; toppling forward, in front of them, they stay straight; its soles
/// stay on the ground and its centre comes down onto them slower than a fall and no faster than a
/// landing its legs take. A leg whose sole is up meanwhile keeps the fall's tone toward its stance.
/// ITS TRUNK falls with what bears it: on its soles, or on its knees with none of its trunk down,
/// its hips turn it the way the body leans about what it pivots on (`trunkTurn`), at the more of
/// the fall's tone of what it weighs held out on them (`trunkHold`) and what their leg's share
/// makes about them, giving it within `muscle.give`: it leans the way it falls, never left behind
/// by a push nor thrown back over its legs, nor turned back up against its fall where it leads it,
/// held where it stands — toppled back, it comes down on its seat leaning back and goes on back;
/// toppled or thrown forward, down on its knees it goes on forward over them onto its hands, never
/// kneeling up. OFF ITS FEET — no sole standing and nothing down: in the air, or borne by the water
/// it is lifted in, the mud its feet are held in, a rope —, its legs keep the fall's tone toward the pose
/// it stood in (`RagdollPartState::local` as the pose follower sets it), as a leg whose sole is up
/// does while the other stands: nothing folds them; and its hips hold its trunk on them as on its
/// feet (`hipsAloft`): thrown off its feet, it turns as one the way it was thrown — never piked,
/// its legs swung up before its seat while its trunk stands. Far from the ground, its legs are its
/// windmill's (law 9), which tucks its hips and its knees together. DOWN — anything else of it come
/// down in this fall: its seat, its trunk, a knee —, a leg whose knee is down while none of its trunk is
/// bears it there, of the share its hands leave, its hip turning its trunk on as above, and the
/// other leg whose sole still stands on the side of that knee the body comes down onto bears it on
/// that sole as on its feet (`solesBeside`): down on one knee, its other foot before it, it comes
/// down over both, a foot it leaves behind bearing none of it; every other
/// joint of its legs is drawn at the fall's tone toward the pose it stood in, as the rest of it is
/// — come down on its seat, its hips lay it out, its trunk going on back and its legs out before it
/// —, and no knee nor ankle holds its shin or its foot raised over it, held at most short of its
/// weight there as a lying body's limbs are, a raised one drawn down toward that pose let down at
/// that tone (`holdsAtMost`): nothing of its legs is left standing up off the ground.
///
/// Held at the fall's tone of their own weight's moment — the muscle that holds a leg out, not the
/// body on it —, the legs carried nothing: the test humanoid shoved off its feet at 2.3 legs a
/// second fell from its first step as a dropped body does, its pelvis down in 0.42 s, 0.44 s a free
/// fall from that height. Carrying their share on each bone's whole length, they carried all of
/// the body until a knee's lever passed `fall.tone` of its shin: toppled back at a leg a second, its
/// knees folded no further than 39°, and it pivoted about its soles on near-straight legs, its
/// pelvis landing 0.7 m behind them at 3.7 m/s — the last 20 cm the bottom of that swing, which no
/// leg brakes, pushing along itself. Its hips holding the pose they stood in, read anew at each
/// step — a brake, no posture —, its trunk stood on them as on a hinge and fell the way it first
/// leant, which a shove on its trunk leaves behind the shove: toppled back, it came down on its seat
/// leaning forward and sat upright there 0.18 s; toppled forward, it arched back over legs leaning
/// forward, its centre 0.13 to 0.17 m behind its pelvis from 0.3 s to its knee's landing at 0.43 s,
/// its trunk upright again at 0.6 s, its hands down at 0.75 s. Holding over a knee the fold it
/// landed in, its trunk and thighs then pivoted as one onto its pelvis, lifting its knees up to 6 cm
/// off the ground from 0.52 s to 0.95 s, its knees' damping carrying its shins up behind, to some
/// 65°. Let go of slack once down, earlier, its hips held nothing between its trunk and its legs: on
/// its knees nothing held its trunk to its thighs as they fell forward about them, and on its seat
/// nothing laid it out — its trunk, come down upright, sat up there 0.3 s, 0.5 s shoved at 2.3 legs
/// a second —; and its shins, swung against their knees' fold as they struck, were carried up with
/// its thighs, kept past 30° up for 1.3 s, 88° at the highest. Drawn toward their rest in the air,
/// its hips folded its trunk toward its legs as they folded its legs up: shoved off its feet back at
/// 2.3 legs a second, it came down piked on its seat at 0.42 s, its pelvis at 3.9 m/s, its legs up
/// before it, its centre 0.14 m ahead of its seat and its trunk 9° from upright — the seat's blow
/// behind its centre took what turned it back —, and sat up there 0.33 s. Folding toward their rest
/// whenever no sole stood and nothing was down, borne or not, its legs were drawn up as a thrown
/// body's where the water bore it up off its feet and where its soles stood in mud a cast under them
/// found no ground in: held in mud and asked to stand on its right leg, the test humanoid pulled its
/// left foot 0.10 m out of the mud that held it. Drawn there only while its centre lost speed up
/// faster than 1 − `fall.tone` of g — read as flying —, its knees and ankles folded toward that
/// rest, its hips keeping the pose it stood in, which leaves its knees its lowest point. So drawn,
/// the test humanoid felled forward at 180 N·s, its soles thrown off the ground by the shove, had
/// its shins folded up behind its knees 0.31 m over the ground as its trunk came back from 28° to
/// 6° of upright, and came down on its knees at 0.38 s, its trunk 14° from upright, before its trunk
/// slammed down over them; tackled forward at 2.3 legs a second, its shins stood up to 40° up
/// behind its knees on the ground, past 30° for 0.2 s. Leaving its hands their whole share however
/// little their arms took of it — a brace weaker than whole, its hands lifted to its head by a hit
/// —, its legs let go of a weight nothing bore.
void legsInFall(Rig &rig, uint8_t bears, float taken, Vec3 up) {
  Reflexes &r = rig.reflexes;
  // Down on a knee, a sole standing beside it, on the side the body comes down onto, bears the body
  // with that knee (`solesBeside`).
  uint8_t beside = solesBeside(rig, bears, up), soles = uint8_t(r.feet | beside);
  bears |= beside;
  int bearing = int(bears & 1u) + int((bears >> 1) & 1u);
  float share = bearing ? (1 - taken) / float(bearing) : 0.0f;
  Quat turn;
  float hold = trunkOnLegs(rig, bears, up, turn), aloft = hipsAloft(rig, bears);
  // Down, what its knees and ankles may hold their bones up with toward their targets — the pose it
  // stood in, as the pose follower set it at this step — (law 4).
  const std::vector<float> *most = r.landed ? &holdsAtMost(rig, up) : nullptr;
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    bool stands = (soles & (1u << s)) != 0, kneels = !stands && (bears & (1u << s)) != 0;
    // On its feet, a leg whose sole is up keeps the fall's tone toward its stance.
    if (leg.thigh < 0 || leg.calf < 0 || (!stands && r.feet)) continue;
    aimFallingLeg(rig, leg, stands, kneels, turn, most);
    RagdollPartState &thigh = rig.parts[size_t(leg.thigh)];
    if (stands || kneels) legCarries(rig, leg, stands, share, hold, up);
    else if (aloft > 0 && !thigh.torn) bearAt(rig, thigh, aloft);
  }
}

/// How strongly the falling `rig` guards its head at this step, its head hit (`hit`) or not: as
/// strongly as it reacts (`guardOn`) when its head would strike first — its own path's impact
/// within `fall.protectTime` and no later than its chest's by `fall.headFirst` — or was hit; else
/// none. Its head's path (`Reflexes::headTime`, `headImpact`) is cast for its guard alone, and only
/// where it is read: off its feet, or its head hit — the way its hands then guard it from
/// (`reachInFall`). Cast on its feet as well, where nothing reads it, it cost a body toppling there
/// a cast a step for nothing.
float headGuard(Rig &rig, bool hit) {
  Reflexes &r = rig.reflexes;
  bool read = !r.feet || hit;
  r.headTime = r.head >= 0 && r.inFall.guard > 0 && read ? impactOf(rig, rig.parts[r.head].nowCentre, rig.parts[r.head].speed, r.headImpact) : -1;
  // Off its feet alone: on them (`Reflexes::feet`) it topples about its soles, its head coming down
  // with its chest and never before it, whatever their ballistic paths read — the head's, swept the
  // faster, predicted sooner than a chest it lands with —, and its hands brace for the ground.
  // Guarded off those paths on its feet, the test humanoid shoved at 2.3 legs a second held its
  // hands about its head as its seat or its knees landed, both ways.
  bool soon = r.headTime >= 0 && r.headTime < rig.tuned[TUNE_FALL_PROTECT_TIME];
  bool headFirst = soon && !r.feet && (r.impactTime < 0 || r.headTime <= r.impactTime + rig.tuned[TUNE_FALL_HEAD_FIRST]);
  return headFirst || hit ? guardOn(r, r.inFall.guard) : 0.0f;
}

/// The falling arms, the chest's impact predicted at this step, its hands `hands` (`handBit`s)
/// down on it (`handsDown`): out for it, about the head when it would strike first or was hit
/// (`headGuard`), or circling while the ground is still far (`ragdollWindmill.cpp`) — feet first, a
/// trained body's on through its impact (`ragdollRoll.cpp`) —; each as strongly as it reacts
/// (`FallReflexes`). Returns the share of its weight its arms take (`reachInFall`): none circling.
float armsInFall(Rig &rig, float tone, float dt, Vec3 up, uint32_t hands) {
  Reflexes &r = rig.reflexes;
  float brace = r.inFall.brace;
  bool hit = r.headHit > 0 && r.headHit <= rig.tuned[TUNE_FALL_HEAD_GUARD];
  float guard = headGuard(rig, hit);
  // Braced while a hand is down — from the step it touches: no reach drives it on into the ground —;
  // none down for `fall.braceLost`, it reaches for its next impact.
  bool down = hands != 0;
  r.unbraced = down ? 0 : r.unbraced + dt;
  if (down) r.bits |= RAGDOLL_STATUS_BRACED;
  else if (r.unbraced > rig.tuned[TUNE_FALL_BRACE_LOST]) r.bits &= ~uint32_t(RAGDOLL_STATUS_BRACED);
  // Braced, its hands on the ground are its head's guard: a hit on the head alone lifts them to it.
  float lift = (r.bits & RAGDOLL_STATUS_BRACED) && !hit ? 0.0f : guard;
  // Feet first, a trained body's arms circling go on circling through its impact: none begins then.
  bool circles = guard <= 0 && (windmillTime(rig) || (r.circled && feetFirst(r)));
  float taken = 0;
  if (circles) windmillArms(rig, r.inFall.windmill, dt, Pose::Loose, up, true);
  else taken = reachInFall(rig, tone, std::max(brace, guard), lift, up, hands & bracing(rig));
  dropChin(rig, guard);
  return taken;
}

/// What the page and a shot ask of a falling body's head and arms, over the fall's own.
void poseFalling(Rig &rig, float dt) {
  if (rig.reflexes.shot.time < 0 && !targetsRun(rig)) return;
  poseTargets(rig, dt, Pose::Loose);
  poseShot(rig, dt, Pose::Loose);
  grabStep(rig, dt, Pose::Loose);
}

/// Begins the falling `rig`'s step at `tone`: no part the animation's, each simulated and held by its
/// muscle at that tone alone; on its fall's `first` step — its clock set to none as it leaves its
/// feet (`forgetStance`) or falls again (`fallAgain`) — no ground known under its soles and nothing
/// of it down yet; on its feet (`Reflexes::feet`, `legsInFall`) read anew at each step.
void beginFallStep(Rig &rig, float tone, bool first) {
  Reflexes &r = rig.reflexes;
  for (RagdollPartState &part : rig.parts) {
    part.driveMuscle = part.muscle * tone;
    part.driveHold = 0;
    part.driveKinematic = false;
  }
  if (first) {
    r.footed = 0;
    r.landed = false;
  }
  r.feet = 0;
}

/// Whether the falling `rig` has landed, its clock of how long it has been slow (`Reflexes::slow`)
/// moved on: `fall.landTime` that slow — slower than `fall.landSpeed` once fallen or `fall.longest`
/// into the fall; still off its feet — no feet bearing it (`feetBearing`), read only once it is that
/// slow — (`fall.landStill`), on whatever bears it — across a wall, a rail, a car's bonnet —, its
/// clock held while its speed rises: a topple begun next to its pivot gathers speed from none,
/// however slow it still is. What hangs by its hands or is borne off its feet (`gripping`) has not.
bool hasLanded(Rig &rig, bool gripping, Vec3 up, float dt) {
  Reflexes &r = rig.reflexes;
  bool fallen = (rig.status & RAGDOLL_STATUS_FALLEN) != 0;
  bool down = fallen || r.time > rig.tuned[TUNE_FALL_LONGEST];
  float speed = r.velocity.Length(), was = r.lastSpeed;
  r.lastSpeed = speed;
  bool landing = !gripping && (down ? speed < rig.tuned[TUNE_FALL_LAND_SPEED]
                                    : speed < rig.tuned[TUNE_FALL_LAND_STILL] && feetBearing(rig, up) == 0);
  r.slow = !landing ? 0 : !down && speed > was ? r.slow : r.slow + dt;
  return r.slow > rig.tuned[TUNE_FALL_LAND_TIME];
}

/// What the falling `rig` does of itself at this step — neither hanging by its hands nor borne, nor
/// limp —, at `tone`, against a wall it goes over or not (`wall`), on its fall's `first` step or
/// not: its arms brace, guard or circle (`armsInFall`) and its legs carry it, keep the pose it stood
/// in or lie out (`legsInFall`) where no law of its own poses them — over a
/// wall, landing trained (law 16), far from the ground its arms circling (law 9) —, all of them
/// reading what is down from the one impact cast for its chest; a trained landing reads its ground
/// from it too (`ragdollRoll.cpp`). What bears it is read first (`legsBearing`) — its arms read
/// whether it is on its feet —, and its legs carry what its arms then leave them. Whether that
/// landing stood it again: its fall is over.
bool reactInFall(Rig &rig, float tone, bool wall, bool first, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  const FallReflexes &in = r.inFall;
  bool reacts = in.brace > 0 || guardOn(r, in.guard) > 0 || in.windmill > 0, trained = in.trained > 0;
  bool legs = tone > 0 && !wall && !trained;
  if (reacts || trained || legs) {
    const RagdollPartState &chest = rig.parts[r.chest];
    r.impactTime = impactOf(rig, chest.nowCentre, chest.speed, r.impact);
  }
  if (trained && landTrained(rig, dt, up)) return true;
  // Its hands down on what it strikes, read for its arms: what those its brace poses take of its
  // weight (`bracing`, `reachInFall`), its legs are left the rest.
  uint32_t hands = reacts && in.brace > 0 && r.impactTime >= 0 ? handsDown(rig, up) : 0;
  bool bearing = legs && !windmillTime(rig);
  uint8_t bears = bearing ? legsBearing(rig, first, up) : 0;
  float taken = reacts ? armsInFall(rig, tone, dt, up, hands) : 0.0f;
  if (bearing) legsInFall(rig, bears, taken, up);
  return false;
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
  Vec3 up = upward();
  bool first = r.time <= 0;
  beginFallStep(rig, tone, first);
  // On its knees it neither lands nor braces: it holds there, then falls on (`ragdollShot.cpp`);
  // gone limp there, nothing poses it — from the very step its time there runs out, which `kneel`
  // tells (`Shot::limp`): what the page asks of its head and hands lets go with its muscles.
  if (kneel(rig, dt)) {
    if (!limp && !r.shot.limp) poseFalling(rig, dt);
    return;
  }
  // Limp, nothing poses its arms, but a hand that feels its load (`grip.load`) feels its grip all
  // the same (`gripGives`): it gives as its strength goes — a body knocked out lets go of what it
  // held —; as made, one feels none, nor the page's strength, and holds on.
  for (int s = 0; limp && rig.tuned[TUNE_GRIP_LOAD] > 0 && s < 2; ++s)
    if (r.targets.grip[s]) gripGives(rig, s, dt);
  // What hangs by its hands (`hangs`) — not what it carries in them, which falls with it —, or is
  // borne off its feet by a pull (`Acts::borne`), has not landed, and neither braces nor circles its
  // free arm.
  bool gripping = ((r.targets.grip[0] || r.targets.grip[1]) && hangs(rig)) || r.acts.borne;
  if (hasLanded(rig, gripping, up, dt)) return beginLying(rig);
  bool wall = overWall(rig, dt);
  if (!gripping && !limp && reactInFall(rig, tone, wall, first, dt, up)) return;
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
  // the hit, by the guard's weight (`armToward`): a hand's own speed, no jump of its aim; its
  // shoulder toward a brace's muscle (`fall.braceArm`).
  float weight = smooth(r.guard) * strength, shoulder = 1 + (rig.tuned[TUNE_FALL_BRACE_ARM] - 1) * weight;
  Vec3 right = rightAs(rig, Pose::Aimed);
  const RagdollPartState &head = rig.parts[r.head];
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    // A hand that aims, or is not free (`handFree`) — cuffed, welded to what it carries —, keeps to it.
    if ((r.targets.aims & handBit(s)) || !handFree(rig, s)) continue;
    float side = signOf(s);
    Vec3 beside = guardOf(rig, head, aimedAt(head, head.centre), r.hitFrom, right, side);
    armToward(rig, arm, beside, right * side - r.hitFrom, weight, Pose::Aimed, 1.0f);
    tone(rig.parts[arm.upper], shoulder);
  }
  dropChin(rig, weight);
}

}  // namespace trillion

/// Casts through the scene since the module started: a diagnostic count.
extern "C" uint32_t jolt_scene_cast_visits() { return trillion::sceneCasts; }
