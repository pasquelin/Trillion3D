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

/// The acts that only weigh on what the body does — its health, its tiredness, a limb it spares,
/// its hands kept out of its body, its parts' friction —: they shape no motion of their own
/// (`RAGDOLL_STATUS_ACTING`).
constexpr ActBits QUIET{ACT_HEALTH, ACT_FATIGUE, ACT_INJURED_ARM, ACT_INJURED_LEG, ACT_AVOID, ACT_FRICTION};
/// The acts that keep the body moving while they are on: its reflexes are not at rest.
constexpr ActBits MOVING{ACT_FORCE_LEAN, ACT_PEDAL, ACT_CIRCLE_ARMS, ACT_SHIVER, ACT_SPASM, ACT_FLAIL, ACT_SWAY, ACT_FLINCH, ACT_DODGE,
                         ACT_FORCE, ACT_YANK, ACT_DRAG, ACT_LIFT, ACT_BLAST, ACT_STREAM, ACT_RECOIL, ACT_AFLOAT, ACT_STRIKE,
                         ACT_ONE_LEG, ACT_HOP, ACT_STAGGER_WALK, ACT_BEAM,
                         ACT_PUSH_PULL, ACT_THROW_OBJECT, ACT_CATCH_OBJECT, ACT_SWING,
                         ACT_CARRY_BODY, ACT_GRAB_AND_THROW, ACT_CROWD, ACT_SWIM, ACT_BOUNCE};
/// The pulls, each with a rope — and one more for its part's twin.
constexpr ActBits PULLS{ACT_YANK, ACT_DRAG, ACT_LIFT};
/// The acts by its hands (law 11, `ragdollActsHang.cpp`).
constexpr ActBits HANDS{ACT_DANGLE, ACT_MANTLE, ACT_LADDER};
/// The acts with an object in its hands (law 12, `ragdollActsObjects.cpp`).
constexpr ActBits OBJECTS{ACT_CARRY, ACT_PUSH_PULL, ACT_THROW_OBJECT, ACT_CATCH_OBJECT, ACT_SWING};
/// The acts by a wall (law 13, `ragdollActsWall.cpp`) and on the ground (law 14, `ragdollRise.cpp`,
/// `ragdollCrawl.cpp`): each keeps the body from rest itself while it moves it (`Acts::easing`),
/// none while it waits — standing still with a wall slide or a rise asked, a body sleeps.
constexpr ActBits WALLS{ACT_WALL_SLIDE, ACT_WALL_PUSH};
/// The acts on the ground (law 14): see `WALLS`.
constexpr ActBits GROUND{ACT_RISE, ACT_CRAWL};
/// The acts with another body (law 15, `ragdollActsBodies.cpp`).
constexpr ActBits BODIES{ACT_CARRIED, ACT_HOLD_HANDS, ACT_CARRY_BODY, ACT_GRAB_AND_THROW, ACT_CROWD};
/// The acts in a medium (law 16, `ragdollActsMedia.cpp`): in water or mud, wading through it, swimming
/// in it, bouncing on what gives under its feet.
constexpr ActBits MEDIA{ACT_AFLOAT, ACT_SWIM, ACT_BOUNCE};
/// The acts in a vehicle (law 17, `ragdollActsRide.cpp`).
constexpr ActBits RIDES{ACT_RIDE, ACT_BELT};
/// The acts that hold the body they are about — its hands on it (laws 12 and 15), its seat and its
/// straps (law 17): asked about another, they let go of the one they held (`startAct`).
constexpr ActBits HOLD_BODY{ACT_CARRY, ACT_PUSH_PULL, ACT_CATCH_OBJECT, ACT_HOLD_HANDS, ACT_CARRY_BODY, ACT_GRAB_AND_THROW,
                            ACT_RIDE, ACT_BELT};
/// The acts done to the body rather than by its muscles — what pushes, pulls or bears it, its
/// weight, the water it is in, its straps, its muscles taken —: a body nothing poses (`unposed`)
/// is moved and kept from rest by them alone (`actsMove`) — but while an act's level changes
/// (`Acts::easing`) —, and none of them takes it back (`byMuscles`).
constexpr ActBits UPON{ACT_FORCE_LEAN, ACT_FORCE, ACT_YANK, ACT_DRAG, ACT_LIFT, ACT_BLAST,
                       ACT_STREAM, ACT_WEIGHTLESS, ACT_AFLOAT, ACT_BELT, ACT_GIVE_WAY};

/// Whether `act`, of kind `kind`, moves the body by its own muscles as asked: at some weight,
/// neither one that only weighs on what the body does (`QUIET`) nor one done to it (`UPON`), nor
/// carried as awake as none (law 15: borne limp).
bool byMuscles(uint32_t kind, const Act &act) {
  bool awake = kind != ACT_CARRIED || act.value > 0;
  return act.weight > 0 && !QUIET.test(kind) && !UPON.test(kind) && awake;
}

/// A family of acts, each in its own file: its acts — the one list of them —; what one asks of a
/// step, at `w`; the poses they ask, as a pose reads them (each gates its own pose); what one let
/// go of gives back (none: nothing); and what its acts hold on the body at this step, added to
/// `held`, N (none: nothing).
struct Family {
  ActBits acts;
  void (*ask)(Rig &rig, uint32_t kind, Act &act, float w, float dt, Vec3 up);
  void (*pose)(Rig &rig, Pose pose, Vec3 up);
  void (*end)(Rig &rig, uint32_t kind);
  void (*push)(Rig &rig, float dt, Vec3 up, Vec3 &held);
};
/// Every family, in the order their poses are laid on one another; their pushes are added so.
constexpr Family FAMILIES[] = {
    {HANDS, askHang, poseHang, endHang, nullptr},
    {OBJECTS, askObjects, poseObjects, endObjects, objectsPush},
    {WALLS, askWall, poseWall, nullptr, nullptr},
    {GROUND, askGround, poseGround, nullptr, nullptr},
    {BODIES, askBodies, poseBodies, endBodies, bodiesPush},
    {RIDES, askRide, poseRide, endRide, nullptr},
    {MEDIA, askMedia, poseMedia, endMedia, nullptr},
};

/// A point along a way stands this far off, metres — a rope's end, a strike's goal —: as far as a
/// way goes.
constexpr float WAY_FAR = 100.0f;

/// The tuning value each act that ends by itself lasts for (`lastOf`), by act; -1 for one held, or
/// planned as it is asked.
constexpr std::array<int, ACT_COUNT> LASTS = [] {
  std::array<int, ACT_COUNT> lasts{};
  for (int &tune : lasts) tune = -1;
  lasts[ACT_FLINCH] = TUNE_FLINCH_TIME;
  lasts[ACT_DODGE] = TUNE_DODGE_TIME;
  lasts[ACT_YANK] = TUNE_PULL_TIME;
  lasts[ACT_BLAST] = TUNE_BLAST_STUN;
  lasts[ACT_RECOIL] = TUNE_RECOIL_TIME;
  lasts[ACT_STRIKE] = TUNE_STRIKE_TIME;
  return lasts;
}();

/// How long an act that ends by itself lasts, seconds; 0 for one held until it is let go of.
float lastOf(const Rig &rig, uint32_t act) {
  if (act == ACT_THROW_OBJECT || act == ACT_SWING) return objectsLast(rig, act);
  if (act == ACT_GRAB_AND_THROW) return grabThrowLast(rig);
  return LASTS[act] >= 0 ? std::max(rig.tuned[LASTS[act]], 1e-3f) : 0.0f;
}

}  // namespace

// Shared with the acts on its feet and by its hands, declared — and written of — in `ragdollActs.h`.

bool pointed(const Act &act) { return (act.flags & ACT_FLAG_POINT) != 0 || !act.body.IsInvalid(); }

bool bodyPoint(BodyID id, Vec3 local, Vec3 &point) {
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), id);
  if (!lock.Succeeded()) return false;
  point = Vec3(lock.GetBody().GetWorldTransform() * RVec3(local));
  return true;
}

bool pointOf(const Act &act, Vec3 &point) {
  point = act.at;
  return act.body.IsInvalid() || bodyPoint(act.body, act.at, point);
}

namespace {

/// The way from `from` to what `act` is about, its length 1: to its point, else along its own way;
/// none with nothing there.
Vec3 toward(const Act &act, Vec3 from) {
  Vec3 point;
  if (!pointed(act)) return act.at.NormalizedOr(Vec3::sZero());
  return pointOf(act, point) ? (point - from).NormalizedOr(Vec3::sZero()) : Vec3::sZero();
}

}  // namespace

float chance(uint32_t n) {
  n = (n ^ 61u) ^ (n >> 16);
  n *= 9u;
  n ^= n >> 4;
  n *= 0x27d4eb2du;
  n ^= n >> 15;
  return float(n >> 8) * (1.0f / 16777216.0f);
}

Vec3 frontOf(const Rig &rig, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  return flat(rig.parts[r.pelvis].atTurn * r.front, up).NormalizedOr(up.GetNormalizedPerpendicular());
}

Vec3 ownWay(const Rig &rig, const Act &act, Vec3 up, float period) {
  float turns = act.time / std::max(period, 1e-3f);
  uint32_t n = uint32_t(turns);
  auto angle = [&](uint32_t k) { return 2 * JPH_PI * chance(rig.id * 7919u + k); };
  float from = angle(n), to = from + std::remainder(angle(n + 1) - from, 2 * JPH_PI);
  float at = from + (to - from) * smooth(turns - float(n));
  Vec3 front = frontOf(rig, up);
  return front * std::cos(at) + front.Cross(up) * std::sin(at);
}

Vec3 wayOf(const Rig &rig, const Act &act, Vec3 from, Vec3 up) {
  if (act.flags & ACT_FLAG_RANDOM) return ownWay(rig, act, up, rig.tuned[TUNE_LEAN_PERIOD]);
  return flat(toward(act, from), up).NormalizedOr(Vec3::sZero());
}

namespace {

/// The body's right in the frame of `part`'s parent, as the animation poses them: the axis a
/// spine, a hip or a knee folds about.
Vec3 foldAxis(const Rig &rig, const RagdollPartState &part) {
  const Reflexes &r = rig.reflexes;
  Vec3 right = rig.parts[r.pelvis].atTurn * r.right;
  return (rig.parts[part.parent].atTurn.Conjugated() * right).NormalizedOr(Vec3::sAxisX());
}

}  // namespace

// Declared in `ragdollActs.h`.

void fold(Rig &rig, RagdollPartState &part, float angle) {
  part.local = (Quat::sRotation(foldAxis(rig, part), angle) * part.local).Normalized();
}


namespace {

/// Gives each of `rig`'s trunk joints (`trunkJoint`) its share of `angle` by `turn(part, share)`,
/// its muscle raised to at least `muscle` of the page's.
template <class Turn> void shareTrunk(Rig &rig, float angle, float muscle, Turn turn) {
  int joints = rig.reflexes.trunkJoints;
  if (joints == 0) return;
  for (RagdollPartState &part : rig.parts) {
    if (!trunkJoint(part)) continue;
    turn(part, angle / float(joints));
    tone(part, muscle);
  }
}

}  // namespace

void foldTrunk(Rig &rig, float angle, float muscle) {
  shareTrunk(rig, angle, muscle, [&](RagdollPartState &part, float share) {
    rebase(rig, part);
    fold(rig, part, share);
  });
}

void bendTrunk(Rig &rig, Vec3 axis, float angle, float muscle) {
  shareTrunk(rig, angle, muscle, [&](RagdollPartState &part, float share) { bendLoose(rig, part, axis, share); });
}

void holdTrunk(Rig &rig, float muscle) {
  foldTrunk(rig, 0, muscle);
  for (RagdollPartState &part : rig.parts) {
    if (!neckJoint(part)) continue;
    rebase(rig, part);
    tone(part, muscle);
  }
}

namespace {

/// Scales the gravity on every part of `rig` by `share` — a part torn off weighs as made.
void weigh(Rig &rig, float share) {
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i)
    bodies.SetGravityFactor(rig.ragdoll->GetBodyID(int(i)), rig.parts[i].torn ? rig.settings->mParts[i].mGravityFactor : share);
}

/// Scales every part's friction by `scale`, from what it was made with — a part torn off rubs as
/// made.
void rub(Rig &rig, float scale) {
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i)
    bodies.SetFriction(rig.ragdoll->GetBodyID(int(i)), rig.settings->mParts[i].mFriction * (rig.parts[i].torn ? 1.0f : scale));
  // Its planted soles grip by their friction as it now is (`Leg::grip`).
  regrip(rig);
}

}  // namespace

void stayAwake(Rig &rig) {
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  const Array<BodyID> &ids = rig.ragdoll->GetBodyIDs();
  // A part torn off rests as it falls, a body of its own.
  if (rig.torn) {
    for (size_t i = 0; i < rig.parts.size(); ++i) {
      if (rig.parts[i].torn) continue;
      if (rig.asleep) bodies.ActivateBody(ids[i]);
      bodies.ResetSleepTimer(ids[i]);
    }
    return;
  }
  if (rig.asleep) bodies.ActivateBodies(ids.data(), int(ids.size()));
  for (const BodyID &id : ids) bodies.ResetSleepTimer(id);
}

namespace {

/// Whether `part` is a trunk's own simulated part: of the trunk (`ofTrunk`), neither the
/// animation's nor torn off.
bool drivenTrunk(const RagdollPartState &part) { return ofTrunk(part) && !part.driveKinematic && !part.torn; }

/// Pushes `rig`'s trunk by `force`, N, shared by its simulated parts as they weigh: a forced lean's
/// push (`lean.force`).
void pushTrunk(Rig &rig, Vec3 force) {
  float mass = 0;
  for (const RagdollPartState &part : rig.parts)
    if (drivenTrunk(part)) mass += part.mass;
  if (mass <= 0) return;
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i)
    if (const RagdollPartState &part = rig.parts[i]; drivenTrunk(part))
      bodies.AddForce(rig.ragdoll->GetBodyID(int(i)), force * (part.mass / mass));
}

/// What a forced lean `act` at `w` pushes its body by along its way over its mass, m/s²:
/// `lean.force` of its weight on the world's standard gravity (`pushTrunk`).
Vec3 forcedPush(const Rig &rig, const Act &act, float w) { return act.kept * (rig.tuned[TUNE_LEAN_FORCE] * w * STANDARD_GRAVITY); }

/// A blast's push on each part of `rig` — its own: none torn off —, away from its point with
/// `blast.lift` of it up, weaker the farther, and every muscle gone.
void blastParts(Rig &rig, const Act &act, Vec3 up) {
  Vec3 point;
  if (!pointOf(act, point)) return;
  float reach = std::max(rig.tuned[TUNE_BLAST_REACH], 1e-3f), lift = rig.tuned[TUNE_BLAST_LIFT];
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    if (part.driveKinematic || part.torn) continue;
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
/// would carry the arm and what it holds, alone, over `recoil.time`, `recoil.far` of the arm at most.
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
    drawn[s] = std::min(give * push / kicked * 0.5f * lastOf(rig, ACT_RECOIL), rig.tuned[TUNE_RECOIL_FAR] * armOf(arm));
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
/// same part of the other side; -1 for none — a part torn off is the body's no more.
std::array<int, 2> partsOf(const Rig &rig, const Act &act) {
  auto own = [&](int i) { return i >= 0 && !rig.parts[size_t(i)].torn ? i : -1; };
  int on = partOf(rig, act);
  return {own(on), act.flags & ACT_FLAG_TWIN ? own(twinOf(rig, on)) : -1};
}

/// The first rope of pull `kind`: its part's, its twin's the next.
int ropeOf(uint32_t kind) { return kind == ACT_YANK ? 0 : kind == ACT_DRAG ? 2 : 4; }

/// Takes rope `n` out, and what it was reeled to with it — `kept`, that length, where it was tied
/// on its part and the impulse it bore at its last step are the rope's tied again in its place
/// (`reel`).
void dropRope(Acts &a, int n, bool kept = false) {
  if (!kept) a.ropeLength[n] = -1;
  else if (a.rope[n]) {
    const auto &rope = static_cast<const DistanceConstraint &>(*a.rope[n]);
    a.ropeTie[n] = rope.GetConstraintToBody2Matrix().GetTranslation();
    a.ropeBore[n] = std::abs(rope.GetTotalLambdaPosition());
  }
  untie(a.rope[n]);
}

/// Takes the ropes of pull `kind` out (`dropRope`).
void dropRopes(Acts &a, uint32_t kind, bool kept = false) {
  dropRope(a, ropeOf(kind), kept);
  dropRope(a, ropeOf(kind) + 1, kept);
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

/// A rope's spring rate, rad/s: ω = 2π·`pull.hertz` (`makeRope`, `reeledTo`).
float ropeRate(const Rig &rig) { return 2 * JPH_PI * rig.tuned[TUNE_PULL_HERTZ]; }

/// Where `rope`'s end stands in the world now: its first body's point.
RVec3 ropeEnd(const TwoBodyConstraint &rope) {
  return rope.GetBody1()->GetCenterOfMassTransform() * RVec3(rope.GetConstraintToBody1Matrix().GetTranslation());
}

/// Where `rope` is tied on its part in the world now: its second body's point.
RVec3 ropeTied(const TwoBodyConstraint &rope) {
  return rope.GetBody2()->GetCenterOfMassTransform() * RVec3(rope.GetConstraintToBody2Matrix().GetTranslation());
}

/// Makes rope `n` of pull `kind` on part `on` (`reel`): from where it is tied on its part
/// (`tieOf`), to the act's point — far along its way; a lift with neither, `pull.lift` above `up` —,
/// its end tied where that point stands to the body the act is about — it follows that body, and
/// that body feels its pull — else to the world, as long as from tie to end; tied again in its
/// place (`startAct`), the same rope with its end moved: tied where it was on its part, as it was
/// reeled to, and bearing what it bore (`bore`, N, over a step of `dt`; made anew, none). A spring of
/// `pull.hertz` critically damped, as the whole body's mass on it has it — whatever part it is tied
/// to. False where none is made: no point, or no body to tie it to.
bool makeRope(Rig &rig, uint32_t kind, const Act &act, int n, int on, float dt, Vec3 up, float &bore) {
  Reflexes &r = rig.reflexes;
  Acts &a = r.acts;
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  Body *body = locks.TryGetBody(rig.ragdoll->GetBodyID(on));
  if (!body) return false;
  // Tied again in its place, it is tied where it was on its part, and bears what it bore.
  bool again = a.ropeLength[n] >= 0;
  Vec3 tie = again ? Vec3(body->GetCenterOfMassTransform() * RVec3(a.ropeTie[n])) : tieOf(rig, on);
  // With neither a point nor a way, a lift goes up by `pull.lift`; another pull has no rope.
  Vec3 way = act.at.NormalizedOr(Vec3::sZero()), end = tie + way * WAY_FAR;
  if (kind == ACT_LIFT && way.IsNearZero()) end = tie + up * rig.tuned[TUNE_PULL_LIFT];
  if (pointed(act) ? !pointOf(act, end) : end == tie) return false;
  Body *holder = act.body.IsInvalid() ? &Body::sFixedToWorld : locks.TryGetBody(act.body);
  if (!holder) return false;
  float made = (end - tie).Length();
  a.ropeLength[n] = again ? std::min(a.ropeLength[n], made) : made;
  bore = again ? a.ropeBore[n] / dt : 0.0f;
  // Its spring is the whole body's on it: sized by the part it is tied to — a hand, a few hundred
  // grams —, a hanging body would stretch it by half a metre.
  a.rope[n] = tether(*holder, *body, end, tie, a.ropeLength[n], r.mass, ropeRate(rig), 1.0f);
  // A body it is tied to leaves the world with its rope (`forgetBody`, `dropTies`).
  if (!act.body.IsInvalid()) noteHeld();
  return true;
}

/// How fast the part `rope` is tied to closes on its end, m/s: the speeds of the points where it is
/// tied (`tie`) and where its end stands (`at`, `Body::GetPointVelocity`) along the way it pulls
/// (`way`).
float closingSpeed(const TwoBodyConstraint &rope, RVec3 at, RVec3 tie, Vec3 way) {
  return (rope.GetBody2()->GetPointVelocity(tie) - rope.GetBody1()->GetPointVelocity(at)).Dot(way);
}

/// The distance a rope `length` long and reeled in at `speed`, its part closing on its end at
/// `closing` m/s (`closingSpeed`), is set at (`reel`): short of that length by what its spring's
/// damping would hold its part back by. Critically damped as the whole body's mass on it has it
/// (`makeRope`) — c = 2·M·ω for k = M·ω², ω = 2π·`pull.hertz` —, its damping bears on how fast its
/// part closes on its end, not on how fast the rope is reeled: set short by c/k = 2/ω times that
/// speed, no faster than it is reeled — the speed it follows its reel at —, its damping bears on
/// how far its part overruns its reel alone, and its stretch is what its part bears. Set at its
/// length, a hand yanked at a leg a second followed its rope 6 cm behind through the whole yank —
/// its damping holding it back as hard as its stretch drew it on, the rope bearing 35 to 115 N of
/// the 1085 it may — and reached 0.18 m of the 0.225 m it was reeled in by.
float reeledTo(const Rig &rig, float closing, float length, float speed) {
  return std::max(0.0f, length - 2 / ropeRate(rig) * Clamp(closing, 0.0f, speed));
}

/// A standing `rig` its lift's ropes pull with `pull`, N — what they bore at the last step —,
/// harder than its soles hold it against — along up past its weight, none of it left on them;
/// across up past what their grip holds of what is left (`Reflexes::holds`) —: its ropes hold it,
/// not its feet. Its balance is given up to them (`loseBalance`), as a slide's to its wall, and it
/// hangs from them (`Acts::borne`). Pinned at its chest by a rope of no length and thrown at 2.9
/// legs a second, a body took four steps under its rope and stood: its first step is always tried
/// (`goesOn`), and its rope stopped it on its feet.
void hangFrom(Rig &rig, Vec3 pull, Vec3 up) {
  const Reflexes &r = rig.reflexes;
  if (r.phase != Phase::Standing || !r.balanced) return;
  float left = weightOf(rig) - pull.Dot(up);
  if (left > 0 && flat(pull, up).Length() <= r.holds * left) return;
  loseBalance(rig);
}

/// Reels the ropes of pull `kind` in by a step of `dt` — its part's, and its twin's when asked —,
/// each made where it has none (`makeRope`): shortened at its speed while it bears less than its
/// most (`pull.force`), slowing to a stop over the last `pull.ease` of that most — what it bears its
/// joint's pull at the last step, the rope's it was tied again from once more. Its spring stretched
/// is no measure of that pull: a part following its rope draws its damping, a stretch that pulls on
/// nothing. A lift's ropes pulling it harder than its soles hold it against, it hangs from them
/// (`hangFrom`).
void reel(Rig &rig, uint32_t kind, const Act &act, float w, float dt, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Acts &a = r.acts;
  std::array<int, 2> parts = partsOf(rig, act);
  Vec3 pull = Vec3::sZero();
  for (int k = 0; k < 2; ++k) {
    int n = ropeOf(kind) + k, on = parts[k];
    if (on < 0 || rig.parts[on].driveKinematic || w <= 0 || !(act.flags & ACT_FLAG_ON)) {
      dropRope(a, n);
      continue;
    }
    float bore = -1;
    if (!a.rope[n] && !makeRope(rig, kind, act, n, on, dt, up, bore)) continue;
    auto &rope = static_cast<DistanceConstraint &>(*a.rope[n]);
    float most = rig.tuned[TUNE_PULL_FORCE] * w * r.mass * STANDARD_GRAVITY;
    if (bore < 0) bore = tetherPull(rope, dt);
    float ease = std::max(rig.tuned[TUNE_PULL_EASE], 1e-3f);
    float pace = most > 0 ? Clamp((most - bore) / (ease * most), 0.0f, 1.0f) : 0.0f;
    a.ropeLength[n] = std::max(0.0f, a.ropeLength[n] - act.value * pace * dt);
    // The way it pulls its part: from where it is tied on it (`ropeTied`) toward its end
    // (`ropeEnd`), as both stand now — read once, for its reel and for its pull.
    RVec3 at = ropeEnd(rope), tie = ropeTied(rope);
    Vec3 way = Vec3(at - tie).NormalizedOr(Vec3::sZero());
    rope.SetDistance(0, reeledTo(rig, closingSpeed(rope, at, tie, way), a.ropeLength[n], act.value * pace));
    world().system->GetBodyInterfaceNoLock().ActivateBody(rig.ragdoll->GetBodyID(on));
    pull += way * bore;
  }
  if (kind == ACT_LIFT) hangFrom(rig, pull, up);
}

/// Poses each free arm (`armFree`) a drag's rope draws by its hand or its forearm toward that
/// rope's end: its wrist on its way there, as far as its arm reaches (`aim.farthest`), its elbow
/// as its side bends it (`elbowPole`). A pull it cannot refuse at its wrist is given its arm:
/// held at the pose its stance gives it against its rope, an arm's muscles pass that rope's pull
/// on to its body — no hold of its gives it momentum of its own (`ragdollReflexes.h` law 1) —, and
/// its rope, reeled in, pulls on for as long as they hold, a pull no stance leans into. Tied by
/// both wrists to a point before its hips 0.09 m past their reach, a body whose arms held their
/// pose was drawn 0.24 m/s toward it within 0.15 s, 0.78 m/s within half a second.
void giveArmsToRope(Rig &rig, Pose pose, Vec3 up) {
  const Acts &a = rig.reflexes.acts;
  std::array<int, 2> parts = partsOf(rig, a.all[ACT_DRAG]);
  for (int k = 0; k < 2; ++k) {
    const Ref<TwoBodyConstraint> &rope = a.rope[ropeOf(ACT_DRAG) + k];
    if (!rope || parts[k] < 0) continue;
    RVec3 end = ropeEnd(*rope);
    for (int s = 0; s < 2; ++s) {
      const Arm &arm = rig.reflexes.arms[s];
      if ((parts[k] == arm.lower || parts[k] == arm.hand) && armFree(rig, s))
        armTo(rig, arm, Vec3(end), elbowPole(rig, s, pose, up), pose, rig.tuned[TUNE_AIM_FARTHEST]);
    }
  }
}

}  // namespace

namespace {

/// The area of `part`'s capsule's side, m²: what a stream slows.
float sideOf(const RagdollPartState &part) { return 2 * part.radius * ((part.endA - part.endB).Length() + 2 * part.radius); }

/// What a fluid of `density`, kg/m³, going `past` `part` pushes it by, N: as its side's area and
/// the square of that speed, no more in a step of `dt` than brings it to the fluid's own.
Vec3 fluidOn(const RagdollPartState &part, Vec3 past, float density, float dt) {
  return past * std::min(0.5f * density * sideOf(part) * past.Length(), part.mass / dt);
}

/// A stream's push on each part of `rig` (`fluidOn`) — its own: none torn off —, flowing at the
/// act's speed along its way, or toward its point from where each part stands; returns the whole
/// of it, N.
Vec3 streamOn(Rig &rig, const Act &act, float w, float dt) {
  Vec3 all = Vec3::sZero(), point, stream = act.at.NormalizedOr(Vec3::sZero()) * act.value;
  bool aimed = pointed(act);
  if (aimed && !pointOf(act, point)) return all;
  float density = rig.tuned[TUNE_STREAM_DENSITY] * w;
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const RagdollPartState &part = rig.parts[i];
    if (part.driveKinematic || part.torn) continue;
    if (aimed) stream = (point - part.nowCentre).NormalizedOr(Vec3::sZero()) * act.value;
    Vec3 force = fluidOn(part, stream - part.speed, density, dt);
    bodies.AddForce(rig.ragdoll->GetBodyID(int(i)), force);
    all += force;
  }
  return all;
}

/// A dodge `act`, `on` while asked, its share `w`, thrown its way `away` across `up` at a step of
/// `dt`: its way kept while its legs push it there, over `dodge.push` (`actsEnd`), none after; its
/// stance going that way with it for as long as it dodges (`Acts::goes`), pushing nothing against
/// it while its legs push (`Acts::throws`); known since its first step, this one counted
/// (`Acts::thrownFor`); at that first step, on the feet it is thrown off (`Acts::stepped`), how far
/// its capture point stands past them not read yet (`Acts::thrownFrom`). Its legs push it toward
/// `dodge.speed` over `dodge.push` for whole steps, a step past it at most: the speed v they give
/// it over that time T carries its centre v·T / 2 while they push, and its capture point v / ω
/// further (`omegaNow`) — as far as its throw alone carries that point (`Acts::thrownReach`).
void throwAway(Rig &rig, Act &act, Vec3 away, Vec3 up, float w, bool on, float dt) {
  Acts &a = rig.reflexes.acts;
  if (act.time == 0) {
    a.stepped = false;
    a.thrownFrom = std::numeric_limits<float>::infinity();
  }
  float push = std::max(rig.tuned[TUNE_DODGE_PUSH], dt), lasts = push + dt;
  act.kept = on && act.time < push ? away : Vec3::sZero();
  a.goes += away * w;
  a.throws = a.throws || !act.kept.IsNearZero();
  a.thrownFor = std::max(a.thrownFor, act.time + dt);
  float gives = rig.tuned[TUNE_DODGE_SPEED] * act.weight * lasts / push;
  a.thrownReach = std::max(a.thrownReach, gives * (lasts / 2 + 1 / omegaNow(rig, up)));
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
      // Forced, its weight leans none of its own: it yields to the push on its trunk (`actsEnd`).
      if (kind == ACT_FORCE_LEAN) {
        a.yields += forcedPush(rig, act, w);
        break;
      }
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
      // Across its front at `sway.across` of that rate, `sway.phase` ahead.
      float across = rig.tuned[TUNE_SWAY_ACROSS] * turn + rig.tuned[TUNE_SWAY_PHASE];
      a.lean += (front * std::sin(turn) + front.Cross(up) * std::sin(across)) * (rig.tuned[TUNE_SWAY_REACH] * w);
      a.slow *= 1 + (rig.tuned[TUNE_SWAY_SLOW] - 1) * w;
      a.arm[0] *= 1 - rig.tuned[TUNE_SWAY_SLACK] * w;
      a.arm[1] *= 1 - rig.tuned[TUNE_SWAY_SLACK] * w;
      break;
    }
    case ACT_FLINCH:
    case ACT_GUARD:
    case ACT_DODGE:
    case ACT_BLAST: {
      // Its guard goes up toward what comes — none on a body nothing poses (`unposed`) —; it bends
      // away from it and ducks — a guard held bends and ducks none. A dodge's way is where it goes.
      bool dodge = kind == ACT_DODGE;
      Vec3 from = toward(act, r.head >= 0 ? rig.parts[r.head].nowCentre : chest.nowCentre);
      Vec3 away = flat(from, up).NormalizedOr(Vec3::sZero()) * (dodge ? 1.0f : -1.0f);
      if (kind == ACT_BLAST) {
        if (starts) blastParts(rig, act, up);
        a.strength *= 1 - rig.tuned[TUNE_BLAST_WEAK] * act.weight * act.level;
      }
      if (!dodge) guardFrom(rig, from, w, dt);
      if (kind == ACT_BLAST || kind == ACT_GUARD) break;
      a.bend += up.Cross(away) * (rig.tuned[dodge ? TUNE_DODGE_BEND : TUNE_FLINCH_BEND] * w);
      r.crouch += rig.tuned[dodge ? TUNE_DODGE_DUCK : TUNE_FLINCH_DUCK] * w;
      if (dodge) throwAway(rig, act, away, up, w, on, dt);
      break;
    }
    // What pushes or draws it for as long as it is held: its steps follow, however many.
    case ACT_FORCE:
    case ACT_STREAM:
    case ACT_DRAG: a.drawn = true; break;
    case ACT_LIFT: a.borne = true; break;
    case ACT_WEIGHTLESS:
      a.weigh = 1 - w;
      a.floats = w >= rig.tuned[TUNE_WEIGHTLESS_FLOATS];
      // Set again as it changes, and as a part is torn off: that part weighs as made.
      if (act.kept.GetX() != a.weigh || act.kept.GetY() != float(rig.torn) || starts) weigh(rig, a.weigh);
      act.kept = Vec3(a.weigh, float(rig.torn), 0);
      break;
    case ACT_STRIKE:
      // Its weight goes behind the blow.
      a.lean += wayOf(rig, act, r.own, up) * (rig.tuned[TUNE_STRIKE_LEAN] * w);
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
      Vec3 right = rightOf(rig, up);
      for (int s = 0; s < 2; ++s) {
        if (!sided(act, s)) continue;
        if (kind == ACT_INJURED_ARM) a.arm[s] *= weak;
        else {
          // Its weight goes off the leg it spares, onto the other.
          a.leg[s] *= weak;
          a.lean += right * (-signOf(s) * rig.tuned[TUNE_INJURED_LEAN] * w);
        }
      }
      break;
    }
    case ACT_GIVE_WAY: {
      // Let go of, it comes round from what had gone, as its level ebbs.
      float gone = (act.value > dt ? std::min(1.0f, act.time / act.value) : 1.0f) * act.weight;
      if (!on) gone = std::min(gone, w);
      a.easing = a.easing || (on && gone < act.weight);
      a.strength *= 1 - gone;
      a.out = a.out || gone >= 1;
      // Its legs give before the last of its muscles has: past `giveWay.fall` of them.
      if (on && gone >= rig.tuned[TUNE_GIVE_WAY_FALL] && r.phase == Phase::Standing) loseBalance(rig);
      break;
    }
    case ACT_AVOID: a.avoid = std::max(a.avoid, rig.tuned[TUNE_AVOID_MARGIN] * w); break;
    case ACT_FRICTION: {
      float scale = 1 + (std::max(act.value, 0.0f) - 1) * w;
      if (act.kept.GetX() != scale || act.kept.GetY() != float(rig.torn) || starts) rub(rig, scale);
      act.kept = Vec3(scale, float(rig.torn), 0);
      break;
    }
    default: break;
  }
  // An act of a family of its own is that family's to ask (`FAMILIES`).
  for (const Family &family : FAMILIES)
    if (family.acts.test(kind)) return family.ask(rig, kind, act, w, dt, up);
}

/// What act `kind`'s family gives back as it ends (`Family::end`).
void endOfFamily(Rig &rig, uint32_t kind) {
  for (const Family &family : FAMILIES)
    if (family.end && family.acts.test(kind)) family.end(rig, kind);
}

/// Act `kind` is over: what it set on the bodies is given back, what it kept forgotten.
void endAct(Rig &rig, uint32_t kind) {
  Acts &a = rig.reflexes.acts;
  if (kind == ACT_WEIGHTLESS) weigh(rig, 1);
  if (kind == ACT_FRICTION) rub(rig, 1);
  if (PULLS.test(kind)) dropRopes(a, kind);
  endOfFamily(rig, kind);
  a.all[kind] = Act{};
}

}  // namespace

bool armFree(const Rig &rig, int s) {
  const Reflexes &r = rig.reflexes;
  return r.arms[s].lower >= 0 && !(r.targets.aims & handBit(s)) && handFree(rig, s) && r.acts.arm[s] > rig.tuned[TUNE_INJURED_SPARED];
}

void handTo(Rig &rig, int s, Vec3 goal, Vec3 pole, float share, Pose pose, float arm, float elbow, float most) {
  const Arm &limb = rig.reflexes.arms[s];
  armToward(rig, limb, goal, pole, share, pose, most);
  toneArm(rig, limb, arm * share, elbow * share);
}

void guardFrom(Rig &rig, Vec3 from, float w, float dt) {
  Reflexes &r = rig.reflexes;
  if (unposed(r)) return;
  r.acts.guard = std::max(r.acts.guard, w);
  r.hitFrom = from;
  if (r.headHit <= rig.tuned[TUNE_FALL_HEAD_GUARD]) r.headHit = std::max(r.headHit, 2 * dt);
}

namespace {

/// Circles the free arms asked of `act` about the shoulders' axis, as far round as its turn has
/// come (`Act::kept`), the second `circle.phase` behind the first, its shoulders' and its elbows'
/// muscle `circle.arm` and `circle.elbow` of the page's.
void circleArms(Rig &rig, const Act &act, float w, Pose pose) {
  Circle circle = circleOf(rig, rig.tuned[TUNE_CIRCLE_REACH], rig.tuned[TUNE_CIRCLE_SPREAD], pose);
  float arm = rig.tuned[TUNE_CIRCLE_ARM] * w, elbow = rig.tuned[TUNE_CIRCLE_ELBOW] * w;
  for (int s = 0; s < 2; ++s) {
    if (!sided(act, s) || !armFree(rig, s)) continue;
    circleArm(rig, s, circle, act.kept.GetX() - (s ? rig.tuned[TUNE_CIRCLE_PHASE] : 0.0f), std::min(w, 1.0f), pose);
    toneArm(rig, rig.reflexes.arms[s], arm, elbow);
  }
}

/// Where hand `s` beats its own body at beat `n`: its chest, its belly, its other shoulder, its
/// head or its own thigh, `flail.off` off the part's surface before it.
Vec3 beatAt(const Rig &rig, int s, uint32_t n, Pose pose) {
  const Reflexes &r = rig.reflexes;
  Vec3 front = frontAs(rig, pose);
  int pick = int(chance(rig.id * 31u + n * 2u + uint32_t(s)) * 5) % 5, at = r.chest;
  if (pick == 1) at = r.pelvis;
  if (pick == 2 && r.arms[1 - s].upper >= 0) at = r.arms[1 - s].upper;
  if (pick == 3 && r.head >= 0) at = r.head;
  if (pick == 4 && r.legs[s].thigh >= 0) at = r.legs[s].thigh;
  const RagdollPartState &part = rig.parts[at];
  return posedAt(part, part.centre, pose) + front * (part.radius + rig.tuned[TUNE_FLAIL_OFF]);
}

/// Beats the free arms at the body: each hand from one place on it to the next, a beat each.
void beatArms(Rig &rig, float time, float w, Pose pose) {
  float beats = time / std::max(rig.tuned[TUNE_FLAIL_BEAT], 1e-3f), muscle = rig.tuned[TUNE_FLAIL_TONE];
  float farthest = rig.tuned[TUNE_AIM_FARTHEST];
  Vec3 right = rightAs(rig, pose);
  for (int s = 0; s < 2; ++s) {
    if (!armFree(rig, s)) continue;
    // The hands `flail.apart` of a beat apart.
    float mine = beats + (s ? rig.tuned[TUNE_FLAIL_APART] : 0.0f);
    uint32_t k = uint32_t(mine);
    Vec3 from = beatAt(rig, s, k, pose), to = beatAt(rig, s, k + 1, pose);
    handTo(rig, s, from + (to - from) * smooth(mine - float(k)), right * signOf(s), std::min(w, 1.0f), pose, muscle, muscle, farthest);
  }
}

/// Lying, rocks `rig`'s trunk about its length by `w` — `flail.roll` each way, a beat each way
/// (`flail.beat`), at `flail.tone` of its muscle —: its muscles against the ground roll it
/// (`bendTrunk`), no spin of its own.
void rockTrunk(Rig &rig, float time, float w) {
  Vec3 along = trunkLine(rig, Pose::Loose).NormalizedOr(Vec3::sZero());
  if (along.IsNearZero()) return;
  float beats = time / std::max(rig.tuned[TUNE_FLAIL_BEAT], 1e-3f);
  bendTrunk(rig, along, rig.tuned[TUNE_FLAIL_ROLL] * w * std::sin(JPH_PI * beats), rig.tuned[TUNE_FLAIL_TONE] * w);
}

/// The way out of `part`'s front, as `pose` reads it: the body's front at rest made square to the
/// part's axis — unless that axis runs along that front more than across it (the square of their
/// cosine over one half: a foot), the body's up made square to it; a part with no axis (a ball),
/// the body's front —, read in the part's own frame at rest and turned with it. The way kept, made
/// square, keeps √½ of its length at least. A hand laid there keeps to the side of the part it lies
/// on whatever its pose: the front of a thigh raised to the chest faces up; the body's front made
/// square to that thigh's axis would turn under it as its knee passed its hip's height, and the
/// body's front along a seated thigh would walk a palm out of it by its knee. The axis is weighed
/// against the front alone: a part lying across the body — a chest, a pelvis, a head as a cooked
/// body fits them — stands square to both its front and its up, and two cosines near none weighed
/// against each other leave its side to rounding: its top, a palm laid there walked up out of its
/// head.
Vec3 frontOfPart(const Rig &rig, const RagdollPartState &part, Pose pose) {
  const Reflexes &r = rig.reflexes;
  Quat rest = part.restTurn.Conjugated() * rig.parts[r.pelvis].restTurn;
  Vec3 front = rest * r.front, axis = (part.endB - part.endA).NormalizedOr(Vec3::sZero());
  float along = axis.Dot(front);
  Vec3 way = 2 * along * along > 1 ? rest * r.up : front;
  return turnAs(part, pose) * flat(way, axis).Normalized();
}

/// Brings the free hands asked of `act` to the front of the part it is on — the chest with none
/// —, each as a hand goes to a wound (`reachWound`), laid on it from before it (`frontOfPart`); an
/// arm holds no part of its own. A side named, its hand alone; both laid there, the right on the
/// back of the left — a rule of the body, never read from where the hands stand, which would swap
/// them.
void clutch(Rig &rig, const Act &act, float w, Pose pose, Vec3 up) {
  int on = partOf(rig, act);
  // A part torn off is the body's no more: nothing to clutch there.
  if (rig.parts[size_t(on)].torn) return;
  const Reflexes &r = rig.reflexes;
  auto lays = [&](int s) { return sided(act, s) && !ofArm(r.arms[s], on) && armFree(rig, s); };
  bool left = lays(0), right = lays(1);
  if (!left && !right) return;
  const RagdollPartState &part = rig.parts[on];
  Vec3 outward = frontOfPart(rig, part, pose), at = posedAt(part, part.centre, pose) + outward * part.radius;
  reachWound(rig, left ? 0 : 1, left && right ? 1 : -1, at, outward, w, up, pose);
}

/// Throws the free hands asked of `act` at what it is about — its point; along a way, as far as
/// the arm reaches —, no farther than the arm reaches, its muscles raised to `strike.tone`: out as
/// the act comes on, back as it goes.
void strikeArms(Rig &rig, const Act &act, float w, Pose pose, Vec3 up) {
  float muscle = rig.tuned[TUNE_STRIKE_TONE], farthest = rig.tuned[TUNE_AIM_FARTHEST];
  Vec3 right = frontAs(rig, pose).Cross(up);
  for (int s = 0; s < 2; ++s) {
    if (!sided(act, s) || !armFree(rig, s)) continue;
    const Arm &arm = rig.reflexes.arms[s];
    Vec3 shoulder = shoulderOf(rig, arm, pose), goal = shoulder + act.at.NormalizedOr(Vec3::sZero()) * WAY_FAR;
    if (pointed(act) && !pointOf(act, goal)) continue;
    float reach = armOf(arm), far = (goal - shoulder).Length();
    if (far > reach) goal = shoulder + (goal - shoulder) * (reach / far);
    handTo(rig, s, goal, right * signOf(s) - up, std::min(w, 1.0f), pose, muscle, muscle, farthest);
  }
}

}  // namespace

// Declared in `ragdollActs.h`.
void curlUp(Rig &rig, float hug, float w) {
  Reflexes &r = rig.reflexes;
  float muscle = rig.tuned[TUNE_CURL_TONE] * w;
  foldTrunk(rig, -rig.tuned[TUNE_CURL_SPINE] * w, muscle);
  for (RagdollPartState &part : rig.parts) {
    if (part.parent < 0 || part.torn) continue;
    float angle = 0;
    switch (part.role) {
      case ROLE_NECK:
      case ROLE_HEAD: angle = -rig.tuned[TUNE_CURL_NECK] / float(r.neckJoints); break;
      case ROLE_THIGH: angle = rig.tuned[TUNE_CURL_HIPS]; break;
      case ROLE_CALF: angle = -rig.tuned[TUNE_CURL_KNEES]; break;
      default: continue;
    }
    rebase(rig, part);
    fold(rig, part, angle * w);
    tone(part, muscle);
  }
  Vec3 right = rightNow(rig), front = frontAs(rig, Pose::Loose);
  hug = Clamp(hug, 0.0f, 1.0f);
  float farthest = rig.tuned[TUNE_AIM_FARTHEST];
  for (int s = 0; s < 2; ++s) {
    if (!armFree(rig, s)) continue;
    Vec3 goal = atChest(rig, s, rig.tuned[TUNE_CURL_OFF]);
    if (const Leg &leg = r.legs[s]; leg.calf >= 0) {
      const RagdollPartState &calf = rig.parts[leg.calf];
      goal += (nowAt(calf, calf.joint) + front * calf.radius - goal) * hug;
    }
    handTo(rig, s, goal, right * signOf(s) - front, 1, Pose::Loose, muscle, muscle, farthest);
  }
}

Vec3 atChest(const Rig &rig, int s, float off) {
  const RagdollPartState &chest = rig.parts[rig.reflexes.chest];
  Vec3 right = rightNow(rig) * (signOf(s) * rig.tuned[TUNE_CURL_APART] * chest.radius);
  return chest.nowCentre + frontAs(rig, Pose::Loose) * (chest.radius + off) + right;
}

void foldLeg(Rig &rig, const Leg &leg, float hip, float knee) {
  RagdollPartState &thigh = rig.parts[leg.thigh], &calf = rig.parts[leg.calf];
  rebase(rig, thigh);
  rebase(rig, calf);
  fold(rig, thigh, hip);
  fold(rig, calf, -knee);
}

// The knee folded most as the thigh comes up: `pedal.lead` round its turn after it.
void pedalLegs(Rig &rig, float turn, uint32_t flags, float w, float tuck) {
  Reflexes &r = rig.reflexes;
  float muscle = rig.tuned[TUNE_PEDAL_TONE] * w, lead = rig.tuned[TUNE_PEDAL_LEAD], spared = rig.tuned[TUNE_INJURED_SPARED];
  for (int s = 0; s < 2; ++s) {
    const Leg &leg = r.legs[s];
    if (!namesSide(flags, s) || leg.calf < 0 || r.acts.leg[s] <= spared) continue;
    float at = turn + (s ? JPH_PI : 0.0f);
    foldLeg(rig, leg, rig.tuned[TUNE_PEDAL_HIP] * w * (0.5f - 0.5f * std::cos(at)) + tuck,
            rig.tuned[TUNE_PEDAL_KNEE] * w * (0.5f - 0.5f * std::cos(at + lead)) + tuck);
    toneLeg(rig, leg, muscle);
  }
}

namespace {

/// The joints' tremble: a shiver's and a spasm's, each joint k — but a part torn off — at its own
/// rate, `spread`·(k mod 3, or 4 seized) more, and its own phase, `phase`·k, about its bending axis,
/// its muscle raised; seized, its back arches (`shareTrunk`). None of a body nothing poses
/// (`unposed`).
void tremble(Rig &rig) {
  Acts &a = rig.reflexes.acts;
  float shiver = shareOf(a, ACT_SHIVER), spasm = shareOf(a, ACT_SPASM);
  if ((shiver <= 0 && spasm <= 0) || unposed(rig.reflexes)) return;
  float cold = a.all[ACT_SHIVER].time * rig.tuned[TUNE_SHIVER_RATE], seized = a.all[ACT_SPASM].time * rig.tuned[TUNE_SPASM_RATE];
  float muscle = std::max(shiver * rig.tuned[TUNE_SHIVER_TONE], spasm * rig.tuned[TUNE_SPASM_TONE]);
  float chill = shiver * rig.tuned[TUNE_SHIVER_ANGLE], jerk = spasm * rig.tuned[TUNE_SPASM_ANGLE];
  float coldSpread = rig.tuned[TUNE_SHIVER_SPREAD], coldPhase = rig.tuned[TUNE_SHIVER_PHASE];
  float seizedSpread = rig.tuned[TUNE_SPASM_SPREAD], seizedPhase = rig.tuned[TUNE_SPASM_PHASE];
  for (size_t i = 1; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    if (part.driveKinematic || part.torn) continue;
    float angle = chill * std::sin(cold * (1 + coldSpread * float(i % 3)) + coldPhase * float(i)) +
                  jerk * std::sin(seized * (1 + seizedSpread * float(i % 4)) + seizedPhase * float(i));
    part.local = (part.local * Quat::sRotation(part.bend, angle)).Normalized();
    tone(part, muscle);
  }
  if (spasm > 0) shareTrunk(rig, rig.tuned[TUNE_SPASM_ARCH] * spasm, 0, [&](RagdollPartState &part, float share) { fold(rig, part, share); });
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

void startAct(Rig &rig, uint32_t kind, const Act &asked) {
  Acts &a = rig.reflexes.acts;
  Act &act = a.all[kind];
  // An act that holds its body (`HOLD_BODY`) asked about another while it lasts ends for the one it
  // held — its hands let go of it, a belt's straps of the old seat — and starts anew about the new
  // one: a catch catches it, a ride takes its seat, a belt is buckled again where the body then
  // sits (`askBelt`).
  bool another = HOLD_BODY.test(kind) && a.live.test(kind) && act.body != asked.body;
  if (another) endOfFamily(rig, kind);
  bool anew = !(act.flags & ACT_FLAG_ON) || lastOf(rig, kind) > 0 || another;
  // A pull asked anew, or of another part, body or twin, is another rope's. Asked again of the same
  // — a page writing its point again as what it is about moves —, it is tied again where its end
  // now stands and keeps what it reeled in (`reel`); but a lift with neither a point nor a way,
  // whose end stands over its part wherever that is.
  if (PULLS.test(kind)) {
    bool same = !anew && act.part == asked.part && act.body == asked.body && !((act.flags ^ asked.flags) & ACT_FLAG_TWIN) &&
                (pointed(asked) || !asked.at.IsNearZero());
    dropRopes(a, kind, same);
  }
  act.flags = asked.flags;
  act.body = asked.body;
  act.part = asked.part;
  act.at = asked.at;
  act.weight = Clamp(asked.weight, 0.0f, 1.0f);
  act.value = asked.value;
  if (anew) act.time = 0;
  a.live.set(kind);
}

bool setAct(Rig &rig, const uint32_t *w) {
  uint32_t kind = w[2], part = w[5];
  if (kind >= ACT_COUNT || (part != MISS && part >= rig.parts.size())) return false;
  Act &act = rig.reflexes.acts.all[kind];
  bool on = (w[3] & ACT_FLAG_ON) != 0, was = (act.flags & ACT_FLAG_ON) != 0;
  if (!on && !was) return true;
  if (!on) act.flags &= ~uint32_t(ACT_FLAG_ON);
  else {
    // Whether it moved the body by its muscles before this ask, as it was asked then (`byMuscles`).
    bool posed = was && byMuscles(kind, act);
    Act asked;
    // A body gone since the page wrote this: the act is about none.
    if (!bodyOf(w[4], asked.body)) asked.body = BodyID();
    asked.flags = w[3];
    asked.part = part == MISS ? -1 : int(part);
    asked.at = vec3(w + 6);
    asked.weight = f32(w + 9);
    asked.value = std::isfinite(f32(w + 10)) ? f32(w + 10) : 0.0f;
    startAct(rig, kind, asked);
    // Asked now to move the body by its muscles, as it did not before, an act takes it back gone
    // limp after a shot (`endLimp`): its muscles are the page's to pose again. One that moves none
    // of it so — one that only weighs on what it does, one done to it, one at no weight, carried
    // limp — leaves it limp.
    if (!posed && byMuscles(kind, act)) endLimp(rig.reflexes);
  }
  // Asked or let go of at rest, it answers in this very step.
  rouseRig(rig);
  return true;
}

bool actsMove(const Rig &rig) {
  const Acts &a = rig.reflexes.acts;
  if (!a.live.any()) return false;
  // Nothing posing it (`unposed`), its own acts move it not: what is done to it alone (`UPON`).
  const ActBits acting = unposed(rig.reflexes) ? a.live & UPON : a.live;
  if ((acting & MOVING).any() || a.easing) return true;
  for (uint32_t kind : {uint32_t(ACT_LEAN), uint32_t(ACT_HIPS_LEAN)})
    if (acting.test(kind) && (a.all[kind].flags & ACT_FLAG_RANDOM)) return true;
  return false;
}

void actsBegin(Rig &rig, float dt) {
  Reflexes &r = rig.reflexes;
  Acts &a = r.acts;
  // Whether nothing poses it as the step begins (`unposed`): gone limp after a shot, or its
  // muscles gone at the last step — read before `Acts::out` is asked anew below.
  const bool limp = unposed(r);
  a.lean = a.bend = a.yields = a.goes = Vec3::sZero();
  a.guard = a.avoid = a.kick[0] = a.kick[1] = a.thrownFor = a.thrownReach = 0;
  a.strength = a.slow = a.weigh = a.arm[0] = a.arm[1] = a.leg[0] = a.leg[1] = 1;
  a.out = a.floats = a.borne = a.drawn = a.easing = a.stirs = a.carried = a.throws = false;
  a.steer = 0;
  a.posed = 0;
  // What the acts asked of its feet is asked anew at each step (`FeetAsk::asked`).
  if (a.feet.asked) a.feet = FeetAsk{};
  // What joins it to another body is read once a step for every act with another body (law 15).
  if ((a.live & BODIES).any()) bodiesBegin(rig, dt);
  float ease = std::max(rig.tuned[TUNE_BODY_EASE], dt), within = rig.tuned[TUNE_BODY_EASE_SHARE];
  Vec3 up = upward();
  for (uint32_t kind = a.live.next(0); kind < ACT_COUNT; kind = a.live.next(kind + 1)) {
    Act &act = a.all[kind];
    float last = lastOf(rig, kind), was = act.level;
    // One that ends by itself is over once its time is; it comes and goes within `body.easeShare`
    // of it.
    if (last > 0 && act.time >= last) act.flags &= ~uint32_t(ACT_FLAG_ON);
    bool on = (act.flags & ACT_FLAG_ON) != 0;
    float step = dt / (last > 0 ? std::max(std::min(ease, within * last), dt) : ease);
    act.level = on ? std::min(1.0f, act.level + step) : std::max(0.0f, act.level - step);
    a.easing = a.easing || act.level != was;
    if (!on && act.level <= 0) {
      a.live.reset(kind);
      endAct(rig, kind);
      continue;
    }
    // The acts on its feet are asked after every other one.
    if (STAND.test(kind)) continue;
    bool eased = a.easing;
    ask(rig, kind, act, up, dt);
    // Nothing posing it, what an act moves on as it is asked — its tiring, a climb, a carry's
    // lift, its muscles going — keeps it from rest no more (`Acts::easing`): an act's level as it
    // changes, above, still does.
    if (limp) a.easing = eased;
    act.time += dt;
  }
  if ((a.live & STAND).any()) askFeet(rig, up, dt);
  // Its last act over, nothing pushes it.
  if (!a.live.any()) a.push = a.pushGrew = Vec3::sZero();
}

void poseActs(Rig &rig, Pose pose, Vec3 up) {
  Reflexes &r = rig.reflexes;
  Acts &a = r.acts;
  // Poses are its muscles' own — a limp body's too, as its fall's reflexes are —: one nothing
  // poses (`unposed`: its muscles gone, or gone limp after a shot) takes none.
  if (!a.live.any() || unposed(r)) return;
  bool loose = pose == Pose::Loose;
  // Against gravity — given, or read once a step by the first pose that needs it.
  auto upNow = [&] { return up.IsNearZero() ? (up = upward()) : up; };
  if (float w = shareOf(a, ACT_CURL); w > 0 && loose) curlUp(rig, a.all[ACT_CURL].value, w);
  if (float w = shareOf(a, ACT_PEDAL); w > 0 && loose) pedalLegs(rig, a.all[ACT_PEDAL].kept.GetX(), a.all[ACT_PEDAL].flags, w);
  if (float w = shareOf(a, ACT_CIRCLE_ARMS); w > 0) circleArms(rig, a.all[ACT_CIRCLE_ARMS], w, pose);
  if (float w = shareOf(a, ACT_FLAIL); w > 0) {
    beatArms(rig, a.all[ACT_FLAIL].time, w, pose);
    if (loose && (rig.status & RAGDOLL_STATUS_FALLEN)) rockTrunk(rig, a.all[ACT_FLAIL].time, w);
  }
  if (float w = shareOf(a, ACT_CLUTCH); w > 0) clutch(rig, a.all[ACT_CLUTCH], w, pose, upNow());
  if (float w = shareOf(a, ACT_STRIKE); w > 0) strikeArms(rig, a.all[ACT_STRIKE], w, pose, upNow());
  if ((a.live & STAND).any() && !loose) poseStand(rig, upNow());
  // Each family's poses, laid one on another in its order.
  for (const Family &family : FAMILIES)
    if ((a.live & family.acts).any()) family.pose(rig, pose, upNow());
  // A wrist its drag's rope draws, its arm goes with it.
  if (shareOf(a, ACT_DRAG) > 0) giveArmsToRope(rig, pose, upNow());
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
  Vec3 up = upward();
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  // What its acts hold on it at this step, N: what its balance leans into.
  Vec3 held = Vec3::sZero();
  for (uint32_t kind = a.live.next(0); kind < ACT_COUNT; kind = a.live.next(kind + 1)) {
    float w = shareOf(a, kind);
    if (w <= 0 && !PULLS.test(kind)) continue;
    const Act &act = a.all[kind];
    switch (kind) {
      case ACT_FORCE_LEAN: pushTrunk(rig, forcedPush(rig, act, w) * r.mass); break;
      case ACT_FLAIL:
        // On its feet its legs drive it about, pushing off the ground (`pushOffGround`); lying, its
        // trunk rocks (`rockTrunk`); it keeps it awake, but one nothing poses (`unposed`).
        if (!down && r.loaded > 0)
          pushOffGround(rig, act.kept * (rig.tuned[TUNE_FLAIL_RUN] * w * weight / r.loaded), r.centre, up, pullOn(rig));
        if (!unposed(r)) stayAwake(rig);
        break;
      case ACT_DODGE:
        // Its legs push it off the ground its way (`pushOffGround`) toward `dodge.speed` over
        // `dodge.push`, as strong as every act this step leaves them.
        if (!down && !act.kept.IsNearZero())
          pushOffGround(rig, act.kept * (rig.tuned[TUNE_DODGE_SPEED] * act.weight / std::max(rig.tuned[TUNE_DODGE_PUSH], dt)), r.centre,
                        up, pullOn(rig));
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
        reel(rig, kind, act, w, dt, up);
        // The pulled limb gives: yanked, its muscles let it be drawn out; lifted, its rope carries
        // it, not the stance's holds — which would keep a body hauled by both wrists on its feet.
        float give = kind == ACT_YANK ? rig.tuned[TUNE_PULL_GIVE] * w : 0.0f, let = kind == ACT_LIFT ? w : give;
        for (int on : partsOf(rig, act))
          for (int i = on; kind != ACT_DRAG && i > 0 && !ofTrunk(rig.parts[i]); i = rig.parts[i].parent)
            rig.parts[i].driveMuscle *= 1 - give, rig.parts[i].driveHold *= 1 - std::min(let, 1.0f);
        break;
      }
      case ACT_STREAM: held += streamOn(rig, act, w, dt); break;
      default: break;
    }
  }
  // What its families hold on it: its hands on what they push, pull, throw, catch or swing (law
  // 12), joined to another body (law 15).
  for (const Family &family : FAMILIES)
    if (family.push && (a.live & family.acts).any()) family.push(rig, dt, up, held);
  // It comes to feel a push a reaction after it began, and to miss it as long after it ended — and
  // feels how much it grew by (`Acts::pushGrew`).
  a.pushGrew = (flat(held, up) / r.mass - a.push) * reactionShare(rig, dt);
  a.push += a.pushGrew;
}

void fallAgain(Rig &rig) {
  Reflexes &r = rig.reflexes;
  r.phase = Phase::Falling;
  r.time = r.slow = 0;
  r.bits &= ~uint32_t(RAGDOLL_STATUS_BRACED | RAGDOLL_STATUS_RESTED | RAGDOLL_STATUS_FACE_DOWN);
}

void floatBody(Rig &rig) {
  Reflexes &r = rig.reflexes;
  if (r.phase == Phase::Standing) loseBalance(rig);
  // Lying, it lies no more: it falls again, and lands again, once it weighs.
  fallAgain(rig);
  float w = std::max(shareOf(r.acts, ACT_WEIGHTLESS), shareOf(r.acts, ACT_AFLOAT));
  // Nothing posing it (`unposed`), it floats slack.
  float muscle = unposed(r) ? 0.0f : rig.tuned[TUNE_WEIGHTLESS_TONE];
  for (RagdollPartState &part : rig.parts) {
    part.driveMuscle = part.muscle * muscle;
    part.driveHold = 0;
    part.driveKinematic = false;
  }
  if (muscle <= 0) return;
  // The posture nothing weighs on: hips and knees part folded — the hips `weightless.hips` of the
  // knees —, the hands afloat before the chest, `weightless.reach` of the arm out, `weightless.apart`
  // to their sides, their elbows `weightless.elbows` back.
  float knees = rig.tuned[TUNE_WEIGHTLESS_KNEES] * w, arms = rig.tuned[TUNE_WEIGHTLESS_ARMS] * w;
  float hips = rig.tuned[TUNE_WEIGHTLESS_HIPS] * knees, reach = rig.tuned[TUNE_WEIGHTLESS_REACH];
  float apart = rig.tuned[TUNE_WEIGHTLESS_APART], back = rig.tuned[TUNE_WEIGHTLESS_ELBOWS];
  float farthest = rig.tuned[TUNE_AIM_FARTHEST];
  for (const Leg &leg : r.legs) {
    if (leg.calf < 0) continue;
    fold(rig, rig.parts[leg.thigh], hips);
    fold(rig, rig.parts[leg.calf], -knees);
  }
  const RagdollPartState &pelvis = rig.parts[r.pelvis], &chest = rig.parts[r.chest];
  Vec3 right = rightNow(rig), front = frontAs(rig, Pose::Loose), up = upward();
  Vec3 hang = (pelvis.nowCentre - chest.nowCentre).NormalizedOr(-up);
  for (int s = 0; s < 2; ++s) {
    if (!armFree(rig, s)) continue;
    const Arm &arm = r.arms[s];
    float side = signOf(s), length = armOf(arm);
    Vec3 way = hang * std::cos(arms) + front * std::sin(arms) + right * (side * apart);
    armTo(rig, arm, shoulderOf(rig, arm, Pose::Loose) + way * (reach * length), right * side - front * back, Pose::Loose, farthest);
  }
  poseActs(rig, Pose::Loose, up);
}

uint32_t actStatus(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  const Acts &a = r.acts;
  uint32_t bits = 0;
  if (!rig.controller) return bits;
  if ((a.live & ~QUIET).any()) bits |= RAGDOLL_STATUS_ACTING;
  // Carried, it is borne by what carries it (law 15); seated, by its seat (law 17): no hanging of
  // its own. Off its feet, it hangs: borne off them — by a lift's rope, letting itself down into a
  // seat —, by its grips, or held by a belt's straps.
  if (a.floats) bits |= RAGDOLL_STATUS_FLOATING;
  else if (a.carried) bits |= RAGDOLL_STATUS_CARRIED;
  else if (a.live.test(ACT_RIDE) && seated(a)) bits |= RAGDOLL_STATUS_SEATED;
  else if (r.phase == Phase::Falling && (a.borne || hangs(rig) || (a.live.test(ACT_BELT) && strapped(a))))
    bits |= RAGDOLL_STATUS_HANGING;
  // A rope is the pulls' alone: none live, none to look for.
  if ((a.live & PULLS).any() && std::any_of(std::begin(a.rope), std::end(a.rope), [](const auto &rope) { return rope != nullptr; }))
    bits |= RAGDOLL_STATUS_PULLED;
  return bits;
}

Ref<TwoBodyConstraint> tether(Body &from, Body &to, Vec3 a, Vec3 b, float length, float mass, float rate, float damping) {
  DistanceConstraintSettings settings;
  settings.mSpace = EConstraintSpace::WorldSpace;
  settings.mPoint1 = RVec3(a);
  settings.mPoint2 = RVec3(b);
  settings.mMinDistance = 0;
  settings.mMaxDistance = length;
  settings.mLimitsSpringSettings = SpringSettings(ESpringMode::StiffnessAndDamping, mass * rate * rate, 2 * damping * mass * rate);
  settings.mConstraintPriority = HOLD_PRIORITY;
  Ref<TwoBodyConstraint> tie = settings.Create(from, to);
  world().system->AddConstraint(tie);
  return tie;
}

float tetherPull(const TwoBodyConstraint &tie, float dt) {
  return std::abs(static_cast<const DistanceConstraint &>(tie).GetTotalLambdaPosition()) / dt;
}

void untie(Ref<TwoBodyConstraint> &tie) {
  if (!tie) return;
  world().system->RemoveConstraint(tie);
  tie = nullptr;
}

void dropActs(Rig &rig) {
  Acts &a = rig.reflexes.acts;
  for (int n = 0; n < ROPES; ++n) dropRope(a, n);
  dropStraps(a);
  a = Acts{};
}

// A rope is a live pull's alone (`reel`, `endAct`): with none live, none is looked for.

void dropTies(Acts &a, BodyID on) {
  dropStraps(a, on);
  if (!(a.live & PULLS).any()) return;
  for (int n = 0; n < ROPES; ++n)
    if (a.rope[n] && (on.IsInvalid() || a.rope[n]->GetBody1()->GetID() == on)) dropRope(a, n);
}

void pauseTies(Rig &rig, bool paused) {
  pauseStraps(rig, paused);
  if (!(rig.reflexes.acts.live & PULLS).any()) return;
  for (const Ref<TwoBodyConstraint> &rope : rig.reflexes.acts.rope)
    if (rope) rope->SetEnabled(!paused);
}

bool tied(const Acts &a) {
  if (strapped(a)) return true;
  if (!(a.live & PULLS).any()) return false;
  for (const Ref<TwoBodyConstraint> &rope : a.rope)
    if (rope && !rope->GetBody1()->GetID().IsInvalid()) return true;
  return false;
}

void settleActs(Rig &rig) {
  Acts &a = rig.reflexes.acts;
  for (uint32_t kind = a.live.next(0); kind < ACT_COUNT; kind = a.live.next(kind + 1)) {
    if ((a.all[kind].flags & ACT_FLAG_ON) && lastOf(rig, kind) <= 0) continue;
    a.live.reset(kind);
    endAct(rig, kind);
  }
}

Vec3 clearOfBody(const Rig &rig, const Arm &arm, Vec3 goal, Pose pose) {
  const Reflexes &r = rig.reflexes;
  const RagdollPartState &upper = rig.parts[arm.upper];
  // The goal is its wrist's: its hand reaches past it.
  float margin = r.acts.avoid + arm.handLength;
  // Out of a capsule's axis itself, the hand goes to its own side.
  Vec3 aside = rightAs(rig, pose) * upper.side;
  // Its trunk, neck and head — its own: a part torn off is in no hand's way (`eachOfBody`).
  auto inWay = [&](int i) {
    const RagdollPartState &part = rig.parts[size_t(i)];
    return ofTrunk(part) || part.role == ROLE_NECK || part.role == ROLE_HEAD;
  };
  eachOfBody(rig, inWay, [&](const RagdollPartState &part) {
    Vec3 nearest = nearestOnAxis(part, goal, pose), out = goal - nearest;
    float keep = part.radius + margin, far = out.Length();
    if (far < keep) goal = nearest + (far > 1e-5f ? out / far : aside.NormalizedOr(Vec3::sAxisX())) * keep;
  });
  return goal;
}

}  // namespace trillion
