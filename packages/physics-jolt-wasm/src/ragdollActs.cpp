// The acts of a ragdoll (`ragdollActs.h`, where each law is written): RAGDOLL_ACT taken, each act's
// level moved on, what the acts ask of the stance, the poses they add, and the forces they put on
// the parts. Word layouts: `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "ragdollArms.h"
#include "ragdollStep.h"
#include "words.h"

#include <Jolt/Physics/Body/BodyInterface.h>
#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Constraints/DistanceConstraint.h>

#include <array>

using namespace JPH;

namespace trillion {

namespace {

constexpr uint32_t bit(uint32_t act) { return 1u << act; }

/// The acts that only weigh on what the body does — its health, its tiredness, a limb it spares,
/// its hands kept out of its body, its parts' friction —: they shape no motion of their own
/// (`RAGDOLL_STATUS_ACTING`).
constexpr uint32_t QUIET = bit(ACT_HEALTH) | bit(ACT_FATIGUE) | bit(ACT_INJURED_ARM) | bit(ACT_INJURED_LEG) | bit(ACT_AVOID) | bit(ACT_FRICTION);
/// The acts that keep the body moving while they are on: its reflexes are not at rest.
constexpr uint32_t MOVING = bit(ACT_FORCE_LEAN) | bit(ACT_PEDAL) | bit(ACT_CIRCLE_ARMS) | bit(ACT_SHIVER) | bit(ACT_SPASM) |
                            bit(ACT_FLAIL) | bit(ACT_SWAY) | bit(ACT_FLINCH) | bit(ACT_DODGE) | bit(ACT_FORCE) | bit(ACT_YANK) |
                            bit(ACT_DRAG) | bit(ACT_LIFT) | bit(ACT_BLAST) | bit(ACT_STREAM) | bit(ACT_RECOIL) | bit(ACT_AFLOAT) |
                            bit(ACT_STRIKE);
/// The pulls, each with a rope — and one more for its part's twin.
constexpr uint32_t PULLS = bit(ACT_YANK) | bit(ACT_DRAG) | bit(ACT_LIFT);

/// A rope along a way ends this far off, metres; its spring, Hz, critically damped, as the whole
/// body's mass on it has it — whatever part it is tied to —: soft enough to be solved with the
/// body's joints, a hanging body sagging some 7 mm on it. The share of its most pull below it
/// over which the reel slows to a stop.
constexpr float ROPE_FAR = 100.0f, ROPE_HZ = 6.0f, ROPE_EASE = 0.25f;
/// The fastest a rolling body's trunk is brought to its rate, rad/s².
constexpr float ROLL_ACCEL = 20.0f;
/// The circling and the beating arms' muscle, multiples of the page's (`ragdollWindmill.cpp`'s).
constexpr float CIRCLE_ARM = 2.0f, CIRCLE_ELBOW = 1.5f;
/// How far a curled or floating hand is held from its shoulder, a share of the arm; how far before
/// a part's surface a beating hand lands, metres.
constexpr float FLOAT_REACH = 0.7f, BEAT_OFF = 0.04f;
/// The share of its muscle a blast takes at once, gathered over its stun.
constexpr float STUN = 0.8f;
/// The farthest a kick draws an aiming wrist back, a share of the arm.
constexpr float KICK_FAR = 0.4f;

/// How long an act that ends by itself lasts, seconds; 0 for one held until it is let go of.
float lastOf(const Rig &rig, uint32_t act) {
  switch (act) {
    case ACT_FLINCH: return std::max(rig.tuned[TUNE_FLINCH_TIME], 1e-3f);
    case ACT_DODGE: return std::max(rig.tuned[TUNE_DODGE_TIME], 1e-3f);
    case ACT_YANK: return std::max(rig.tuned[TUNE_PULL_TIME], 1e-3f);
    case ACT_BLAST: return std::max(rig.tuned[TUNE_BLAST_STUN], 1e-3f);
    case ACT_RECOIL: return std::max(rig.tuned[TUNE_RECOIL_TIME], 1e-3f);
    case ACT_STRIKE: return std::max(rig.tuned[TUNE_STRIKE_TIME], 1e-3f);
    default: return 0;
  }
}

/// How much of act `kind` is on now: its weight as far as it has come, 0 for one not asked.
float shareOf(const Acts &a, uint32_t kind) {
  const Act &act = a.all[kind];
  return a.live & bit(kind) ? smooth(act.level) * act.weight : 0.0f;
}

/// Whether `act` is asked of side `s` (0 the left, 1 the right): of both with neither named.
bool sided(const Act &act, int s) {
  uint32_t named = act.flags & (ACT_FLAG_LEFT | ACT_FLAG_RIGHT);
  return !named || (named & (s ? ACT_FLAG_RIGHT : ACT_FLAG_LEFT)) != 0;
}

/// Whether `act` is about a point — its own, or its body's — rather than a way.
bool pointed(const Act &act) { return (act.flags & ACT_FLAG_POINT) != 0 || !act.body.IsInvalid(); }

/// The point `act` is about, in the world: `at` in its body's frame, else `at` itself; false once
/// its body has left the world.
bool pointOf(const Act &act, Vec3 &point) {
  point = act.at;
  if (act.body.IsInvalid()) return true;
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), act.body);
  if (!lock.Succeeded()) return false;
  point = Vec3(lock.GetBody().GetPosition()) + lock.GetBody().GetRotation() * act.at;
  return true;
}

/// The way from `from` to what `act` is about, its length 1: to its point, else along its own way;
/// none with nothing there.
Vec3 toward(const Act &act, Vec3 from) {
  Vec3 point;
  if (!pointed(act)) return act.at.NormalizedOr(Vec3::sZero());
  return pointOf(act, point) ? (point - from).NormalizedOr(Vec3::sZero()) : Vec3::sZero();
}

/// A number from 0 to 1 of `n`, the same for the same `n` (Wang's hash).
float chance(uint32_t n) {
  n = (n ^ 61u) ^ (n >> 16);
  n *= 9u;
  n ^= n >> 4;
  n *= 0x27d4eb2du;
  n ^= n >> 15;
  return float(n >> 8) * (1.0f / 16777216.0f);
}

/// The front the body faces across `up` as the animation turns its pelvis.
Vec3 frontOf(const Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  return flat(rig.parts[r.pelvis].atTurn * r.front, up).NormalizedOr(up.GetNormalizedPerpendicular());
}

/// A way of `act`'s own across `up`: a new one each `period`, the ragdoll's and the turn's own,
/// eased from the one before the shorter way round.
Vec3 ownWay(const Rig &rig, const Act &act, Vec3 up, float period) {
  float turns = act.time / std::max(period, 1e-3f);
  uint32_t n = uint32_t(turns);
  auto angle = [&](uint32_t k) { return 2 * JPH_PI * chance(rig.id * 7919u + k); };
  float from = angle(n), to = from + std::remainder(angle(n + 1) - from, 2 * JPH_PI);
  float at = from + (to - from) * smooth(turns - float(n));
  Vec3 front = frontOf(rig, up);
  return front * std::cos(at) + front.Cross(up) * std::sin(at);
}

/// The way `act` goes across `up` from `from`: its own (`ACT_FLAG_RANDOM`), else toward what it is
/// about.
Vec3 wayOf(const Rig &rig, const Act &act, Vec3 from, Vec3 up) {
  if (act.flags & ACT_FLAG_RANDOM) return ownWay(rig, act, up, rig.tuned[TUNE_LEAN_PERIOD]);
  return flat(toward(act, from), up).NormalizedOr(Vec3::sZero());
}

/// The body's right in the frame of `part`'s parent, as the animation poses them: the axis a
/// spine, a hip or a knee folds about.
Vec3 foldAxis(const Rig &rig, const RagdollPartState &part) {
  const Reflexes &r = rig.reflexes;
  Vec3 right = rig.parts[r.pelvis].atTurn * r.right;
  return (rig.parts[part.parent].atTurn.Conjugated() * right).NormalizedOr(Vec3::sAxisX());
}

/// Folds `part`'s motor target by `angle` about the body's right: a hip folds its thigh forward
/// by a positive angle, a spine, a neck and a knee fold forward by a negative one.
void fold(Rig &rig, RagdollPartState &part, float angle) {
  part.local = (Quat::sRotation(foldAxis(rig, part), angle) * part.local).Normalized();
}

/// `part`'s motor target as the animation poses it on its parent: what a fold starts from, whatever
/// the phase left there.
void rebase(const Rig &rig, RagdollPartState &part) {
  part.local = (rig.parts[part.parent].atTurn.Conjugated() * part.atTurn).Normalized();
}

/// Raises `part`'s muscle to at least `tone` of the page's.
void tone(RagdollPartState &part, float tone) { part.driveMuscle = std::max(part.driveMuscle, part.muscle * tone); }

/// Scales the gravity on every part of `rig` by `share`.
void weigh(Rig &rig, float share) {
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (const BodyID &id : rig.ragdoll->GetBodyIDs()) bodies.SetGravityFactor(id, share);
}

/// Scales every part's friction by `scale`, from what it was made with.
void rub(Rig &rig, float scale) {
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i)
    bodies.SetFriction(rig.ragdoll->GetBodyID(int(i)), rig.settings->mParts[i].mFriction * scale);
}

/// Keeps every part of `rig` awake through this step: what trembles or beats does not sleep.
void stayAwake(Rig &rig) {
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  const Array<BodyID> &ids = rig.ragdoll->GetBodyIDs();
  if (rig.asleep) bodies.ActivateBodies(ids.data(), int(ids.size()));
  for (const BodyID &id : ids) bodies.ResetSleepTimer(id);
}

/// Whether part `i` is a trunk's: the pelvis, a spine's, the chest.
bool ofTrunk(const RagdollPartState &part) {
  return part.role == ROLE_PELVIS || part.role == ROLE_SPINE || part.role == ROLE_CHEST;
}

/// Pushes `rig`'s trunk by `force`, N, shared by its simulated parts as they weigh.
void pushTrunk(Rig &rig, Vec3 force) {
  float mass = 0;
  for (const RagdollPartState &part : rig.parts)
    if (ofTrunk(part) && !part.driveKinematic) mass += part.mass;
  if (mass <= 0) return;
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i)
    if (const RagdollPartState &part = rig.parts[i]; ofTrunk(part) && !part.driveKinematic)
      bodies.AddForce(rig.ragdoll->GetBodyID(int(i)), force * (part.mass / mass));
}

/// A blast's push on each part of `rig`, away from its point with `blast.lift` of it up, weaker
/// the farther, and every muscle gone.
void blastParts(Rig &rig, const Act &act, Vec3 up) {
  Vec3 point;
  if (!pointOf(act, point)) return;
  float reach = std::max(rig.tuned[TUNE_BLAST_REACH], 1e-3f), lift = rig.tuned[TUNE_BLAST_LIFT];
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    if (part.driveKinematic) continue;
    Vec3 off = part.nowCentre - point;
    Vec3 way = (off.NormalizedOr(up) + up * lift).NormalizedOr(up);
    float speed = act.value * act.weight / (1 + Square(off.Length() / reach));
    bodies.AddImpulse(rig.ragdoll->GetBodyID(int(i)), way * (speed * part.mass));
    part.yield = std::max(part.yield, act.weight);
  }
}

/// The kick of what `rig`'s hands fire: on each hand asked — with none named, each that holds a
/// weapon, else the right —, back along its weapon's line of fire at the muzzle, else its hand's
/// own line at its tip, `recoil.climb` of it up, the arm giving. How far it draws each hand's
/// aiming wrist back at its most is kept (`Act::kept`): `recoil.give` of half the way the kick
/// would carry the arm and what it holds, alone, over `recoil.time`, `KICK_FAR` of the arm at most.
void kick(Rig &rig, Act &act, Vec3 up) {
  Reflexes &r = rig.reflexes;
  const Targets &t = r.targets;
  bool named = (act.flags & (ACT_FLAG_LEFT | ACT_FLAG_RIGHT)) != 0;
  bool armed = !t.weapons[0].body.IsInvalid() || !t.weapons[1].body.IsInvalid();
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  float push = act.value * act.weight * r.mass, give = rig.tuned[TUNE_RECOIL_GIVE];
  float drawn[2] = {0, 0};
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s];
    const Weapon &weapon = t.weapons[s];
    if (arm.lower < 0 || (named ? !sided(act, s) : armed ? weapon.body.IsInvalid() : s == 0)) continue;
    const RagdollPartState &hand = rig.parts[endOf(arm)];
    BodyID struck = rig.ragdoll->GetBodyID(endOf(arm));
    Vec3 from = nowAt(hand, hand.tip), line = (from - nowAt(hand, hand.joint)).NormalizedOr(up);
    float kicked = 0;
    if (!weapon.body.IsInvalid()) {
      BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), weapon.body);
      if (lock.Succeeded() && lock.GetBody().IsDynamic()) {
        struck = weapon.body;
        line = lock.GetBody().GetRotation() * weapon.direction;
        from = Vec3(lock.GetBody().GetPosition()) + lock.GetBody().GetRotation() * weapon.muzzle;
        float inverse = lock.GetBody().GetMotionProperties()->GetInverseMass();
        if (inverse > 0) kicked = 1 / inverse;
      }
    }
    if (rig.parts[endOf(arm)].driveKinematic) continue;
    bodies.AddImpulse(struck, (up * rig.tuned[TUNE_RECOIL_CLIMB] - line) * push, RVec3(from));
    for (int i : {arm.upper, arm.lower, arm.hand}) {
      if (i < 0) continue;
      rig.parts[i].yield = std::max(rig.parts[i].yield, give * act.weight);
      kicked += rig.parts[i].mass;
    }
    drawn[s] = std::min(give * push / kicked * 0.5f * lastOf(rig, ACT_RECOIL), KICK_FAR * (arm.upperLength + arm.lowerLength));
  }
  act.kept = Vec3(drawn[0], drawn[1], 0);
}

/// The part `act` is on: the one asked, else the chest.
int partOf(const Rig &rig, const Act &act) { return act.part >= 0 ? act.part : rig.reflexes.chest; }

/// The part of the other side that is part `on`'s twin — the same link of its other arm or leg —;
/// -1 for a part that has none.
int twinOf(const Rig &rig, int on) {
  const Reflexes &r = rig.reflexes;
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = r.arms[s], &other = r.arms[1 - s];
    if (on == arm.upper) return other.upper;
    if (on == arm.lower) return other.lower;
    if (on == arm.hand) return other.hand;
    const Leg &leg = r.legs[s], &across = r.legs[1 - s];
    if (on == leg.thigh) return across.thigh;
    if (on == leg.calf) return across.calf;
    if (on == leg.foot) return across.foot;
  }
  return -1;
}

/// The parts `act` is on: the one asked (`partOf`) and, asked with its twin (`ACT_FLAG_TWIN`), the
/// same part of the other side; -1 for none.
std::array<int, 2> partsOf(const Rig &rig, const Act &act) {
  int on = partOf(rig, act);
  return {on, act.flags & ACT_FLAG_TWIN ? twinOf(rig, on) : -1};
}

/// The first rope of pull `kind`: its part's, its twin's the next.
int ropeOf(uint32_t kind) { return kind == ACT_YANK ? 0 : kind == ACT_DRAG ? 2 : 4; }

/// Takes rope `n` out.
void dropRope(Acts &a, int n) {
  if (!a.rope[n]) return;
  world().system->RemoveConstraint(a.rope[n]);
  a.rope[n] = nullptr;
}

/// Takes the ropes of pull `kind` out.
void dropRopes(Acts &a, uint32_t kind) {
  dropRope(a, ropeOf(kind));
  dropRope(a, ropeOf(kind) + 1);
}

/// Where a rope on part `on` is tied, in the world: where one is put on a limb — the wrist of a
/// hand or a forearm, the ankle of a foot or a calf —, else the part's centre.
Vec3 tieOf(const Rig &rig, int on) {
  const Reflexes &r = rig.reflexes;
  for (const Arm &arm : r.arms)
    if (arm.lower >= 0 && (on == arm.lower || on == arm.hand)) return nowAt(rig.parts[arm.lower], rig.parts[arm.lower].tip);
  for (const Leg &leg : r.legs)
    if (leg.calf >= 0 && (on == leg.calf || on == leg.foot)) return ankleNow(rig, leg);
  return rig.parts[on].nowCentre;
}

/// Reels the ropes of pull `kind` in by a step of `dt` — its part's, and its twin's when asked —:
/// each made, from where it is tied on its part (`tieOf`), to the act's point — far along its way;
/// a lift with neither, `pull.lift` above —, then shortened at its speed while it bears less than its most
/// (`pull.force`), slowing to a stop as it nears it.
void reel(Rig &rig, uint32_t kind, const Act &act, float w, float dt) {
  Reflexes &r = rig.reflexes;
  Acts &a = r.acts;
  std::array<int, 2> parts = partsOf(rig, act);
  for (int k = 0; k < 2; ++k) {
    int n = ropeOf(kind) + k, on = parts[k];
    if (on < 0 || rig.parts[on].driveKinematic || w <= 0 || !(act.flags & ACT_FLAG_ON)) {
      dropRope(a, n);
      continue;
    }
    BodyID id = rig.ragdoll->GetBodyID(on);
    if (!a.rope[n]) {
      // With neither a point nor a way, a lift goes up by `pull.lift`; another pull has no rope.
      Vec3 tie = tieOf(rig, on), way = act.at.NormalizedOr(Vec3::sZero()), end = tie + way * ROPE_FAR;
      if (kind == ACT_LIFT && way.IsNearZero()) end = tie + upward() * rig.tuned[TUNE_PULL_LIFT];
      Body *body = world().system->GetBodyLockInterfaceNoLock().TryGetBody(id);
      if (!body || (pointed(act) ? !pointOf(act, end) : end == tie)) continue;
      DistanceConstraintSettings settings;
      settings.mSpace = EConstraintSpace::WorldSpace;
      settings.mPoint1 = RVec3(end);
      settings.mPoint2 = RVec3(tie);
      settings.mMinDistance = 0;
      settings.mMaxDistance = a.ropeLength[n] = (end - tie).Length();
      // Its spring is the whole body's on it: sized by the part it is tied to — a hand, a few
      // hundred grams —, a hanging body would stretch it by half a metre.
      float rate = 2 * JPH_PI * ROPE_HZ;
      settings.mLimitsSpringSettings = SpringSettings(ESpringMode::StiffnessAndDamping, r.mass * rate * rate, 2 * r.mass * rate);
      settings.mConstraintPriority = HOLD_PRIORITY;
      a.rope[n] = settings.Create(Body::sFixedToWorld, *body);
      world().system->AddConstraint(a.rope[n]);
    }
    auto &rope = static_cast<DistanceConstraint &>(*a.rope[n]);
    float most = rig.tuned[TUNE_PULL_FORCE] * w * r.mass * STANDARD_GRAVITY;
    float bore = std::abs(rope.GetTotalLambdaPosition()) / dt;
    float pace = most > 0 ? Clamp((most - bore) / (ROPE_EASE * most), 0.0f, 1.0f) : 0.0f;
    a.ropeLength[n] = std::max(0.0f, a.ropeLength[n] - act.value * pace * dt);
    rope.SetDistance(0, a.ropeLength[n]);
    world().system->GetBodyInterfaceNoLock().ActivateBody(id);
  }
}

/// What a fluid of `density`, kg/m³, going `past` `part` pushes it by, N: as its side's area and
/// the square of that speed, no more in a step of `dt` than brings it to the fluid's own.
Vec3 fluidOn(const RagdollPartState &part, Vec3 past, float density, float dt) {
  float area = 2 * part.radius * ((part.endA - part.endB).Length() + 2 * part.radius);
  return past * std::min(0.5f * density * area * past.Length(), part.mass / dt);
}

/// A stream's push on each part of `rig` (`fluidOn`); returns the whole of it, N.
Vec3 streamOn(Rig &rig, const Act &act, float w, float dt) {
  Vec3 stream = act.at.NormalizedOr(Vec3::sZero()) * act.value, all = Vec3::sZero();
  float density = rig.tuned[TUNE_STREAM_DENSITY] * w;
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    if (part.driveKinematic) continue;
    Vec3 force = fluidOn(part, stream - part.speed, density, dt);
    bodies.AddForce(rig.ragdoll->GetBodyID(int(i)), force);
    all += force;
  }
  return all;
}

/// The share of `part` under a surface `level` high along `up`: of its capsule's height there.
float under(const RagdollPartState &part, float level, Vec3 up) {
  float a = nowAt(part, part.endA).Dot(up), b = nowAt(part, part.endB).Dot(up);
  float low = std::min(a, b) - part.radius, high = std::max(a, b) + part.radius;
  return Clamp((level - low) / std::max(high - low, 1e-4f), 0.0f, 1.0f);
}

/// The share of `rig`'s mass under the water `act` names — the surface through its point, level
/// across `up` —; none once what bears that point has left the world.
float sunk(const Rig &rig, const Act &act, Vec3 up) {
  Vec3 point;
  if (!pointOf(act, point)) return 0;
  float level = point.Dot(up), mass = 0;
  for (const RagdollPartState &part : rig.parts) mass += part.mass * under(part, level, up);
  return mass / rig.reflexes.mass;
}

/// Water's lift and drag on each part of `rig`, by the share of it under the surface (`under`):
/// borne up by `act.value` of its weight as gravity weighs on it — the water it displaces over its
/// own mass —, and slowed as still water of `water.density` slows what moves through it
/// (`fluidOn`); returns the whole of it, N.
Vec3 waterOn(Rig &rig, const Act &act, float w, float dt) {
  Vec3 point, up = upward(), all = Vec3::sZero();
  if (!pointOf(act, point)) return all;
  float level = point.Dot(up), density = rig.tuned[TUNE_WATER_DENSITY] * w;
  float lift = act.value * w * rig.reflexes.acts.weigh * world().system->GetGravity().Length();
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    float share = part.driveKinematic ? 0.0f : under(part, level, up);
    if (share <= 0) continue;
    Vec3 force = up * (lift * part.mass * share) + fluidOn(part, -part.speed, density * share, dt);
    bodies.AddForce(rig.ragdoll->GetBodyID(int(i)), force);
    all += force;
  }
  return all;
}

/// Gives every simulated part of `rig` but its planted soles the change of speed `change`: what
/// its legs throw it by, its feet where they stand.
void throwBody(Rig &rig, Vec3 change) {
  const Reflexes &r = rig.reflexes;
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    bool sole = part.leg >= 0 && r.legs[part.leg].planted && int(i) == soleOf(r.legs[part.leg]);
    if (!sole && !part.driveKinematic) bodies.AddLinearVelocity(rig.ragdoll->GetBodyID(int(i)), change);
  }
}

/// Rolls a lying `rig` about its trunk's length toward `rate`, rad/s, over a step of `dt`.
void rollOver(Rig &rig, float rate, float dt) {
  const Reflexes &r = rig.reflexes;
  Vec3 axis = (rig.parts[r.chest].nowCentre - rig.parts[r.pelvis].nowCentre).NormalizedOr(Vec3::sZero());
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    if (!ofTrunk(part) || part.driveKinematic) continue;
    float lacks = Clamp(rate - part.spin.Dot(axis), -ROLL_ACCEL * dt, ROLL_ACCEL * dt);
    bodies.SetAngularVelocity(rig.ragdoll->GetBodyID(int(i)), part.spin + axis * lacks);
  }
}

/// What act `kind` asks of this step (`Acts`' asks, `Reflexes::crouch` and `fold`), and what it
/// does once as it starts.
void ask(Rig &rig, uint32_t kind, Act &act, Vec3 up, float dt) {
  Reflexes &r = rig.reflexes;
  Acts &a = r.acts;
  float w = smooth(act.level) * act.weight;
  bool on = (act.flags & ACT_FLAG_ON) != 0, starts = on && act.time == 0;
  const RagdollPartState &chest = rig.parts[r.chest];
  switch (kind) {
    case ACT_LEAN:
    case ACT_HIPS_LEAN:
    case ACT_FORCE_LEAN: {
      act.kept = wayOf(rig, act, r.own, up);
      a.drawn = a.drawn || kind == ACT_FORCE_LEAN;
      if (kind == ACT_FORCE_LEAN) break;
      a.lean += act.kept * (rig.tuned[TUNE_LEAN_REACH] * w);
      a.bend += up.Cross(act.kept) * (rig.tuned[TUNE_LEAN_BEND] * w * (kind == ACT_LEAN ? 1.0f : -1.0f));
      break;
    }
    case ACT_PEDAL:
    case ACT_CIRCLE_ARMS: {
      // Its turn so far, moved on at its rate now: a rate changed turns on from where it is.
      float rate = rig.tuned[kind == ACT_PEDAL ? TUNE_PEDAL_RATE : TUNE_CIRCLE_RATE] * act.value;
      act.kept = Vec3(starts ? 0.0f : std::remainder(act.kept.GetX() + rate * dt, 2 * JPH_PI), 0, 0);
      break;
    }
    case ACT_CROUCH:
      r.crouch += rig.tuned[TUNE_CROUCH_DEPTH] * w;
      r.fold += rig.tuned[TUNE_CROUCH_FOLD] * w;
      break;
    case ACT_CURL:
    case ACT_SPASM:
      // Curled up or seized, it stands no more: it lets itself down where it is.
      if (on && r.phase == Phase::Standing) loseBalance(rig);
      break;
    case ACT_FLAIL:
      act.kept = ownWay(rig, act, up, rig.tuned[TUNE_LEAN_PERIOD]);
      a.drawn = true;
      break;
    case ACT_SWAY: {
      float turn = 2 * JPH_PI * act.time / rig.tuned[TUNE_SWAY_PERIOD];
      Vec3 front = frontOf(rig, up);
      a.lean += (front * std::sin(turn) + front.Cross(up) * std::sin(0.62f * turn + 1.3f)) * (rig.tuned[TUNE_SWAY_REACH] * w);
      a.slow *= 1 + (rig.tuned[TUNE_SWAY_SLOW] - 1) * w;
      a.arm[0] *= 1 - rig.tuned[TUNE_SWAY_SLACK] * w;
      a.arm[1] *= 1 - rig.tuned[TUNE_SWAY_SLACK] * w;
      break;
    }
    case ACT_FLINCH:
    case ACT_GUARD:
    case ACT_DODGE:
    case ACT_BLAST: {
      // Its guard goes up toward what comes; it bends away from it and ducks — a guard held bends
      // and ducks none. A dodge's way is where it goes.
      bool dodge = kind == ACT_DODGE;
      Vec3 from = toward(act, r.head >= 0 ? rig.parts[r.head].nowCentre : chest.nowCentre);
      Vec3 away = flat(from, up).NormalizedOr(Vec3::sZero()) * (dodge ? 1.0f : -1.0f);
      if (kind == ACT_BLAST) {
        if (starts) blastParts(rig, act, up);
        a.strength *= 1 - STUN * act.weight * act.level;
      }
      if (!dodge) {
        a.guard = std::max(a.guard, w);
        r.hitFrom = from;
        if (r.headHit <= HEAD_HIT_TIME) r.headHit = std::max(r.headHit, 2 * dt);
      }
      if (kind == ACT_BLAST || kind == ACT_GUARD) break;
      a.bend += up.Cross(away) * (rig.tuned[dodge ? TUNE_DODGE_BEND : TUNE_FLINCH_BEND] * w);
      r.crouch += rig.tuned[dodge ? TUNE_DODGE_DUCK : TUNE_FLINCH_DUCK] * w;
      float push = std::max(rig.tuned[TUNE_DODGE_PUSH], dt);
      if (dodge && on && act.time < push && r.phase == Phase::Standing)
        throwBody(rig, away * (rig.tuned[TUNE_DODGE_SPEED] * act.weight * dt / push));
      break;
    }
    // What pushes or draws it for as long as it is held: its steps follow, however many.
    case ACT_FORCE:
    case ACT_STREAM:
    case ACT_DRAG: a.drawn = true; break;
    case ACT_LIFT: a.borne = true; break;
    case ACT_WEIGHTLESS:
      a.weigh = 1 - w;
      a.floats = w >= 0.5f;
      if (act.kept.GetX() != a.weigh || starts) weigh(rig, a.weigh);
      act.kept = Vec3(a.weigh, 0, 0);
      break;
    case ACT_STRIKE:
      // Its weight goes behind the blow.
      a.lean += wayOf(rig, act, r.own, up) * (rig.tuned[TUNE_STRIKE_LEAN] * w);
      break;
    case ACT_AFLOAT:
      // More than half under, the water bears it: it floats as one nothing weighs on.
      a.floats = a.floats || sunk(rig, act, up) * w >= 0.5f;
      break;
    case ACT_RECOIL: {
      if (starts) kick(rig, act, up);
      // Its aiming wrist is drawn back as the kick comes, and comes back over the kick's time.
      float back = smooth(act.level) * std::max(0.0f, 1 - act.time / lastOf(rig, kind));
      a.kick[0] = std::max(a.kick[0], act.kept.GetX() * back);
      a.kick[1] = std::max(a.kick[1], act.kept.GetY() * back);
      break;
    }
    case ACT_HEALTH: {
      float lost = (1 - Clamp(act.value, 0.0f, 1.0f)) * w;
      a.strength *= 1 - lost * (1 - rig.tuned[TUNE_HEALTH_FLOOR]);
      a.slow *= 1 + lost * (rig.tuned[TUNE_HEALTH_SLOW] - 1);
      r.crouch += rig.tuned[TUNE_HEALTH_SAG] * lost;
      break;
    }
    case ACT_FATIGUE: {
      float spent = act.value > dt ? std::min(1.0f, act.time / act.value) : 1.0f, tired = w * spent;
      a.easing = a.easing || spent < 1;
      a.strength *= 1 - tired * rig.tuned[TUNE_FATIGUE_WEAK];
      r.crouch += rig.tuned[TUNE_FATIGUE_SAG] * tired;
      r.fold += rig.tuned[TUNE_FATIGUE_STOOP] * tired;
      break;
    }
    case ACT_INJURED_ARM:
    case ACT_INJURED_LEG: {
      float weak = 1 - rig.tuned[TUNE_INJURED_WEAK] * w;
      Vec3 right = frontOf(rig, up).Cross(up);
      for (int s = 0; s < 2; ++s) {
        if (!sided(act, s)) continue;
        if (kind == ACT_INJURED_ARM) a.arm[s] *= weak;
        else {
          // Its weight goes off the leg it spares, onto the other.
          a.leg[s] *= weak;
          a.lean += right * ((s ? -1.0f : 1.0f) * rig.tuned[TUNE_INJURED_LEAN] * w);
        }
      }
      break;
    }
    case ACT_GIVE_WAY: {
      float gone = (act.value > dt ? std::min(1.0f, act.time / act.value) : 1.0f) * act.weight;
      if (!on) gone = w;
      a.easing = a.easing || (on && gone < act.weight);
      a.strength *= 1 - gone;
      a.out = a.out || gone >= 1;
      // Its legs give before the last of its muscles has.
      if (on && gone >= 0.5f && r.phase == Phase::Standing) loseBalance(rig);
      break;
    }
    case ACT_AVOID: a.avoid = std::max(a.avoid, rig.tuned[TUNE_AVOID_MARGIN] * w); break;
    case ACT_FRICTION: {
      float scale = 1 + (std::max(act.value, 0.0f) - 1) * w;
      if (act.kept.GetX() != scale || starts) rub(rig, scale);
      act.kept = Vec3(scale, 0, 0);
      break;
    }
    default: break;
  }
}

/// Act `kind` is over: what it set on the bodies is given back.
void endAct(Rig &rig, uint32_t kind) {
  Acts &a = rig.reflexes.acts;
  if (kind == ACT_WEIGHTLESS) weigh(rig, 1);
  if (kind == ACT_FRICTION) rub(rig, 1);
  if (PULLS & bit(kind)) dropRopes(a, kind);
  a.all[kind] = Act{};
}

/// A point of `part` — `local`, in its own frame — as `pose` reads it: aimed, or where it stands.
Vec3 posedAt(const RagdollPartState &part, Vec3 local, Pose pose) {
  return pose == Pose::Aimed ? aimedAt(part, local) : nowAt(part, local);
}

/// The front of `rig`'s pelvis as `pose` reads it.
Vec3 frontAs(const Rig &rig, Pose pose) {
  const RagdollPartState &pelvis = rig.parts[rig.reflexes.pelvis];
  return (pose == Pose::Aimed ? pelvis.aimTurn : pelvis.nowTurn) * rig.reflexes.front;
}

/// Whether a reflex may pose arm `s`: found, not aiming, its hand free (`handFree`) and not spared.
bool armFree(const Rig &rig, int s) {
  const Reflexes &r = rig.reflexes;
  return r.arms[s].lower >= 0 && !(r.targets.aims & handBit(s)) && handFree(rig, s) && r.acts.arm[s] > 0.5f;
}

/// Brings arm `s`'s hand to `goal`, its elbow toward `pole`, by `share` of the way from where the
/// stance holds it — aimed; loose, wholly —, its muscles raised to `arm` and `elbow`.
void handTo(Rig &rig, int s, Vec3 goal, Vec3 pole, float share, Pose pose, float arm, float elbow) {
  const Arm &limb = rig.reflexes.arms[s];
  if (pose == Pose::Aimed) {
    const RagdollPartState &upper = rig.parts[limb.upper], &lower = rig.parts[limb.lower];
    Vec3 wrist = aimedAt(lower, lower.tip), bent = (aimedAt(upper, upper.tip) - shoulderOf(rig, limb, pose)).NormalizedOr(pole);
    goal = wrist + (goal - wrist) * share;
    pole = bent + (pole - bent) * share;
  }
  armTo(rig, limb, goal, pole, pose);
  toneArm(rig, limb, arm * share, elbow * share);
}

/// Circles the free arms asked of `act` about the shoulders' axis, as far round as its turn has
/// come (`Act::kept`), the second `circle.phase` behind the first.
void circleArms(Rig &rig, const Act &act, float w, Pose pose) {
  Circle circle = circleOf(rig, rig.tuned[TUNE_CIRCLE_REACH], rig.tuned[TUNE_CIRCLE_SPREAD], pose);
  for (int s = 0; s < 2; ++s) {
    if (!sided(act, s) || !armFree(rig, s)) continue;
    circleArm(rig, s, circle, act.kept.GetX() - (s ? rig.tuned[TUNE_CIRCLE_PHASE] : 0.0f), std::min(w, 1.0f), pose);
    toneArm(rig, rig.reflexes.arms[s], CIRCLE_ARM * w, CIRCLE_ELBOW * w);
  }
}

/// Where hand `s` beats its own body at beat `n`: its chest, its belly, its other shoulder, its
/// head or its own thigh, just off the part's surface before it.
Vec3 beatAt(const Rig &rig, int s, uint32_t n, Pose pose) {
  const Reflexes &r = rig.reflexes;
  Vec3 front = frontAs(rig, pose);
  int pick = int(chance(rig.id * 31u + n * 2u + uint32_t(s)) * 5) % 5, at = r.chest;
  if (pick == 1) at = r.pelvis;
  if (pick == 2 && r.arms[1 - s].upper >= 0) at = r.arms[1 - s].upper;
  if (pick == 3 && r.head >= 0) at = r.head;
  if (pick == 4 && r.legs[s].thigh >= 0) at = r.legs[s].thigh;
  const RagdollPartState &part = rig.parts[at];
  return posedAt(part, part.centre, pose) + front * (part.radius + BEAT_OFF);
}

/// Beats the free arms at the body: each hand from one place on it to the next, a beat each.
void beatArms(Rig &rig, float time, float w, Pose pose) {
  float beats = time / std::max(rig.tuned[TUNE_FLAIL_BEAT], 1e-3f), muscle = rig.tuned[TUNE_FLAIL_TONE];
  Vec3 right = (pose == Pose::Aimed ? rig.parts[rig.reflexes.pelvis].aimTurn : rig.parts[rig.reflexes.pelvis].nowTurn) * rig.reflexes.right;
  for (int s = 0; s < 2; ++s) {
    if (!armFree(rig, s)) continue;
    // The hands a half beat apart.
    float mine = beats + (s ? 0.5f : 0.0f);
    uint32_t k = uint32_t(mine);
    Vec3 from = beatAt(rig, s, k, pose), to = beatAt(rig, s, k + 1, pose);
    handTo(rig, s, from + (to - from) * smooth(mine - float(k)), right * (s ? 1.0f : -1.0f), std::min(w, 1.0f), pose, muscle, muscle);
  }
}

/// Brings the free hands asked of `act` to the front of the part it is on — the chest with none
/// —, each as a hand goes to a wound (`reachWound`); an arm holds no part of its own.
void clutch(Rig &rig, const Act &act, float w, Pose pose) {
  int on = partOf(rig, act);
  const RagdollPartState &part = rig.parts[on];
  Vec3 up = upward(), at = posedAt(part, part.centre, pose) + frontAs(rig, pose) * part.radius;
  for (int s = 0; s < 2; ++s) {
    const Arm &arm = rig.reflexes.arms[s];
    bool own = on == arm.upper || on == arm.lower || on == arm.hand;
    if (sided(act, s) && !own && armFree(rig, s)) reachWound(rig, s, at, w, up, pose);
  }
}

/// Throws the free hands asked of `act` at what it is about — its point; along a way, as far as
/// the arm reaches —, no farther than the arm reaches, its muscles raised to `strike.tone`: out as
/// the act comes on, back as it goes.
void strikeArms(Rig &rig, const Act &act, float w, Pose pose) {
  float muscle = rig.tuned[TUNE_STRIKE_TONE];
  Vec3 up = upward(), right = frontAs(rig, pose).Cross(up);
  for (int s = 0; s < 2; ++s) {
    if (!sided(act, s) || !armFree(rig, s)) continue;
    const Arm &arm = rig.reflexes.arms[s];
    Vec3 shoulder = shoulderOf(rig, arm, pose), goal = shoulder + act.at.NormalizedOr(Vec3::sZero()) * ROPE_FAR;
    if (pointed(act) && !pointOf(act, goal)) continue;
    float reach = arm.upperLength + arm.lowerLength, far = (goal - shoulder).Length();
    if (far > reach) goal = shoulder + (goal - shoulder) * (reach / far);
    handTo(rig, s, goal, right * (s ? 1.0f : -1.0f) - up, std::min(w, 1.0f), pose, muscle, muscle);
  }
}

/// Curls a body off its feet up: spine, neck, hips and knees folded from the animation's pose, the
/// free hands at the chest or, by the act's value, about the knees.
void curlUp(Rig &rig, const Act &act, float w) {
  Reflexes &r = rig.reflexes;
  int spines = 0, necks = 0;
  for (const RagdollPartState &part : rig.parts) {
    if (part.parent < 0) continue;
    spines += part.role == ROLE_SPINE || part.role == ROLE_CHEST;
    necks += part.role == ROLE_NECK || part.role == ROLE_HEAD;
  }
  float muscle = rig.tuned[TUNE_CURL_TONE] * w;
  for (RagdollPartState &part : rig.parts) {
    if (part.parent < 0) continue;
    float angle = 0;
    switch (part.role) {
      case ROLE_SPINE:
      case ROLE_CHEST: angle = -rig.tuned[TUNE_CURL_SPINE] / float(spines); break;
      case ROLE_NECK:
      case ROLE_HEAD: angle = -rig.tuned[TUNE_CURL_NECK] / float(necks); break;
      case ROLE_THIGH: angle = rig.tuned[TUNE_CURL_HIPS]; break;
      case ROLE_CALF: angle = -rig.tuned[TUNE_CURL_KNEES]; break;
      default: continue;
    }
    rebase(rig, part);
    fold(rig, part, angle * w);
    tone(part, muscle);
  }
  const RagdollPartState &chest = rig.parts[r.chest];
  Vec3 right = rightNow(rig), front = frontAs(rig, Pose::Loose);
  float hug = Clamp(act.value, 0.0f, 1.0f);
  for (int s = 0; s < 2; ++s) {
    if (!armFree(rig, s)) continue;
    float side = s ? 1.0f : -1.0f;
    Vec3 goal = chest.nowCentre + front * (chest.radius + BEAT_OFF) + right * (side * 0.5f * chest.radius);
    if (const Leg &leg = r.legs[s]; leg.calf >= 0) {
      const RagdollPartState &calf = rig.parts[leg.calf];
      goal += (nowAt(calf, calf.joint) + front * calf.radius - goal) * hug;
    }
    handTo(rig, s, goal, right * side - front, 1, Pose::Loose, muscle, muscle);
  }
}

/// Pedals the legs asked of `act`, off the ground: each hip and knee through its swing, the knee
/// folded most as its thigh comes up, the legs a half turn apart.
void pedalLegs(Rig &rig, const Act &act, float w) {
  Reflexes &r = rig.reflexes;
  float turn = act.kept.GetX(), muscle = rig.tuned[TUNE_PEDAL_TONE] * w;
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    if (!sided(act, s) || leg.calf < 0 || r.acts.leg[s] <= 0.5f) continue;
    float at = turn + (s ? JPH_PI : 0.0f);
    RagdollPartState &thigh = rig.parts[leg.thigh], &calf = rig.parts[leg.calf];
    rebase(rig, thigh);
    rebase(rig, calf);
    fold(rig, thigh, rig.tuned[TUNE_PEDAL_HIP] * w * (0.5f - 0.5f * std::cos(at)));
    fold(rig, calf, -rig.tuned[TUNE_PEDAL_KNEE] * w * (0.5f - 0.5f * std::cos(at + JPH_PI / 3)));
    tone(thigh, muscle);
    tone(calf, muscle);
  }
}

/// The joints' tremble: a shiver's and a spasm's, each joint at its own rate and phase about its
/// bending axis, its muscle raised; seized, its back arches.
void tremble(Rig &rig) {
  Acts &a = rig.reflexes.acts;
  float shiver = shareOf(a, ACT_SHIVER), spasm = shareOf(a, ACT_SPASM);
  if ((shiver <= 0 && spasm <= 0) || a.out) return;
  float cold = a.all[ACT_SHIVER].time * rig.tuned[TUNE_SHIVER_RATE], seized = a.all[ACT_SPASM].time * rig.tuned[TUNE_SPASM_RATE];
  float muscle = std::max(shiver * rig.tuned[TUNE_SHIVER_TONE], spasm * rig.tuned[TUNE_SPASM_TONE]);
  int spines = 0;
  for (size_t i = 1; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    spines += part.role == ROLE_SPINE || part.role == ROLE_CHEST;
    if (part.driveKinematic) continue;
    float angle = shiver * rig.tuned[TUNE_SHIVER_ANGLE] * std::sin(cold * (1 + 0.23f * float(i % 3)) + 1.7f * float(i)) +
                  spasm * rig.tuned[TUNE_SPASM_ANGLE] * std::sin(seized * (1 + 0.31f * float(i % 4)) + 2.3f * float(i));
    part.local = (part.local * Quat::sRotation(part.bend, angle)).Normalized();
    tone(part, muscle);
  }
  if (spasm > 0 && spines > 0)
    for (size_t i = 1; i < rig.parts.size(); ++i)
      if (RagdollPartState &part = rig.parts[i]; part.role == ROLE_SPINE || part.role == ROLE_CHEST)
        fold(rig, part, rig.tuned[TUNE_SPASM_ARCH] * spasm / float(spines));
  stayAwake(rig);
}

/// Leaves each muscle and hold its share: the whole body's, and a spared limb's own.
void weaken(Rig &rig) {
  const Reflexes &r = rig.reflexes;
  const Acts &a = r.acts;
  bool limbs = a.arm[0] < 1 || a.arm[1] < 1 || a.leg[0] < 1 || a.leg[1] < 1;
  if (a.strength >= 1 && !limbs) return;
  auto scale = [&](int i, float share) {
    if (i < 0) return;
    rig.parts[i].driveMuscle *= share;
    rig.parts[i].driveHold *= share;
  };
  if (a.strength < 1)
    for (size_t i = 0; i < rig.parts.size(); ++i) scale(int(i), a.strength);
  for (int s = 0; limbs && s < 2; ++s) {
    for (int i : {r.arms[s].upper, r.arms[s].lower, r.arms[s].hand}) scale(i, a.arm[s]);
    for (int i : {r.legs[s].thigh, r.legs[s].calf, r.legs[s].foot}) scale(i, a.leg[s]);
  }
}

}  // namespace

bool setAct(Rig &rig, const uint32_t *w) {
  uint32_t kind = w[2], part = w[5];
  if (kind >= ACT_COUNT || (part != MISS && part >= rig.parts.size())) return false;
  Acts &a = rig.reflexes.acts;
  Act &act = a.all[kind];
  bool on = (w[3] & ACT_FLAG_ON) != 0, was = (act.flags & ACT_FLAG_ON) != 0;
  if (!on && !was) return true;
  if (!on) act.flags &= ~uint32_t(ACT_FLAG_ON);
  else {
    BodyID body;
    // A body gone since the page wrote this: the act is about none.
    if (!bodyOf(w[4], body)) body = BodyID();
    bool anew = !was || lastOf(rig, kind) > 0;
    // A pull asked anew, or of another part or point, is another rope's.
    if (PULLS & bit(kind)) dropRopes(a, kind);
    act.flags = w[3];
    act.body = body;
    act.part = part == MISS ? -1 : int(part);
    act.at = vec3(w + 6);
    act.weight = Clamp(f32(w + 9), 0.0f, 1.0f);
    act.value = std::isfinite(f32(w + 10)) ? f32(w + 10) : 0.0f;
    if (anew) act.time = 0;
    a.live |= bit(kind);
  }
  // Asked or let go of at rest, it answers in this very step.
  rouseRig(rig);
  return true;
}

bool actsMove(const Rig &rig) {
  const Acts &a = rig.reflexes.acts;
  if (!a.live) return false;
  if ((a.live & MOVING) || a.easing) return true;
  for (uint32_t kind : {uint32_t(ACT_LEAN), uint32_t(ACT_HIPS_LEAN)})
    if ((a.live & bit(kind)) && (a.all[kind].flags & ACT_FLAG_RANDOM)) return true;
  return false;
}

void actsBegin(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  Acts &a = r.acts;
  a.lean = a.bend = Vec3::sZero();
  a.guard = a.avoid = a.kick[0] = a.kick[1] = 0;
  a.strength = a.slow = a.weigh = a.arm[0] = a.arm[1] = a.leg[0] = a.leg[1] = 1;
  a.out = a.floats = a.borne = a.drawn = a.easing = false;
  float ease = std::max(rig.tuned[TUNE_BODY_EASE], dt);
  Vec3 up = upward();
  for (uint32_t kind = 0; kind < ACT_COUNT; ++kind) {
    if (!(a.live & bit(kind))) continue;
    Act &act = a.all[kind];
    float last = lastOf(rig, kind), was = act.level;
    // One that ends by itself is over once its time is; it comes and goes within it.
    if (last > 0 && act.time >= last) act.flags &= ~uint32_t(ACT_FLAG_ON);
    bool on = (act.flags & ACT_FLAG_ON) != 0;
    float step = dt / (last > 0 ? std::max(std::min(ease, 0.25f * last), dt) : ease);
    act.level = on ? std::min(1.0f, act.level + step) : std::max(0.0f, act.level - step);
    a.easing = a.easing || act.level != was;
    if (!on && act.level <= 0) {
      a.live &= ~bit(kind);
      endAct(rig, kind);
      continue;
    }
    ask(rig, kind, act, up, dt);
    act.time += dt;
  }
  // Its last act over, nothing pushes it.
  if (!a.live) a.push = Vec3::sZero();
}

void poseActs(Rig &rig, Pose pose) {
  Reflexes &r = rig.reflexes;
  Acts &a = r.acts;
  // Poses are its muscles' own — a limp body's too, as its fall's reflexes are —: one whose
  // muscles are gone takes none.
  if (!a.live || a.out) return;
  bool loose = pose == Pose::Loose;
  if (float w = shareOf(a, ACT_CURL); w > 0 && loose) curlUp(rig, a.all[ACT_CURL], w);
  if (float w = shareOf(a, ACT_PEDAL); w > 0 && loose) pedalLegs(rig, a.all[ACT_PEDAL], w);
  if (float w = shareOf(a, ACT_CIRCLE_ARMS); w > 0) circleArms(rig, a.all[ACT_CIRCLE_ARMS], w, pose);
  if (float w = shareOf(a, ACT_FLAIL); w > 0) beatArms(rig, a.all[ACT_FLAIL].time, w, pose);
  if (float w = shareOf(a, ACT_CLUTCH); w > 0) clutch(rig, a.all[ACT_CLUTCH], w, pose);
  if (float w = shareOf(a, ACT_STRIKE); w > 0) strikeArms(rig, a.all[ACT_STRIKE], w, pose);
  // Dazed, its head hangs, its neck slack.
  if (float w = shareOf(a, ACT_SWAY); w > 0 && r.head >= 0) {
    bowHead(rig, rig.tuned[TUNE_SWAY_DROOP] * w, 0);
    rig.parts[r.head].driveMuscle *= 1 - rig.tuned[TUNE_SWAY_SLACK] * w;
  }
}

void actsEnd(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  Acts &a = r.acts;
  tremble(rig);
  weaken(rig);
  float weight = r.mass * STANDARD_GRAVITY;
  bool down = r.phase != Phase::Standing;
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  // What its acts hold on it at this step, N: what its balance leans into.
  Vec3 held = Vec3::sZero();
  for (uint32_t kind = 0; kind < ACT_COUNT; ++kind) {
    float w = shareOf(a, kind);
    if (w <= 0 && !(PULLS & bit(kind) & a.live)) continue;
    const Act &act = a.all[kind];
    switch (kind) {
      case ACT_FORCE_LEAN: pushTrunk(rig, act.kept * (rig.tuned[TUNE_LEAN_FORCE] * w * weight)); break;
      case ACT_FLAIL:
        // On its feet it is driven about; lying, it rolls.
        if (!down) pushTrunk(rig, act.kept * (rig.tuned[TUNE_FLAIL_RUN] * w * weight));
        else if (rig.status & RAGDOLL_STATUS_FALLEN) rollOver(rig, rig.tuned[TUNE_FLAIL_ROLL] * w, dt);
        stayAwake(rig);
        break;
      case ACT_FORCE:
        for (int on : partsOf(rig, act)) {
          if (on < 0 || rig.parts[on].driveKinematic) continue;
          Vec3 force = toward(act, rig.parts[on].nowCentre) * (act.value * w * weight);
          bodies.AddForce(rig.ragdoll->GetBodyID(on), force);
          held += force;
        }
        break;
      case ACT_YANK:
      case ACT_DRAG:
      case ACT_LIFT: {
        reel(rig, kind, act, w, dt);
        // The pulled limb gives: yanked, its muscles let it be drawn out; lifted, its rope carries
        // it, not the stance's holds — which would keep a body hauled by both wrists on its feet.
        float give = kind == ACT_YANK ? rig.tuned[TUNE_PULL_GIVE] * w : 0.0f, let = kind == ACT_LIFT ? w : give;
        for (int on : partsOf(rig, act))
          for (int i = on; kind != ACT_DRAG && i > 0 && !ofTrunk(rig.parts[i]); i = rig.parts[i].parent)
            rig.parts[i].driveMuscle *= 1 - give, rig.parts[i].driveHold *= 1 - std::min(let, 1.0f);
        break;
      }
      case ACT_STREAM: held += streamOn(rig, act, w, dt); break;
      case ACT_AFLOAT: held += waterOn(rig, act, w, dt); break;
      default: break;
    }
  }
  // It comes to feel a push a reaction after it began, and to miss it as long after it ended.
  Vec3 up = upward();
  a.push += (flat(held, up) / r.mass - a.push) * std::min(1.0f, dt / std::max(reactionOf(rig), dt));
}

void floatBody(Rig &rig) {
  Reflexes &r = rig.reflexes;
  if (r.phase == Phase::Standing) loseBalance(rig);
  // Lying, it lies no more: it falls again, and lands again, once it weighs.
  r.phase = Phase::Falling;
  r.time = r.slow = 0;
  r.bits &= ~uint32_t(RAGDOLL_STATUS_BRACED | RAGDOLL_STATUS_RESTED | RAGDOLL_STATUS_FACE_DOWN);
  float w = std::max(shareOf(r.acts, ACT_WEIGHTLESS), shareOf(r.acts, ACT_AFLOAT));
  float muscle = r.acts.out ? 0.0f : rig.tuned[TUNE_WEIGHTLESS_TONE];
  for (RagdollPartState &part : rig.parts) {
    part.driveMuscle = part.muscle * muscle;
    part.driveHold = 0;
    part.driveKinematic = false;
  }
  if (muscle <= 0) return;
  // The posture nothing weighs on: hips and knees part folded, the hands afloat before the chest.
  float knees = rig.tuned[TUNE_WEIGHTLESS_KNEES] * w, arms = rig.tuned[TUNE_WEIGHTLESS_ARMS] * w;
  for (const Leg &leg : r.legs) {
    if (leg.calf < 0) continue;
    fold(rig, rig.parts[leg.thigh], 0.5f * knees);
    fold(rig, rig.parts[leg.calf], -knees);
  }
  const RagdollPartState &pelvis = rig.parts[r.pelvis], &chest = rig.parts[r.chest];
  Vec3 right = rightNow(rig), front = frontAs(rig, Pose::Loose);
  Vec3 hang = (pelvis.nowCentre - chest.nowCentre).NormalizedOr(-upward());
  for (int s = 0; s < 2; ++s) {
    if (!armFree(rig, s)) continue;
    const Arm &arm = r.arms[s];
    float side = s ? 1.0f : -1.0f, length = arm.upperLength + arm.lowerLength;
    Vec3 way = hang * std::cos(arms) + front * std::sin(arms) + right * (side * 0.2f);
    armTo(rig, arm, shoulderOf(rig, arm, Pose::Loose) + way * (FLOAT_REACH * length), right * side - front * 0.3f, Pose::Loose);
  }
  poseActs(rig, Pose::Loose);
}

uint32_t actStatus(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  const Acts &a = r.acts;
  uint32_t bits = 0;
  if (!rig.controller) return bits;
  if (a.live & ~QUIET) bits |= RAGDOLL_STATUS_ACTING;
  if (a.floats) bits |= RAGDOLL_STATUS_FLOATING;
  else if (r.phase == Phase::Falling && (a.borne || hangs(rig))) bits |= RAGDOLL_STATUS_HANGING;
  if (std::any_of(std::begin(a.rope), std::end(a.rope), [](const auto &rope) { return rope != nullptr; })) bits |= RAGDOLL_STATUS_PULLED;
  return bits;
}

void dropActs(Rig &rig) {
  Acts &a = rig.reflexes.acts;
  for (int n = 0; n < ROPES; ++n) dropRope(a, n);
  a = Acts{};
}

Vec3 clearOfBody(const Rig &rig, const Arm &arm, Vec3 goal, Pose pose) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &upper = rig.parts[arm.upper];
  // The goal is its wrist's: its hand reaches past it.
  float margin = r.acts.avoid;
  if (arm.hand >= 0) margin += (rig.parts[arm.hand].tip - rig.parts[arm.hand].joint).Length();
  // Out of a capsule's axis itself, the hand goes to its own side.
  Vec3 aside = (pose == Pose::Aimed ? rig.parts[r.pelvis].aimTurn : rig.parts[r.pelvis].nowTurn) * r.right * upper.side;
  for (const RagdollPartState &part : rig.parts) {
    if (!ofTrunk(part) && part.role != ROLE_NECK && part.role != ROLE_HEAD) continue;
    Vec3 a = posedAt(part, part.endA, pose), line = posedAt(part, part.endB, pose) - a;
    float along = line.LengthSq() > 1e-10f ? Clamp((goal - a).Dot(line) / line.LengthSq(), 0.0f, 1.0f) : 0.0f;
    Vec3 nearest = a + line * along, out = goal - nearest;
    float keep = part.radius + margin, far = out.Length();
    if (far < keep) goal = nearest + (far > 1e-5f ? out / far : aside.NormalizedOr(Vec3::sAxisX())) * keep;
  }
  return goal;
}

}  // namespace trillion
