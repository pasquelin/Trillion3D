// A trained landing (`ragdollReflexes.h`, control law 16): falling with `roll.skill` over 0, the
// body reads from its chest's predicted impact how it will take the ground, comes down feet first,
// stands again on legs that give no harder than a person's push, or rolls out of it over a
// shoulder and comes up; past what a roll takes, it meets the ground with its arms and legs and
// rolls with the impact, down. Its muscles alone turn it: the roll is its momentum over its own
// round back.
#include "ragdollArms.h"
#include "ragdollStep.h"

using namespace JPH;

namespace trillion {

namespace {

/// How far round a roll's trunk turns along it before it may come up, radians: half a turn, over
/// its back.
constexpr float OVER = JPH_PI;

/// How a trained `rig` takes the ground landing at `down` m/s down and `along` m/s along it under a
/// pull of `pull`, upright enough for its legs to take it or not (`feet`): on its feet while its legs
/// stop it within `roll.absorb` (`legsPush`) and it runs slower than `roll.run`; rolling out of it
/// within `roll.up`; else its arms and legs together — `absorb` and `up` that share `roll.skill` of
/// a trained person's.
Take takeOf(const Rig &rig, float down, float along, float pull, bool feet) {
  float skill = rig.tuned[TUNE_ROLL_SKILL];
  if (feet && down * down <= 2 * legsPush(rig, pull) * rig.tuned[TUNE_ROLL_ABSORB] * skill && along <= rig.tuned[TUNE_ROLL_RUN])
    return Take::Feet;
  return down * down + along * along <= Square(rig.tuned[TUNE_ROLL_UP] * skill) ? Take::Roll : Take::Spread;
}

}  // namespace

float uprightOf(const Rig &rig, Vec3 up) { return trunkLine(rig, Pose::Loose).NormalizedOr(up).Dot(up); }

namespace {

/// How far `rig`'s legs coming down to land turn back at its hips, radians: the angle, over its
/// leg's length, by which its ankles stand ahead of its centre of mass along its front across `up`.
/// Turned back so, its soles come down under it, and the ground's stop passes through its centre:
/// stopped a step ahead of it, a body dropped moving on was turned over backward off its own legs.
float underCentre(const Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  Vec3 front = flat(frontAs(rig, Pose::Loose), up).NormalizedOr(Vec3::sZero()), ankles = Vec3::sZero();
  for (const Leg &leg : r.legs) ankles += ankleNow(rig, leg);
  return std::atan2((0.5f * ankles - r.own).Dot(front), legLength(r));
}

/// In the air, under a pull of `pull`: how `rig` will take the ground, read from its chest's impact
/// — the drop its feet still have over it and its speed now —; `roll.ready` before its soles
/// touch, or its chest's impact were it sooner, its legs come down under it — its soles under its
/// centre of mass (`underCentre`), its knees bent as its stance's, however it takes the ground —,
/// at the page's muscle as strongly as it reacts (`FallReflexes::trained`) — and spread, its chin
/// is tucked (`curl.neck`).
void readTake(Rig &rig, Vec3 up, float pull) {
  Reflexes &r = rig.reflexes;
  Landing &l = r.landing;
  l.ready = false;
  if (r.impactTime < 0) return;
  float drop = std::max(0.0f, (rig.parts[r.chest].nowCentre - r.impact).Dot(up) - r.chestHeight);
  float down = std::max(0.0f, -r.velocity.Dot(up)), landing = std::sqrt(down * down + 2 * pull * drop);
  l.take = takeOf(rig, landing, flat(r.velocity, up).Length(), pull, true);
  // Ready `roll.ready` before it meets the ground: its soles' touch — that drop fallen from its
  // speed now —, or its chest's impact were it sooner. Read off the chest alone, an upright fall's
  // legs came down 0.05 s before its soles touched, its chest still 0.25 s from the ground.
  float touch = pull > 0 ? (landing - down) / pull : r.impactTime;
  l.ready = std::min(touch, r.impactTime) < rig.tuned[TUNE_ROLL_READY];
  if (!l.ready) return;
  float muscle = r.inFall.trained;
  // Its knees come down bent as its stance stands on them (`balance.legReach`: 2·acos of it, some
  // 23°), its hips by half as much less the turn that lays its soles under its centre: on straight
  // knees the ground stops the whole body at once — a 0.9 m drop at 13.7 g in a step; a roll's at
  // 27 g, thrown back up off its soles —, bent, they give against their muscles from the first
  // touch, however it takes the ground.
  float knee = 2 * std::acos(rig.tuned[TUNE_BALANCE_LEG_REACH]), lean = underCentre(rig, up);
  for (const Leg &leg : r.legs) {
    if (!rig.parts[leg.thigh].torn && !rig.parts[leg.calf].torn) foldLeg(rig, leg, 0.5f * knee - lean, knee);
    toneLeg(rig, leg, muscle);
  }
  if (l.take == Take::Spread) bowHead(rig, rig.tuned[TUNE_CURL_NECK], muscle);
}

/// Touched down: the way along the ground `rig` rolls — its way across it, its front slower than
/// `roll.way` — and the side of the shoulder it rolls over: the side that way leans to, its right
/// straight ahead.
void beginRoll(Rig &rig, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Landing &l = r.landing;
  Vec3 along = flat(r.velocity, up), front = flat(frontAs(rig, Pose::Loose), up);
  l.way = along.Length() > rig.tuned[TUNE_ROLL_WAY] ? along.Normalized() : front.NormalizedOr(up.GetNormalizedPerpendicular());
  l.side = rightNow(rig).Dot(l.way) < 0 ? -1.0f : 1.0f;
  l.roll = l.turned = 0;
}

/// Rolling, a step of `dt` on: how far round its trunk has turned along the roll counted; curled
/// (`act('curl')`'s fold, its chin to its chest) as strongly as it reacts (`FallReflexes::
/// trained`), its trunk turned `roll.twist` about its length (`bendTrunk`), the shoulder of its
/// side forward.
void rollOn(Rig &rig, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Landing &l = r.landing;
  l.roll += dt;
  l.turned += rig.parts[r.chest].spin.Dot(up.Cross(l.way)) * dt;
  curlUp(rig, 0, r.inFall.trained);
  bendTrunk(rig, trunkLine(rig, Pose::Loose).NormalizedOr(up), l.side * rig.tuned[TUNE_ROLL_TWIST]);
}

/// How far `rig`'s pelvis stands under where its stance would hold it standing, along `up`: the
/// animation's pelvis over its lowest sole, less its own over its lowest sole now.
float underStance(const Rig &rig, Vec3 up) {
  const RagdollPartState &pelvis = rig.parts[rig.reflexes.pelvis];
  float stands = clipAt(pelvis, pelvis.centre).Dot(up) - clipFeetHeight(rig, up);
  return std::max(0.0f, stands - (pelvis.nowCentre.Dot(up) - feetHeight(rig, up)));
}

/// Rolling, a step of `dt` on, a sole `near` the ground or not: out of it — its trunk round past
/// half a turn along the roll and within `balance.upright` of upright again, a sole near the
/// ground, landed within `roll.up` — it stands up from where its pelvis is: whether it did. Past
/// `roll.time` it rolls no more, and lies as any fall does.
bool rolling(Rig &rig, bool near, float dt, Vec3 up) {
  Landing &l = rig.reflexes.landing;
  if (l.take != Take::None && l.roll > rig.tuned[TUNE_ROLL_TIME]) l.take = Take::None;
  if (l.take == Take::None) return false;
  if (l.take == Take::Roll && l.turned > OVER && near && uprightOf(rig, up) >= rig.tuned[TUNE_BALANCE_UPRIGHT]) {
    standUp(rig, dt, up);
    return true;
  }
  rollOn(rig, dt, up);
  return false;
}

/// The turn that brings the animation's trunk — from its pelvis's centre to its chest's — onto
/// `rig`'s as it stands now, its axis times its angle in the world: none with no chest apart.
Vec3 leanFromClip(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &pelvis = rig.parts[r.pelvis], &chest = rig.parts[r.chest];
  Vec3 now = nowAt(chest, chest.centre) - nowAt(pelvis, pelvis.centre);
  Vec3 clip = clipAt(chest, chest.centre) - clipAt(pelvis, pelvis.centre);
  if (now.IsNearZero(1e-8f) || clip.IsNearZero(1e-8f)) return Vec3::sZero();
  Vec3 from = clip.Normalized(), to = now.Normalized(), axis = from.Cross(to);
  return axis.NormalizedOr(Vec3::sZero()) * std::atan2(axis.Length(), from.Dot(to));
}

/// How long `rig`'s stance takes to rise out of a crouch `depth` deep, its legs' push past its
/// weight `push` m/s²: no faster than that push lifts it — the smooth rise's steepest pull,
/// 6·depth / T², within it —, over `roll.rise` at least, as out of a roll; stood up from its pose
/// (`Landing::posed`), over `rise.pace` at least, one move of a rise. None lifting it, its crouch
/// never rises.
float riseTime(const Rig &rig, float depth, float push) {
  float least = rig.reflexes.landing.posed ? rig.tuned[TUNE_RISE_PACE] : rig.tuned[TUNE_ROLL_RISE];
  return std::max(least, std::sqrt(6 * depth / push));
}

}  // namespace

void standUp(Rig &rig, float dt, Vec3 up, bool posed) {
  Reflexes &r = rig.reflexes;
  // Read before it is put on its feet anew: where its soles stand over the animation's, how far its
  // pelvis stands under its stance, and how fast it comes down; stood up from its pose, how its
  // trunk leans and which of its hands stand on the ground, how they lie.
  float level = feetHeight(rig, up) - clipFeetHeight(rig, up), low = underStance(rig, up);
  float speed = std::max(0.0f, -r.velocity.Dot(up));
  Vec3 lean = posed ? leanFromClip(rig) : Vec3::sZero(), hand[2] = {Vec3::sZero(), Vec3::sZero()};
  Quat lies[2] = {Quat::sIdentity(), Quat::sIdentity()};
  uint8_t hands = posed ? handsOnGround(rig, up, hand, lies) : uint8_t(0);
  resetReflexes(rig);
  r.level = level;
  followPose(rig, dt);
  beginLanding(r, speed, low);
  Landing &l = r.landing;
  l.posed = posed;
  l.lean = lean;
  l.hands = hands;
  for (int s = 0; s < 2; ++s) {
    l.hand[s] = hand[s];
    l.handTurn[s] = lies[s];
  }
}

float legsMost(const Rig &rig, float leg) {
  const Reflexes &r = rig.reflexes;
  // Its own weight's multiple, weakened, shared with all it bears.
  return rig.tuned[TUNE_ROLL_BRAKE] * strengthOf(rig) * leg * STANDARD_GRAVITY * (r.mass / std::max(r.loaded, 1e-3f));
}

float legsPush(const Rig &rig, float pull) {
  const Acts &a = rig.reflexes.acts;
  // Their whole push less the weight it bears here: none at all past where it holds no more.
  return std::max(0.0f, legsMost(rig, std::min(a.leg[0], a.leg[1])) - pull);
}

float landingCrouch(Rig &rig, float push, float dt) {
  Reflexes &r = rig.reflexes;
  Landing &l = r.landing;
  float stop = l.speed / push, t = l.risen;
  l.risen += dt;
  // Coming down at the speed it landed at, braked at its legs' strongest push: v·t − a·t²/2 — none
  // of it risen yet.
  l.left = 1;
  if (t < stop) return l.low + l.speed * t * (1 - 0.5f * t / stop);
  float depth = l.low + 0.5f * l.speed * stop;
  // Stood up on hands that still bear with its soles (`handsBear`), it holds its pose — as deep, as
  // leant — while they bear: its rise's clock waits, and starts at the step none bears.
  if (l.hands) {
    l.held = l.risen - stop;
    return depth;
  }
  // Then up from as deep as it came, over its rise's time (`riseTime`).
  float from = stop + l.held, rise = riseTime(rig, depth, push);
  if (t >= from + rise) {
    l.risen = -1;
    r.afoot &= uint8_t(~AFOOT_RISEN);
  }
  l.left = 1 - smooth((t - from) / rise);
  return depth * l.left;
}

float paceCrouch(Rig &rig, float asked, float pull, Vec3 up, float dt) {
  Reflexes &r = rig.reflexes;
  float left = r.crouched - asked;
  // As deep or deeper, or let up by its legs' own push (a hop's push off): as asked.
  if (left <= 0 || r.pushed.Dot(up) > 0) return r.crouched = asked;
  // Given back: up from where it stands no faster than its legs follow it on the ground — their
  // joints, springs of `muscle.frequency` damped `muscle.damping` of the critical, lag a rise of v
  // by 2·damping·v / ω, which stands its soles that far over the ground: within `body.touchGap`
  // they still touch it —, and slowed no harder than its weight stops it where it is asked,
  // √(2·pull·left): its soles bear it all the way up. There, it stands as asked.
  float lag = 2 * rig.tuned[TUNE_MUSCLE_DAMPING] / (2 * JPH_PI * rig.tuned[TUNE_MUSCLE_FREQUENCY]);
  float follow = rig.tuned[TUNE_BODY_TOUCH_GAP] / lag, atOnce = left / dt;
  float speed = std::min({follow, std::sqrt(2 * pull * left), atOnce});
  return r.crouched = speed < atOnce ? r.crouched - speed * dt : asked;
}

bool landTrained(Rig &rig, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Landing &l = r.landing;
  float pull = pullOn(rig);
  // Down on the ground its chest's impact was cast to — its lowest point within `body.touchGap` over
  // the height its impact was cast to, or under it, and a surface under it within the gap: a sole
  // hanging beside a wall, a table's edge, a ledge or a rise its chest's path meets higher up is in
  // the air —; none read while it is still far.
  bool near = r.impactTime >= 0 && soleOnGround(rig, up, r.impact.Dot(up) + rig.tuned[TUNE_BODY_TOUCH_GAP]);
  if (l.roll >= 0) return rolling(rig, near, dt, up);
  // Down — a sole near the ground after none was; spread, a hand on it (law 2) as well.
  bool spread = l.take == Take::Spread, touched = l.air && (near || (spread && (r.bits & RAGDOLL_STATUS_BRACED)));
  l.air = !near;
  if (!touched) {
    readTake(rig, up, pull);
    return false;
  }
  l.ready = false;
  // Slower than a drop its stance lands from (`fall.land`), it has landed no drop — but on what
  // gives under it (a bed), which it lands on and stands on however slowly it comes down.
  float down = std::max(0.0f, -r.velocity.Dot(up)), along = flat(r.velocity, up).Length();
  if (down * down < 2 * pull * rig.tuned[TUNE_FALL_LAND] && !soleOnGround(rig, up, std::numeric_limits<float>::infinity(), true)) {
    l.take = Take::None;
    return false;
  }
  // Feet first it takes the ground as it reads it now — on its feet only within `roll.upright` of
  // upright —; tilted past `balance.upright`, spread or not at all.
  float upright = uprightOf(rig, up);
  l.take = upright >= rig.tuned[TUNE_BALANCE_UPRIGHT] ? takeOf(rig, down, along, pull, upright >= std::cos(rig.tuned[TUNE_ROLL_UPRIGHT]))
           : spread                                    ? Take::Spread
                                                       : Take::None;
  if (l.take == Take::Feet) {
    // Asked to bounce on what gives under it, it rides it on its legs (`ragdollActs.h` law 16).
    if (ridesBed(rig, up)) return false;
    standUp(rig, dt, up);
    return true;
  }
  if (l.take != Take::None) beginRoll(rig, up);
  return false;
}

}  // namespace trillion
