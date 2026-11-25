// The reflexes' frame (`ragdollReflexes.h`): the body they read — found by role and side at the
// make —, what each step measures of it, the phase it runs, a hit's stagger, and the strengths a
// drive sets. Word layouts: `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "contacts.h"
#include "ragdoll.h"
#include "ragdollArms.h"
#include "ragdollShared.h"
#include "ragdollStep.h"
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

/// Part `i`'s fixed numbers from its RAGDOLL words `p` and Jolt's part (its mass as made).
void readPart(RagdollPartState &part, const uint32_t *p, const RagdollSettings::Part &settings) {
  part.role = std::min(p[RAGDOLL_AT_ROLE], uint32_t(ROLE_OTHER));
  part.side = f32(p + RAGDOLL_AT_SIDE);
  part.mass = settings.mMassPropertiesOverride.mMass;
  Mat44 axes;
  Vec3 moments;
  part.turning = settings.mMassPropertiesOverride.DecomposePrincipalMomentsOfInertia(axes, moments) ? moments.ReduceMax() : 0.0f;
  part.centre = settings.GetShape()->GetCenterOfMass();
  const uint32_t *c = p + RAGDOLL_AT_CAPSULE;
  part.radius = capsuleRadius(c);
  Vec3 middle = vec3(c + 2), axis = quat(c + 5) * Vec3::sAxisY() * f32(c + 1);
  part.endA = middle + axis;
  part.endB = middle - axis;
  part.joint = vec3(p + RAGDOLL_AT_JOINT_ON_PART);
  part.bend = vec3(p + RAGDOLL_AT_JOINT_ON_PART + 6).NormalizedOr(Vec3::sAxisX());
  part.onParent = vec3(p + RAGDOLL_AT_JOINT_ON_PARENT);
  part.restAt = vec3(p + RAGDOLL_AT_REST);
  part.restTurn = quat(p + RAGDOLL_AT_REST + 3);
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
    float side = signOf(s);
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
    if (leg.foot >= 0) limitsOf(rig.parts[leg.foot], rig.footLimits[s]);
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
  countLimbs(rig);
}

/// The body's front, right and up in its pelvis's frame, from the rest pose
/// (`RagdollPartState::restAt`): up from the pelvis to the head, right from the left hip (or
/// shoulder) to the right one, the front up across right, the right made square to both, and the
/// up read back across them: the frame the reflexes turn with the pelvis.
void mapFront(Rig &rig) {
  Reflexes &r = rig.reflexes;
  auto rest = [&](int i) { return rig.parts[size_t(i)].restAt; };
  auto pair = [&](int left, int right) { return left >= 0 && right >= 0 ? rest(right) - rest(left) : Vec3::sZero(); };
  Vec3 right = pair(r.legs[0].thigh, r.legs[1].thigh);
  if (right.IsNearZero()) right = pair(r.arms[0].upper, r.arms[1].upper);
  int top = r.head >= 0 ? r.head : r.chest;
  Vec3 up = (rest(top) - rest(r.pelvis)).NormalizedOr(Vec3::sAxisY());
  Vec3 front = up.Cross(right.NormalizedOr(Vec3::sAxisX())).NormalizedOr(Vec3::sAxisZ());
  Quat inverse = rig.parts[size_t(r.pelvis)].restTurn.Conjugated();
  r.front = inverse * front;
  r.right = inverse * front.Cross(up).Normalized();
  r.up = r.right.Cross(r.front);
  if (r.head >= 0) r.face = rig.parts[size_t(r.head)].restTurn.Conjugated() * front;
}

/// A hit's yield on the parts it struck: their muscle — `stagger.muscle` of it at a full yield —
/// and their hold let go, fading; whether one still yields, noted (`Reflexes::yielding`).
void yieldHits(Rig &rig, float dt) {
  // A bullet's wounds give as a hit does, and its wear takes from every part (`bullet`): read only
  // for a body a shot wounds, on their own clock — healed, it is wounded no more.
  Reflexes &r = rig.reflexes;
  Shot &shot = r.shot;
  float left = shot.wounded ? woundLeft(rig, shot) : 0.0f, worn = shot.worn * left;
  if (shot.wounded && (shot.woundTime += dt) > rig.tuned[TUNE_BULLET_WEAK] + rig.tuned[TUNE_BULLET_RECOVER]) shot.wounded = false;
  r.yielding = false;
  for (RagdollPartState &part : rig.parts) {
    float yield = left > 0 ? std::max(part.yield, part.wound * left) : part.yield;
    if (yield <= 0 && worn <= 0) continue;
    part.driveMuscle *= (1 - rig.tuned[TUNE_STAGGER_MUSCLE] * yield) * (1 - worn);
    part.driveHold *= (1 - yield) * (1 - worn);
    // What its hold lets go of weighs again: a struck limb hangs, it does not float.
    part.carry *= 1 - yield;
    part.yield = std::max(0.0f, part.yield - dt / rig.tuned[TUNE_STAGGER_TIME]);
    r.yielding = r.yielding || part.yield > 0;
  }
}

/// How much of a body's blow on `rig`'s part `struck`, pushing it along `impulse`, its reflexes
/// feel by who brought it, `bump.share` of the way from the whole blow (none: the whole, as made) to
/// the striker's share: that body's speed into the part, `striker`, over the floor the ragdoll
/// stands on (`Reflexes::floorVelocity`), over the speed the two closed at — the part's own as this
/// step measured it —: none of a body the part runs into, all of one striking it as it stands, the
/// same on a moving deck as on the ground.
float strikersShare(const Rig &rig, int struck, Vec3 impulse, float striker) {
  float share = rig.tuned[TUNE_BUMP_SHARE];
  if (share <= 0) return 1;
  Vec3 into = impulse.NormalizedOr(Vec3::sZero());
  float closing = striker - rig.parts[struck].speed.Dot(into), own = striker - rig.reflexes.floorVelocity.Dot(into);
  float brought = closing > 0 ? Clamp(own / closing, 0.0f, 1.0f) : 0.0f;
  return 1 - share * (1 - brought);
}

}  // namespace

void countLimbs(Rig &rig) {
  Reflexes &r = rig.reflexes;
  rig.passive = r.legs[0].calf >= 0 && r.legs[1].calf >= 0 ? 0u : uint32_t(RAGDOLL_STATUS_PASSIVE);
  r.trunkJoints = int(std::count_if(rig.parts.begin(), rig.parts.end(), trunkJoint));
  r.neckJoints = int(std::count_if(rig.parts.begin(), rig.parts.end(), [](const RagdollPartState &part) {
    return part.parent >= 0 && (part.role == ROLE_NECK || part.role == ROLE_HEAD) && !part.torn;
  }));
}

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
  // it twice — a rifle in both hands — weighs once; one its hands hold fast, as much as they bear;
  // another ragdoll's part its hand holds, as much as its grip bears of that whole ragdoll.
  float mass = r.mass, weight = rig.carried.empty() ? 0.0f : world().system->GetGravity().Length() * world().fixedStep;
  Vec3 up = rig.carried.empty() ? Vec3::sZero() : upward();
  for (size_t k = 0; k < rig.carried.size(); ++k) {
    Carried &carried = rig.carried[k];
    carried.load = 0;
    bool again = false;
    for (size_t j = 0; j < k; ++j) again = again || rig.carried[j].body == carried.body;
    // On a part torn off, what it holds went with it (`ragdollTear.cpp`).
    if (again || (carried.part >= 0 && rig.parts[size_t(carried.part)].torn)) continue;
    BodyLockRead lock(locks, carried.body);
    if (!lock.Succeeded() || !lock.GetBody().IsDynamic()) continue;
    const Rig *other = carried.rig != NO_RIG ? rigAt(carried.rig) : nullptr;
    float whole = other ? other->reflexes.mass : 1 / lock.GetBody().GetMotionPropertiesUnchecked()->GetInverseMass();
    carried.load = carriedLoad(rig, carried.body, whole, up, weight);
    carried.at = Vec3(lock.GetBody().GetCenterOfMassPosition());
    sum += carried.at * carried.load;
    momentum += lock.GetBody().GetLinearVelocity() * carried.load;
    mass += carried.load;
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
  // Nothing posing it (`unposed`), it stays the reflexes' till that ends: the pose follower would
  // drive it back toward its animation.
  bool asked = r.targets.grabs != 0 || r.shot.time >= 0 || unposed(r) || r.acts.live.any();
  if (mode == RAGDOLL_LIMP) return falls || asked;
  // A head still turned from a look let go of turns back first, at its speed; a wound's give and
  // its wear run on their own clock (`yieldHits`) once the shot's reactions are over.
  bool posed = r.targets.looks || r.targets.aims != 0 || r.targets.lookTurned();
  return mode == RAGDOLL_ACTIVE && (falls || asked || posed || r.balance > 0 || r.stagger > 0 || r.shot.wounded);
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
  // A shot's reactions run on, and its wounds heal on their own clock; so does a body held back at
  // an edge, over a wall or on its knees.
  if (r.shot.time >= 0 || r.shot.wounded || r.wallTime >= 0 || (r.bits & (RAGDOLL_STATUS_TEETERING | RAGDOLL_STATUS_KNEELING))) return false;
  // Its head or a hand still on its way to what the page asked, or a hand reaching for a body that
  // moves; an act that moves it.
  if (!r.targets.settled || grabMoves(rig) || actsMove(rig)) return false;
  // Fallen while it stood, its fall has yet to begin (`reflexControl`).
  bool fallen = rig.status & RAGDOLL_STATUS_FALLEN;
  bool steady = r.phase == Phase::Standing && !(r.bits & RAGDOLL_STATUS_STUMBLING) && !fallen;
  // Hanging still by its grips alone, nothing is left to drive either.
  bool hanging = r.phase == Phase::Falling && hangs(rig);
  // A hit's yield still fading (`Reflexes::yielding`).
  return (steady || hanging || r.phase == Phase::Rested) && !r.yielding;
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
  mapFront(rig);
  mapMoments(rig);
}

void resetReflexes(Rig &rig) {
  Reflexes &r = rig.reflexes;
  r.phase = Phase::Standing;
  // Where it is put, its feet stand anew — at its animation's level, on no floor, minding no
  // footing (`forgetStance`) — and how far its animation holds them over the ground is read again.
  forgetStance(rig);
  r.steady = r.unsupported = r.still = r.stirred = r.headHit = 0;
  r.bits = 0;
  r.last = -1;
  r.steps = 0;
  r.impactTime = r.headTime = -1;
  r.circling = r.circled = false;
  r.twistWay = r.twistTime = 0;
  r.wallTime = -1;
  // No shot goes on, nor turns its stance from the animation's heading (`Shot::turned`): its
  // wounds alone heal on, on their own clock (`yieldHits`).
  Shot shot = r.shot;
  r.shot = Shot{};
  r.shot.wounded = shot.wounded;
  r.shot.worn = shot.worn;
  r.shot.woundTime = shot.woundTime;
  // What its head and arms swept toward is where they stood then: asked again, they start anew.
  r.targets.aiming[0] = r.targets.aiming[1] = false;
  r.targets.lookYaw = r.targets.lookPitch = 0;
  for (Leg &leg : r.legs) leg.hang = 1;
  r.clear = 0;
  for (RagdollPartState &part : rig.parts) part.yield = 0;
  r.yielding = false;
}

void setReflexes(Rig &rig, const uint32_t *w, uint32_t was) {
  Reflexes &r = rig.reflexes;
  float *strengths[] = {&r.balance, &r.brace, &r.protectHead, &r.writhe, &r.stagger, &r.teeter, &r.overWall, &r.windmill};
  for (uint32_t k = 0; k < 8; ++k) *strengths[k] = Clamp(f32(w + RAGDOLL_REFLEX_BALANCE + k), 0.0f, 1.0f);
  readFall(rig);
  // Asleep — let go of by the level of detail — it is paused: its controller and its reflexes'
  // phase wait as they are for the mode it wakes in, a fall told once.
  if (rig.mode == RAGDOLL_ASLEEP) return;
  // Taken from the animation, what it let go of meanwhile is over (`settleActs`).
  bool taken = was == RAGDOLL_ANIMATED && rig.mode != was;
  if (taken && r.acts.live.any()) settleActs(rig);
  chooseController(rig);
  // Taken from the animation, or given back to it, or the reflexes off: it stands where it is.
  if (!rig.controller || taken) resetReflexes(rig);
}

bool ragdollReacts(uint32_t index, ObjectLayer by) {
  const Rig *rig = rigOfSlot(index);
  return rig && rig->controller && (rig->struckBy == ~uint64_t(0) || (rig->struckBy & filterOf(by).bit()) != 0);
}

float ragdollStruckMass(uint32_t index) {
  const Rig *rig = rigOfSlot(index);
  return rig ? hangingMass(rig->parts, rankOfSlot(*rig, index)) : 0.0f;
}

void noteRagdollHit(uint32_t index, Vec3 impulse, bool struckByBody, float striker, uint32_t by) {
  Rig *rig = rigOfSlot(index);
  if (!rig || !rig->controller) return;
  Reflexes &r = rig->reflexes;
  int struck = rankOfSlot(*rig, index);
  // A part torn off is the body's no more (`ragdollTear.cpp`): a blow on it is no hit.
  if (rig->parts[size_t(struck)].torn) return;
  // The part struck and every part hanging from it.
  std::vector<RagdollPartState> &parts = rig->parts;
  float mass = hangingMass(parts, struck);
  // A full yield's blow: `stagger.speed` given to the part and those hanging from it. A body
  // striking it moves it less than `stagger.struck` of it: a touch — a foot set on a crate, a hand
  // brushing a passing body —, no hit, nor a sweep.
  float push = impulse.Length(), full = mass * rig->tuned[TUNE_STAGGER_SPEED], least = rig->tuned[TUNE_STAGGER_STRUCK] * full;
  if (struckByBody && push < least) return;
  // Low on a planted leg, past what its sole's friction holds, the blow sweeps the sole off its
  // plant (`slip.sweep`), whoever brought it.
  sweepSole(*rig, struck, impulse);
  // Of a body's, what its reflexes feel of it: `bump.felt` of the share that body brought.
  float blow = struckByBody ? push * rig->tuned[TUNE_BUMP_FELT] * strikersShare(*rig, struck, impulse, striker) : push;
  if (struckByBody && (blow <= 0 || blow < least)) return;
  // A body's blow it answers is told to a page that listens (RAGDOLL_COLLISION's `struck`): the
  // part, what struck it and the impulse it took; one the event buffer cannot take is counted.
  if (struckByBody && rig->tellsBlows && !pushEvent(EVENT_STRUCK, world().slots[index].engine, by, push, Vec3::sZero()))
    ++world().dropped;
  // Hit at rest, its reflexes answer in this very step (`reflexesAtRest`).
  rig->redrive = true;
  float yield = r.stagger * std::min(1.0f, blow / full);
  for (int i = struck; i < int(parts.size()); ++i)
    if (hangsFrom(parts, i, struck)) parts[i].yield = std::max(parts[i].yield, yield);
  if (r.protectHead > 0 && (parts[struck].role == ROLE_HEAD || parts[struck].role == ROLE_NECK)) {
    // A guard up or coming up stays up; else it comes a reaction after the first hit, however many
    // follow before it is up.
    float guards = rig->tuned[TUNE_FALL_HEAD_GUARD];
    if (r.headHit <= guards) r.headHit = guards + (r.guard > 0 || r.headHit > 0 ? 0.0f : reactionOf(*rig));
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
  r.pushed = Vec3::sZero();
  if (r.shot.time >= 0) shotStep(rig, dt);
  // What it is asked to do beyond its reflexes (`ragdollActs.h`): what its acts ask of this step.
  bool acting = r.acts.live.any();
  if (acting) actsBegin(rig, dt);
  // A limp ragdoll falls; so does one fallen while it stood — its balance off, or its legs the
  // animation's —: its fall's reflexes run, then it lies, rests and may get up.
  bool down = rig.mode == RAGDOLL_LIMP || (rig.status & RAGDOLL_STATUS_FALLEN);
  if (r.phase == Phase::Standing && down) loseBalance(rig);
  // Weightless, it neither stands, lands nor lies: it floats.
  if (r.acts.floats) floatBody(rig);
  else {
    if (r.phase == Phase::Standing) stand(rig, dt);
    // The step its balance is lost its fall begins: nothing holds it to the animation it left; the
    // step a trained landing stands it again (`ragdollRoll.cpp`) its balance holds it.
    if (r.phase == Phase::Falling) {
      fall(rig, dt);
      if (r.phase == Phase::Standing) stand(rig, dt);
    } else if (r.phase != Phase::Standing) {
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
  // On its feet, what it carries weighs on its trunk as on its arms, by the muscle its hits leave it
  // (`bearOnTrunk`).
  if (r.phase == Phase::Standing && !r.acts.floats && !rig.carried.empty()) bearOnTrunk(rig);
}

}  // namespace trillion

extern "C" {

/// Steps a ragdoll's reflexes ran since the module started: a diagnostic count.
uint32_t jolt_reflex_visits() { return trillion::reflexVisits; }

}  // extern "C"
