// The reflexes' frame (`ragdollReflexes.h`): the body they read — found by role and side at the
// make —, what each step measures of it, the phase it runs, a hit's stagger, and the strengths a
// drive sets. Word layouts: `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "ragdoll.h"
#include "ragdollArms.h"
#include "ragdollShared.h"
#include "words.h"

#include <Jolt/Physics/Body/BodyLock.h>

#include <algorithm>
#include <cmath>

using namespace JPH;

namespace trillion {

/// Steps a reflex controller ran since the module started (`jolt_reflex_visits`): a ragdoll the
/// level of detail let go of runs none.
uint32_t reflexVisits = 0;

namespace {

/// The share of the muscle a full yield takes — a hit of `stagger.speed` given to the part struck
/// and those hanging from it: their muscle mostly, their hold all of it, fading over
/// `stagger.time`.
constexpr float YIELD_MUSCLE = 0.8f;

/// Whether role `b` follows role `a` along a limb or the spine: the part whose joint is `a`'s far
/// end.
bool nextAlong(uint32_t a, uint32_t b) {
  switch (a) {
    case ROLE_PELVIS:
    case ROLE_SPINE: return b == ROLE_SPINE || b == ROLE_CHEST;
    case ROLE_CHEST: return b == ROLE_NECK || b == ROLE_HEAD;
    case ROLE_NECK: return b == ROLE_HEAD;
    case ROLE_UPPER_ARM: return b == ROLE_LOWER_ARM;
    case ROLE_LOWER_ARM: return b == ROLE_HAND;
    case ROLE_THIGH: return b == ROLE_CALF;
    case ROLE_CALF: return b == ROLE_FOOT;
    default: return false;
  }
}

/// The first part of `role`, on `side` (0: any), hanging from `parent` (-1: anywhere), of rank
/// `from` or after; -1 for none.
int findPart(const Rig &rig, uint32_t role, float side, int parent, size_t from = 0) {
  for (size_t i = from; i < rig.parts.size(); ++i) {
    const RagdollPartState &p = rig.parts[i];
    if (p.role == role && (side == 0 || p.side == side) && (parent < 0 || p.parent == parent)) return int(i);
  }
  return -1;
}

/// The first part found of `roles`, in their order; `fallback` for none.
int findAny(const Rig &rig, std::initializer_list<uint32_t> roles, int fallback) {
  for (uint32_t role : roles)
    if (int at = findPart(rig, role, 0, -1); at >= 0) return at;
  return fallback;
}

/// Part `i`'s fixed numbers from its RAGDOLL words `p` and Jolt's part (its mass evened).
void readPart(RagdollPartState &part, const uint32_t *p, const RagdollSettings::Part &settings) {
  part.role = std::min(p[RAGDOLL_AT_ROLE], uint32_t(ROLE_OTHER));
  part.side = f32(p + RAGDOLL_AT_SIDE);
  part.mass = settings.mMassPropertiesOverride.mMass;
  part.centre = settings.GetShape()->GetCenterOfMass();
  const uint32_t *c = p + RAGDOLL_AT_CAPSULE;
  part.radius = std::max(f32(c), 1e-3f);
  Vec3 middle = vec3(c + 2), axis = quat(c + 5) * Vec3::sAxisY() * f32(c + 1);
  part.endA = middle + axis;
  part.endB = middle - axis;
  part.joint = vec3(p + RAGDOLL_AT_JOINT_ON_PART);
  part.bend = vec3(p + RAGDOLL_AT_JOINT_ON_PART + 6).NormalizedOr(Vec3::sAxisX());
  part.onParent = vec3(p + RAGDOLL_AT_JOINT_ON_PARENT);
  // Its far end: the capsule's end away from its joint, out by its radius.
  Vec3 end = (part.endA - part.joint).LengthSq() >= (part.endB - part.joint).LengthSq() ? part.endA : part.endB;
  part.tip = end + (end - part.joint).NormalizedOr(Vec3::sAxisY()) * part.radius;
}

/// The legs and arms of `rig`, left then right, with their lengths. A limb hangs from the body,
/// which its reflexes reach it from (the hip, the shoulder): the root, which hangs from none (rank
/// 0, `settle`), is never its first part.
void mapLimbs(Rig &rig) {
  Reflexes &r = rig.reflexes;
  for (int s = 0; s < 2; ++s) {
    float side = s ? 1.0f : -1.0f;
    Leg &leg = r.legs[s];
    leg.thigh = findPart(rig, ROLE_THIGH, side, -1, 1);
    leg.calf = leg.thigh < 0 ? -1 : findPart(rig, ROLE_CALF, side, leg.thigh);
    leg.foot = leg.calf < 0 ? -1 : findPart(rig, ROLE_FOOT, side, leg.calf);
    for (int i : {leg.thigh, leg.calf, leg.foot})
      if (i >= 0) rig.parts[i].leg = s;
    if (leg.calf >= 0) {
      leg.upper = (rig.parts[leg.thigh].tip - rig.parts[leg.thigh].joint).Length();
      leg.lower = (rig.parts[leg.calf].tip - rig.parts[leg.calf].joint).Length();
    }
    Arm &arm = r.arms[s];
    arm.upper = findPart(rig, ROLE_UPPER_ARM, side, -1, 1);
    arm.lower = arm.upper < 0 ? -1 : findPart(rig, ROLE_LOWER_ARM, side, arm.upper);
    arm.hand = arm.lower < 0 ? -1 : findPart(rig, ROLE_HAND, side, arm.lower);
    if (arm.lower >= 0) {
      arm.upperLength = (rig.parts[arm.upper].tip - rig.parts[arm.upper].joint).Length();
      arm.lowerLength = (rig.parts[arm.lower].tip - rig.parts[arm.lower].joint).Length();
      mapArm(rig, arm);
    }
  }
}

/// The body's front and right in its pelvis's frame, from the rest pose (the RAGDOLL at `w`): up
/// from the pelvis to the head, right from the left hip (or shoulder) to the right one, the front
/// up across right.
void mapFront(Rig &rig, const uint32_t *w) {
  Reflexes &r = rig.reflexes;
  auto rest = [&](int i) { return vec3(w + RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS + RAGDOLL_AT_REST); };
  auto pair = [&](int left, int right) { return left >= 0 && right >= 0 ? rest(right) - rest(left) : Vec3::sZero(); };
  Vec3 right = pair(r.legs[0].thigh, r.legs[1].thigh);
  if (right.IsNearZero()) right = pair(r.arms[0].upper, r.arms[1].upper);
  int top = r.head >= 0 ? r.head : r.chest;
  Vec3 up = (rest(top) - rest(r.pelvis)).NormalizedOr(Vec3::sAxisY());
  Vec3 front = up.Cross(right.NormalizedOr(Vec3::sAxisX())).NormalizedOr(Vec3::sAxisZ());
  auto restTurn = [&](int i) { return quat(w + RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS + RAGDOLL_AT_REST + 3); };
  Quat inverse = restTurn(r.pelvis).Conjugated();
  r.front = inverse * front;
  r.right = inverse * front.Cross(up).Normalized();
  if (r.head >= 0) r.face = restTurn(r.head).Conjugated() * front;
  r.chestHeight = rest(r.chest).GetY() - rig.low;
}

/// A hit's yield on the parts it struck: their muscle and hold let go, fading.
void yieldHits(Rig &rig, float dt) {
  for (RagdollPartState &part : rig.parts) {
    if (part.yield <= 0) continue;
    part.driveMuscle *= 1 - YIELD_MUSCLE * part.yield;
    part.driveHold *= 1 - part.yield;
    // What its hold lets go of weighs again: a struck limb hangs, it does not float.
    part.carry *= 1 - part.yield;
    part.yield = std::max(0.0f, part.yield - dt / rig.tuned[TUNE_STAGGER_TIME]);
  }
}

}  // namespace

void measureParts(Rig &rig) {
  if (rig.measured) return;
  rig.measured = true;
  rig.spun = false;
  Reflexes &r = rig.reflexes;
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  Vec3 sum = Vec3::sZero(), momentum = Vec3::sZero();
  bool asleep = true;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    BodyLockRead lock(locks, rig.ragdoll->GetBodyID(int(i)));
    if (!lock.Succeeded()) continue;
    const Body &body = lock.GetBody();
    part.now = Vec3(body.GetPosition());
    part.nowTurn = body.GetRotation();
    part.nowCentre = Vec3(body.GetCenterOfMassPosition());
    part.speed = body.GetLinearVelocity();
    part.spin = body.GetAngularVelocity();
    sum += part.nowCentre * part.mass;
    momentum += part.speed * part.mass;
    asleep = asleep && !body.IsActive();
  }
  rig.asleep = asleep;
  r.own = r.centre = sum / r.mass;
  r.ownVelocity = r.velocity = momentum / r.mass;
  r.aloft = r.balanced = false;
  // What it carries moves its centre of mass: the balance stands under both. A body jointed to
  // it twice — a rifle in both hands — weighs once; one its hands hold fast, as much as they bear.
  float mass = r.mass, weight = rig.carried.empty() ? 0.0f : world().system->GetGravity().Length() * world().fixedStep;
  Vec3 up = rig.carried.empty() ? Vec3::sZero() : upward();
  for (size_t k = 0; k < rig.carried.size(); ++k) {
    const Carried &carried = rig.carried[k];
    bool again = false;
    for (size_t j = 0; j < k; ++j) again = again || rig.carried[j].body == carried.body;
    if (again) continue;
    BodyLockRead lock(locks, carried.body);
    if (!lock.Succeeded() || !lock.GetBody().IsDynamic()) continue;
    float whole = 1 / lock.GetBody().GetMotionPropertiesUnchecked()->GetInverseMass();
    float load = carriedLoad(rig, carried.body, whole, up, weight);
    sum += Vec3(lock.GetBody().GetCenterOfMassPosition()) * load;
    momentum += lock.GetBody().GetLinearVelocity() * load;
    mass += load;
  }
  r.loaded = mass;
  if (mass > r.mass) {
    r.centre = sum / mass;
    r.velocity = momentum / mass;
  }
}

Vec3 bodySpin(Rig &rig) {
  Reflexes &r = rig.reflexes;
  measureParts(rig);
  if (rig.spun) return r.spin;
  rig.spun = true;
  Vec3 turning = Vec3::sZero();
  float inertia = 0;
  for (const RagdollPartState &part : rig.parts) {
    Vec3 arm = part.nowCentre - r.own;
    turning += arm.Cross(part.speed - r.ownVelocity) * part.mass;
    inertia += arm.LengthSq() * part.mass;
  }
  return r.spin = inertia > 1e-6f ? turning / inertia : Vec3::sZero();
}

bool reflexesRun(const Reflexes &r, uint32_t mode) {
  bool falls = r.brace > 0 || r.protectHead > 0 || r.writhe > 0 || r.windmill > 0 || r.overWall > 0;
  bool asked = r.targets.grabs != 0 || r.shot.time >= 0 || r.acts.live != 0;
  if (mode == RAGDOLL_LIMP) return falls || asked;
  // A head still turned from a look let go of turns back first, at its speed.
  bool posed = r.targets.looks || r.targets.aims != 0 || r.targets.lookTurned();
  return mode == RAGDOLL_ACTIVE && (falls || asked || posed || r.balance > 0 || r.stagger > 0);
}

void chooseController(Rig &rig) {
  // Asleep — let go of by the level of detail — it is paused: its controller waits as it is for
  // the mode it wakes in.
  if (rig.mode == RAGDOLL_ASLEEP) return;
  rig.controller = reflexesRun(rig.reflexes, rig.mode) ? reflexControl : nullptr;
}

bool reflexesAtRest(const Rig &rig) {
  const Reflexes &r = rig.reflexes;
  if (!(rig.status & RAGDOLL_STATUS_ASLEEP) || rig.redrive || rig.moving || r.swing >= 0 || r.headHit > 0 || r.guard > 0)
    return false;
  // A shot's reactions run on; so does a body held back at an edge, over a wall or on its knees.
  if (r.shot.time >= 0 || r.wallTime >= 0 || (r.bits & (RAGDOLL_STATUS_TEETERING | RAGDOLL_STATUS_KNEELING))) return false;
  // Its head or a hand still on its way to what the page asked, or a hand reaching for a body that
  // moves; an act that moves it.
  if (!r.targets.settled || grabMoves(rig) || actsMove(rig)) return false;
  // Fallen while it stood, its fall has yet to begin (`reflexControl`).
  bool fallen = rig.status & RAGDOLL_STATUS_FALLEN;
  bool steady = r.phase == Phase::Standing && !(r.bits & RAGDOLL_STATUS_STUMBLING) && !fallen;
  // Hanging still by its grips alone, nothing is left to drive either.
  bool hanging = r.phase == Phase::Falling && hangs(rig);
  if (!steady && !hanging && r.phase != Phase::Rested) return false;
  for (const RagdollPartState &part : rig.parts)
    if (part.yield > 0) return false;
  return true;
}

void mapReflexBody(Rig &rig, const uint32_t *w) {
  Reflexes &r = rig.reflexes;
  r = Reflexes{};
  std::vector<bool> ended(rig.parts.size(), false);
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    readPart(rig.parts[i], w + RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS, rig.settings->mParts[i]);
    r.mass += rig.parts[i].mass;
  }
  // A part's far end is its limb's next joint, where one hangs from it.
  for (size_t i = 1; i < rig.parts.size(); ++i) {
    int parent = rig.parts[i].parent;
    if (ended[parent] || !nextAlong(rig.parts[parent].role, rig.parts[i].role)) continue;
    rig.parts[parent].tip = rig.parts[i].onParent;
    ended[parent] = true;
  }
  r.pelvis = findAny(rig, {ROLE_PELVIS}, 0);
  r.chest = findAny(rig, {ROLE_CHEST, ROLE_SPINE}, r.pelvis);
  r.head = findAny(rig, {ROLE_HEAD, ROLE_NECK}, -1);
  mapLimbs(rig);
  mapFront(rig, w);
  mapMoments(rig, w);
}

void resetReflexes(Rig &rig) {
  Reflexes &r = rig.reflexes;
  r.phase = Phase::Standing;
  r.time = r.steady = r.unsupported = r.slow = r.still = r.stirred = r.headHit = r.guard = r.unbraced = 0;
  r.bits = 0;
  r.swing = r.last = -1;
  r.steps = 0;
  r.impactTime = r.headTime = -1;
  r.edged = r.circling = r.circled = false;
  r.backed = r.circle = r.reacting = 0;
  r.wallTime = -1;
  // No shot goes on, nor turns its stance from the animation's heading (`Shot::turned`).
  r.shot = Shot{};
  r.hips = r.taken = Vec3::sZero();
  // What its head and arms swept toward is where they stood then: asked again, they start anew.
  r.targets.aiming[0] = r.targets.aiming[1] = false;
  r.targets.lookYaw = r.targets.lookPitch = 0;
  // Where it is put, its feet stand anew — at its animation's level — and how far its animation
  // holds them over the ground is read again.
  for (Leg &leg : r.legs) {
    leg.planted = false;
    leg.hang = 1;
  }
  r.clear = -1;
  r.level = 0;
  for (RagdollPartState &part : rig.parts) part.yield = 0;
  rig.aimed = false;
}

void setReflexes(Rig &rig, const uint32_t *w, uint32_t was) {
  Reflexes &r = rig.reflexes;
  float *strengths[] = {&r.balance, &r.brace, &r.protectHead, &r.writhe, &r.stagger, &r.teeter, &r.overWall, &r.windmill};
  for (uint32_t k = 0; k < 8; ++k) *strengths[k] = Clamp(f32(w + RAGDOLL_REFLEX_BALANCE + k), 0.0f, 1.0f);
  // Asleep — let go of by the level of detail — it is paused: its controller and its reflexes'
  // phase wait as they are for the mode it wakes in, a fall told once.
  if (rig.mode == RAGDOLL_ASLEEP) return;
  chooseController(rig);
  // Taken from the animation, or given back to it, or the reflexes off: it stands where it is.
  if (!rig.controller || (was == RAGDOLL_ANIMATED && rig.mode != was)) resetReflexes(rig);
}

bool ragdollReacts(uint32_t index) {
  const Slot &slot = world().slots[index];
  const Rig *rig = slot.part ? rigAt(slot.rig) : nullptr;
  return rig && rig->controller;
}

void noteRagdollHit(uint32_t index, Vec3 impulse, bool struckByBody) {
  Rig *rig = rigAt(world().slots[index].rig);
  if (!rig || !rig->controller) return;
  Reflexes &r = rig->reflexes;
  int struck = 0;
  while (rig->parts[struck].slot != index) ++struck;
  // The part struck and every part hanging from it, by their parents, which come first.
  std::vector<RagdollPartState> &parts = rig->parts;
  auto under = [&](int i) {
    while (i > struck) i = parts[i].parent;
    return i == struck;
  };
  float mass = 0;
  for (int i = struck; i < int(parts.size()); ++i)
    if (under(i)) mass += parts[i].mass;
  // A full yield's blow: `stagger.speed` given to the part and those hanging from it.
  float blow = impulse.Length(), full = mass * rig->tuned[TUNE_STAGGER_SPEED];
  // A body striking it moves it less than `stagger.struck` of a full yield: a touch — a foot set on
  // a crate, a hand brushing a passing body —, no hit.
  if (struckByBody && blow < rig->tuned[TUNE_STAGGER_STRUCK] * full) return;
  // Hit at rest, its reflexes answer in this very step (`reflexesAtRest`).
  rig->redrive = true;
  float yield = r.stagger * std::min(1.0f, blow / full);
  for (int i = struck; i < int(parts.size()); ++i)
    if (under(i)) parts[i].yield = std::max(parts[i].yield, yield);
  if (r.protectHead > 0 && (parts[struck].role == ROLE_HEAD || parts[struck].role == ROLE_NECK)) {
    // A guard up or coming up stays up; else it comes a reaction after the first hit, however many
    // follow before it is up.
    if (r.headHit <= HEAD_HIT_TIME) r.headHit = HEAD_HIT_TIME + (r.guard > 0 || r.headHit > 0 ? 0.0f : reactionOf(*rig));
    r.hitFrom = -impulse.NormalizedOr(Vec3::sZero());
  }
}

void reflexControl(Rig &rig, float dt) {
  followPose(rig, dt);
  Reflexes &r = rig.reflexes;
  // Nothing left for the reflexes — a shot over, a grip let go of, a head turned back —: the pose
  // follower drives it from this step on (`wakeRig`).
  if (!reflexesRun(r, rig.mode)) return wakeRig(rig);
  ++reflexVisits;
  measureParts(rig);
  r.clock += dt;
  r.time += dt;
  r.headHit = std::max(0.0f, r.headHit - dt);
  r.aimedLast = rig.aimed;
  rig.aimed = false;
  r.circled = r.circling;
  r.circling = false;
  r.fold = r.crouch = 0;
  if (r.shot.time >= 0) shotStep(rig, dt);
  // What it is asked to do beyond its reflexes (`ragdollActs.h`): what its acts ask of this step.
  bool acting = r.acts.live != 0;
  if (acting) actsBegin(rig, dt);
  // A limp ragdoll falls; so does one fallen while it stood — its balance off, or its legs the
  // animation's —: its fall's reflexes run, then it lies, rests and may get up.
  bool down = rig.mode == RAGDOLL_LIMP || (rig.status & RAGDOLL_STATUS_FALLEN);
  if (r.phase == Phase::Standing && down) loseBalance(rig);
  // Weightless, it neither stands, lands nor lies: it floats.
  if (r.acts.floats) floatBody(rig);
  else {
    if (r.phase == Phase::Standing) stand(rig, dt);
    // The step its balance is lost its fall begins: nothing holds it to the animation it left.
    if (r.phase == Phase::Falling) fall(rig, dt);
    else if (r.phase != Phase::Standing) {
      lie(rig, dt, rig.asleep);
      // Lying, its head and hands reach for nothing: what was asked waits for it to stand.
      r.targets.settled = true;
    }
    // Off its feet, its acts pose it over the fall's own and the pose it lies in.
    if (acting && r.phase != Phase::Standing) poseActs(rig, Pose::Loose);
  }
  // Its aims let go of, a part the animation moves goes back onto its target, then stops there.
  if (r.aimedLast && !rig.aimed) rig.moving = std::max(rig.moving, 2u);
  if (acting) actsEnd(rig, dt);
  yieldHits(rig, dt);
}

}  // namespace trillion

extern "C" {

/// Steps a ragdoll's reflexes ran since the module started: a diagnostic count.
uint32_t jolt_reflex_visits() { return trillion::reflexVisits; }

}  // extern "C"
