// The world's ragdolls (`ragdoll.h`): made by the page's RAGDOLL over its body slots with Jolt's own
// ragdoll — the parts' masses evened along each chain (`RagdollSettings::Stabilize`), a part kept
// off its parent and off the parts it overlaps at rest (`DisableParentChildCollisions`) —, driven by
// RAGDOLL_DRIVE and RAGDOLL_POSE (`ragdollDrive.cpp`), written back after each step. A part's body
// is an ordinary slot to the rest of the module — contacts, queries, joints —, but its pose goes in
// its ragdoll's record, never in the pose buffer (`report.cpp`). Word layouts:
// `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "ragdoll.h"
#include "contacts.h"
#include "ragdollShared.h"
#include "words.h"

#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Collision/Shape/CapsuleShape.h>
#include <Jolt/Physics/Collision/Shape/RotatedTranslatedShape.h>
#include <Jolt/Physics/Collision/Shape/SphereShape.h>
#include <Jolt/Physics/Constraints/SwingTwistConstraint.h>
#include <Jolt/Skeleton/Skeleton.h>

#include <algorithm>
#include <cmath>

using namespace JPH;

namespace trillion {

namespace {

/// Writes of a resting ragdoll's state before it goes quiet until it moves (`vehicles.cpp`'s rule).
constexpr uint32_t REST_WRITES = 2;
/// The friction torque of a joint with no motor, as a share of its load: a plain ragdoll's limbs
/// come to rest rather than swinging on.
constexpr float LIMP_FRICTION = 0.02f;

std::vector<Rig> rigs;
/** After a step, the ragdolls' state (`RAGDOLL_STATE_WORDS`, `PART_POSE_WORDS` a part). */
std::vector<uint32_t> state;

/// The capsule of the part at `p` (`RAGDOLL_PART_WORDS`) placed in its bone's frame; a sphere for a
/// half height of 0.
RefConst<Shape> capsuleOf(const uint32_t *p) {
  const uint32_t *c = p + RAGDOLL_AT_CAPSULE;
  float radius = std::max(f32(c), 1e-3f), half = f32(c + 1);
  RefConst<Shape> round = half > 0 ? RefConst<Shape>(new CapsuleShape(half, radius)) : RefConst<Shape>(new SphereShape(radius));
  return new RotatedTranslatedShape(vec3(c + 2), quat(c + 5), round);
}

/// The joint of the part at `p` to its parent, each frame given in its body's frame and set about
/// its centre of mass (`LocalToBodyCOM`): `parent` and `part` are their shapes' centres; its limits
/// `state`'s (`readLimits`).
Ref<SwingTwistConstraintSettings> jointOf(const uint32_t *p, Vec3 parent, Vec3 part, const RagdollPartState &state) {
  const uint32_t *a = p + RAGDOLL_AT_JOINT_ON_PARENT, *b = p + RAGDOLL_AT_JOINT_ON_PART;
  Ref<SwingTwistConstraintSettings> joint = new SwingTwistConstraintSettings;
  joint->mSpace = EConstraintSpace::LocalToBodyCOM;
  joint->mPosition1 = RVec3(vec3(a) - parent);
  joint->mTwistAxis1 = vec3(a + 3).NormalizedOr(Vec3::sAxisY());
  joint->mPlaneAxis1 = vec3(a + 6).NormalizedOr(Vec3::sAxisX());
  joint->mPosition2 = RVec3(vec3(b) - part);
  joint->mTwistAxis2 = vec3(b + 3).NormalizedOr(Vec3::sAxisY());
  joint->mPlaneAxis2 = vec3(b + 6).NormalizedOr(Vec3::sAxisX());
  // The contract's cones are named by the axis the part turns about (`RagdollJoint`): `normal half
  // cone` about the normal axis, `plane half cone` about the plane axis. Jolt names them by the
  // plane the twist axis swings in: its plane half cone is the turn about the normal axis (swing
  // y), its normal one the turn about the plane axis (swing z) — a hinge about the plane axis is
  // its normal cone (`RagdollLoader.cpp`).
  joint->mPlaneHalfConeAngle = state.aboutNormal;
  joint->mNormalHalfConeAngle = state.aboutPlane;
  joint->mTwistMinAngle = state.twistMin;
  joint->mTwistMaxAngle = state.twistMax;
  return joint;
}

/// A part's frame in a RAGDOLL part, at `w`: position, then turn.
Mat44 frameAt(const uint32_t *w) { return Mat44::sRotationTranslation(quat(w + 3), vec3(w)); }

/// Each joint's load (`RagdollPartState::load`): its subtree's weight times each part's distance
/// from the joint at rest; the height of the parts' lowest point at rest (`Rig::low`), and the
/// root's height above it (`Rig::stand`).
void measureLoads(Rig &rig, const uint32_t *w, const std::vector<Mat44> &rest) {
  const RagdollSettings &settings = *rig.settings;
  rig.low = rest[0].GetTranslation().GetY();
  for (size_t i = rig.parts.size(); i-- > 0;) {
    const uint32_t *p = w + RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS;
    Vec3 joint = rest[i] * vec3(p + RAGDOLL_AT_JOINT_ON_PART);
    const Shape *shape = settings.mParts[i].GetShape();
    rig.low = std::min(rig.low, shape->GetWorldSpaceBounds(rest[i].PreTranslated(shape->GetCenterOfMass()), Vec3::sReplicate(1.0f)).mMin.GetY());
    for (size_t j = i; j < rig.parts.size(); ++j) {
      bool below = j == i;
      for (int k = rig.parts[j].parent; !below && k >= int(i); k = rig.parts[k].parent) below = k == int(i);
      if (!below) continue;
      const RagdollSettings::Part &part = settings.mParts[j];
      Vec3 centre = rest[j] * part.GetShape()->GetCenterOfMass();
      rig.parts[i].load += STANDARD_GRAVITY * part.GetMassProperties().mMass * (centre - joint).Length();
    }
  }
  rig.stand = rest[0].GetTranslation().GetY() - rig.low;
}

/// Half the narrowest range `state`'s joint turns freely in, radians — a cone's half angle, half
/// its twist's span —, the ones Jolt holds locked left out; 0 with every one locked.
float softRoom(const RagdollPartState &state) {
  float room = 0;
  for (float half : {state.aboutNormal, state.aboutPlane, 0.5f * (state.twistMax - state.twistMin)})
    if (half >= LOCKED_ANGLE && (room == 0 || half < room)) room = half;
  return room;
}

/// `state`'s limits from the four floats at `l` — `normal half cone, plane half cone, twist min,
/// twist max`, each within a half turn — and its soft limit from the three at `soft`; whether it has
/// one. What its joint is made with (RAGDOLL), or set to in place (RAGDOLL_LIMITS).
bool readLimits(RagdollPartState &state, const uint32_t *l, const uint32_t *soft) {
  state.aboutNormal = Clamp(f32(l), 0.0f, JPH_PI), state.aboutPlane = Clamp(f32(l + 1), 0.0f, JPH_PI);
  state.sineNormal = std::sin(0.5f * state.aboutNormal), state.sinePlane = std::sin(0.5f * state.aboutPlane);
  state.twistMin = Clamp(f32(l + 2), -JPH_PI, JPH_PI);
  state.twistMax = Clamp(f32(l + 3), state.twistMin, JPH_PI);
  // Its soft limit: a margin no wider than half its narrowest free range — a range's two ends
  // never push at once —, the spring's rate from its Hz.
  state.softMargin = std::min(std::max(f32(soft), 0.0f), softRoom(state));
  state.softOmega = 2 * JPH_PI * std::max(f32(soft + 1), 0.0f);
  state.softDamping = std::max(f32(soft + 2), 0.0f);
  if (state.softOmega <= 0) state.softMargin = 0;
  return state.softMargin > 0;
}

/// Jolt's ragdoll settings of the RAGDOLL at `w`; false for parts out of order (a parent after its
/// child, or a second root).
bool settle(Rig &rig, const uint32_t *w) {
  uint32_t count = w[2];
  rig.settings = new RagdollSettings;
  Ref<Skeleton> skeleton = new Skeleton;
  rig.settings->mSkeleton = skeleton;
  rig.settings->mParts.resize(count);
  rig.parts.assign(count, {});
  std::vector<Mat44> rest(count);
  for (uint32_t i = 0; i < count; ++i) {
    const uint32_t *p = w + RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS;
    int parent = p[RAGDOLL_AT_PARENT] == MISS ? -1 : int(p[RAGDOLL_AT_PARENT]);
    if (i == 0 ? parent != -1 : parent < 0 || parent >= int(i)) return false;
    skeleton->AddJoint("", parent);
    RagdollSettings::Part &part = rig.settings->mParts[i];
    part.SetShape(capsuleOf(p));
    part.mPosition = RVec3(vec3(p + RAGDOLL_AT_NOW));
    part.mRotation = quat(p + RAGDOLL_AT_NOW + 3);
    part.mMotionType = EMotionType::Dynamic;
    part.mObjectLayer = ObjectLayer(w[3]);
    part.mOverrideMassProperties = EOverrideMassProperties::CalculateInertia;
    part.mMassPropertiesOverride.mMass = std::max(f32(p + RAGDOLL_AT_MASS), 1e-3f);
    rest[i] = frameAt(p + RAGDOLL_AT_REST);
    RagdollPartState &state = rig.parts[i];
    state.parent = parent;
    // Its targets where the animation holds it, its body where it stands: apart for a ragdoll made
    // again where its bodies stood, whose fall is measured from them all the same.
    state.to = state.at = state.before = vec3(p + RAGDOLL_AT_TARGET);
    state.toTurn = state.atTurn = state.beforeTurn = quat(p + RAGDOLL_AT_TARGET + 3);
    if (parent < 0) continue;
    if (readLimits(state, p + RAGDOLL_AT_LIMITS, p + RAGDOLL_AT_SOFT)) rig.soft = true;
    Vec3 parentCentre = rig.settings->mParts[parent].GetShape()->GetCenterOfMass();
    part.mToParent = jointOf(p, parentCentre, part.GetShape()->GetCenterOfMass(), state);
  }
  rig.settings->Stabilize();
  rig.settings->DisableParentChildCollisions(rest.data());
  rig.settings->CalculateBodyIndexToConstraintIndex();
  rig.settings->CalculateConstraintPriorities();
  measureLoads(rig, w, rest);
  for (uint32_t i = 1; i < count; ++i) {
    TwoBodyConstraintSettings &joint = *rig.settings->mParts[i].mToParent;
    static_cast<SwingTwistConstraintSettings &>(joint).mMaxFrictionTorque = LIMP_FRICTION * rig.parts[i].load;
  }
  mapReflexBody(rig, w);
  return true;
}

/// Makes the ragdoll of the RAGDOLL at `w`, its parts in the page's body slots; false on a bad
/// command (`world().error` set).
bool make(const uint32_t *w) {
  World &world = trillion::world();
  uint32_t index = w[1] & INDEX_MASK, count = w[2];
  if (count == 0 || !filterOf(w[3]).defined) return (world.error = BAD_COMMAND, false);
  for (uint32_t i = 0; i < count; ++i) {
    uint32_t slot = w[RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS] & INDEX_MASK;
    if (slot >= world.slots.size() || world.slots[slot].used || world.slots[slot].refused) return (world.error = BAD_COMMAND, false);
  }
  if (index >= rigs.size()) rigs.resize(index + 1);
  Rig &rig = rigs[index];
  // The page takes a ragdoll out (its parts' REMOVE) before its id is given again.
  if (rig.ragdoll) return (world.error = BAD_COMMAND, false);
  if (!settle(rig, w)) return (rig = Rig{}, world.error = BAD_COMMAND, false);
  rig.ragdoll = rig.settings->CreateRagdoll(CollisionGroup::GroupID(index), 0, world.system);
  if (!rig.ragdoll) return (rig = Rig{}, world.error = BODY_LIMIT, false);
  rig.id = w[1];
  std::copy(TUNE_DEFAULT, TUNE_DEFAULT + TUNE_COUNT, rig.tuned);
  for (uint32_t i = 1; i < count; ++i)
    rig.parts[i].constraint = static_cast<SwingTwistConstraint *>(rig.ragdoll->GetConstraint(rig.settings->GetConstraintIndexForBodyIndex(int(i))));
  BodyInterface &bodies = world.system->GetBodyInterfaceNoLock();
  for (uint32_t i = 0; i < count; ++i) {
    uint32_t engine = w[RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS];
    BodyID id = rig.ragdoll->GetBodyID(int(i));
    bodies.SetUserData(id, engine);
    world.engineOf[id.GetIndex()] = engine;
    Slot &slot = world.slots[engine & INDEX_MASK];
    slot = {};
    slot.id = id;
    slot.engine = engine;
    slot.used = slot.part = true;
    slot.rig = index;
    rig.parts[i].slot = engine & INDEX_MASK;
  }
  rig.ragdoll->AddToPhysicsSystem(EActivation::DontActivate, false);
  // Made again where it lay at rest (the status it had, RAGDOLL's last head word), it lies on.
  lieAtRest(rig, w[4]);
  return true;
}

/// Puts every part of `rig` on its target at once, still: the page carried its model, or the
/// animation takes the ragdoll back.
void placeAll(Rig &rig) {
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    RagdollPartState &part = rig.parts[i];
    part.at = part.before = part.to;
    part.atTurn = part.beforeTurn = part.toTurn;
    BodyID id = rig.ragdoll->GetBodyID(int(i));
    bodies.SetPositionAndRotation(id, RVec3(part.at), part.atTurn, EActivation::DontActivate);
    bodies.SetLinearAndAngularVelocity(id, Vec3::sZero(), Vec3::sZero());
  }
  rig.left = 0;
  // On its targets it has not fallen: its reflexes start standing, not from the fall it was in.
  rig.status &= ~uint32_t(RAGDOLL_STATUS_FALLEN);
  resetReflexes(rig);
}

/// Takes the RAGDOLL_DRIVE at `w`: the mode and each part's asks; false when its part count is not
/// the ragdoll's. Taken back by the animation, the parts are put on its pose at once.
bool drive(Rig &rig, const uint32_t *w) {
  if (w[3] != rig.parts.size()) return false;
  // Made again where it lay at rest (`lieAtRest`), it was a ragdoll asleep: its first drive wakes
  // none of its bodies and starts no phase of its reflexes anew.
  bool lay = rig.lies;
  rig.lies = false;
  uint32_t was = lay ? RAGDOLL_LIMP : rig.mode;
  rig.mode = w[2];
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const uint32_t *p = w + RAGDOLL_DRIVE_WORDS + i * RAGDOLL_DRIVE_PART_WORDS;
    RagdollPartState &part = rig.parts[i];
    part.askMuscle = std::max(f32(p), 0.0f);
    part.askHold = Clamp(f32(p + 1), 0.0f, 1.0f);
    part.muscle = part.loose ? 0.0f : part.askMuscle;
    part.hold = part.loose ? 0.0f : part.askHold;
    part.kinematic = f32(p + 2) != 0;
  }
  setReflexes(rig, w, was);
  setDamping(rig, w + RAGDOLL_DAMPING);
  rig.redrive = rig.fresh = true;
  // A part the animation takes is moved onto its target over a step, then stopped there.
  if (!lay) rig.moving = std::max(rig.moving, 2u);
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  const Array<BodyID> &ids = rig.ragdoll->GetBodyIDs();
  // What it grips is paused with it, and taken up again as it wakes.
  pauseGrips(rig, rig.mode == RAGDOLL_ASLEEP);
  bool wakes = !lay && (was == RAGDOLL_ASLEEP || rig.mode != RAGDOLL_ANIMATED);
  if (rig.mode == RAGDOLL_ASLEEP) bodies.DeactivateBodies(ids.data(), int(ids.size()));
  else if (wakes) bodies.ActivateBodies(ids.data(), int(ids.size()));
  if (rig.mode == RAGDOLL_ANIMATED && was != RAGDOLL_ANIMATED) placeAll(rig);
  if (rig.mode == RAGDOLL_ANIMATED) rig.status = 0;
  return true;
}

/// Takes the RAGDOLL_POSE at `w`: the targets the steps reach next; a root carried past
/// `RAGDOLL_TELEPORT` — the page moved its model — puts every part on its target at once rather
/// than its drive flinging it across.
bool pose(Rig &rig, const uint32_t *w) {
  if (w[2] != rig.parts.size()) return false;
  const uint32_t *first = w + RAGDOLL_POSE_WORDS;
  bool carried = (vec3(first) - rig.parts[0].at).Length() > RAGDOLL_TELEPORT;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const uint32_t *p = first + i * PART_POSE_WORDS;
    rig.parts[i].to = vec3(p);
    rig.parts[i].toTurn = quat(p + 3);
  }
  rig.left = std::max(w[3], 1u);
  // A limp ragdoll keeps where it lies: its targets only say where the animation would hold it.
  if (carried && rig.mode != RAGDOLL_LIMP && rig.mode != RAGDOLL_ASLEEP) {
    // Its hands let go of what they gripped, whose joints would pull it back or drag what they
    // held after it, and reach for it again from where it is put: their grabs are kept, what the
    // ragdolls hold read anew (`noteHeld`).
    bool gripped = rig.reflexes.targets.grip[0] || rig.reflexes.targets.grip[1];
    openGrips(rig, RAGDOLL_HAND_LEFT | RAGDOLL_HAND_RIGHT);
    if (gripped) noteHeld();
    if (rig.reflexes.targets.grabs) rig.reflexes.targets.settled = false;
    placeAll(rig);
    rig.fresh = true;
  }
  return true;
}

/// Whether every part of `rig` sleeps; whether it fell (`Rig::stand`), up being against gravity;
/// then its reflexes' bits and its hands' (`handStatus`).
void measureStatus(Rig &rig) {
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  bool asleep = true;
  for (const BodyID &id : rig.ragdoll->GetBodyIDs()) {
    BodyLockRead lock(locks, id);
    asleep = lock.Succeeded() && !lock.GetBody().IsActive();
    if (!asleep) break;
  }
  Vec3 up = upward();
  BodyLockRead root(locks, rig.ragdoll->GetBodyID(0));
  float drop = root.Succeeded() ? (rig.parts[0].to - Vec3(root.GetBody().GetPosition())).Dot(up) : 0.0f;
  bool fallen = rig.status & RAGDOLL_STATUS_FALLEN;
  // Fallen past half its standing height, up again within a quarter of it; dropped to its knees
  // (`ragdollShot.cpp`) it has not fallen yet. Lying, its fall landed it — on the ground, or still
  // across what bears it off its feet, a wall, a rail, however high —: it has fallen.
  // On its own feet — its balance held at this step — it has not fallen, however far under its
  // animation it stands: down a kerb, landed from a drop.
  bool kneels = rig.controller && rig.reflexes.shot.kneel >= 0, stands = rig.controller && rig.reflexes.balanced;
  bool lies = rig.controller && (rig.reflexes.phase == Phase::Lying || rig.reflexes.phase == Phase::Rested);
  if (lies || (drop > 0.5f * rig.stand && !kneels && !stands)) fallen = true;
  else if (drop < 0.25f * rig.stand || stands) fallen = false;
  // Lying still, put to sleep by this step: at rest in it, told with its sleep. A rig the level of
  // detail paused keeps its phase.
  if (asleep && rig.controller && rig.mode != RAGDOLL_ASLEEP) restAsleep(rig);
  uint32_t bits = rig.reflexes.bits | handStatus(rig) | actStatus(rig) | (rig.broken ? RAGDOLL_STATUS_BROKEN : 0);
  rig.status = (asleep ? RAGDOLL_STATUS_ASLEEP : 0) | (fallen ? RAGDOLL_STATUS_FALLEN : 0) | bits;
}

/// Whether every body of `rig` sleeps now: one a command or a contact woke since the last step
/// does not.
bool sleeps(const Rig &rig) {
  const BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (const BodyID &id : rig.ragdoll->GetBodyIDs())
    if (bodies.IsActive(id)) return false;
  return true;
}

/// Whether the pose follower has nothing to drive in `rig`: animated and standing still, or limp —
/// its kinematic parts rest and a plain ragdoll needs no drive —; active, its targets still and
/// every body asleep — its motors hold what they were last set to and no hold moves a sleeping
/// body: nothing to drive until one wakes.
bool idle(const Rig &rig) {
  if (rig.mode == RAGDOLL_ANIMATED) return !rig.moving;
  return rig.mode == RAGDOLL_LIMP || (!rig.moving && sleeps(rig));
}

/// Writes `rig`'s record; a part gone non-finite writes nothing and takes the ragdoll out after the
/// step (`World::diverged`).
void writeRig(Rig &rig) {
  size_t at = state.size();
  state.push_back(rig.id);
  state.push_back(uint32_t(rig.parts.size()));
  state.push_back(rig.status);
  // The parts whose joint is broken, a bit a part by its rank: its first 32.
  uint32_t broken = 0;
  for (size_t i = 0; rig.broken && i < rig.parts.size() && i < 32; ++i) broken |= uint32_t(rig.parts[i].broken) << i;
  state.push_back(broken);
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    BodyLockRead lock(locks, rig.ragdoll->GetBodyID(int(i)));
    RVec3 p = lock.GetBody().GetPosition();
    Quat q = lock.GetBody().GetRotation();
    for (float value : {float(p.GetX()), float(p.GetY()), float(p.GetZ()), q.GetX(), q.GetY(), q.GetZ(), q.GetW()}) {
      if (std::isfinite(value)) {
        putF32(&state.emplace_back(), value);
        continue;
      }
      state.resize(at);
      for (const RagdollPartState &part : rig.parts) world().diverged.push_back(world().slots[part.slot].engine);
      return;
    }
  }
}

}  // namespace

Rig *rigAt(uint32_t index) { return index < rigs.size() && rigs[index].ragdoll ? &rigs[index] : nullptr; }

bool ragdollPaused(uint32_t index) {
  const std::vector<Slot> &slots = world().slots;
  const Rig *rig = index < slots.size() && slots[index].part ? rigAt(slots[index].rig) : nullptr;
  return rig && rig->mode == RAGDOLL_ASLEEP;
}

std::vector<Rig> &allRigs() { return rigs; }

namespace {

/// The words of the ragdoll command at `w`, other than RAGDOLL.
uint32_t wordsOf(const uint32_t *w) {
  switch (w[0]) {
    case RAGDOLL_DRIVE: return RAGDOLL_DRIVE_WORDS + w[3] * RAGDOLL_DRIVE_PART_WORDS;
    case RAGDOLL_POSE: return RAGDOLL_POSE_WORDS + w[2] * PART_POSE_WORDS;
    case RAGDOLL_TARGET: return RAGDOLL_TARGET_WORDS;
    case RAGDOLL_WEAPON: return RAGDOLL_WEAPON_WORDS;
    case RAGDOLL_SHOT: return RAGDOLL_SHOT_WORDS;
    case RAGDOLL_LIMITS: return RAGDOLL_LIMITS_WORDS + w[2] * RAGDOLL_LIMITS_PART_WORDS;
    case RAGDOLL_ACT: return RAGDOLL_ACT_WORDS;
    default: return RAGDOLL_TUNE_WORDS + w[2];
  }
}

/// Takes the RAGDOLL_TUNE at `w`: every tuning value at once; false when it holds another count.
/// One that changes a value wakes the body: at rest — an arm held at its aim —, it takes its new
/// tuning in this very step, where it kept its pose until something else woke it. The tuning a
/// ragdoll is made with wakes none: made again where it lay, it lies on asleep (`Rig::fresh`).
/// Its broken joints take the `fracture` it now holds (`tuneBreaks`).
bool tune(Rig &rig, const uint32_t *w) {
  if (w[2] != TUNE_COUNT) return false;
  bool changed = false;
  for (uint32_t k = 0; k < TUNE_COUNT; ++k) {
    float value = f32(w + RAGDOLL_TUNE_WORDS + k);
    if (!std::isfinite(value) || value == rig.tuned[k]) continue;
    rig.tuned[k] = value;
    changed = true;
  }
  if (changed && !rig.fresh) rouseRig(rig);
  if (changed) tuneBreaks(rig);
  return true;
}

/// Takes the RAGDOLL_LIMITS at `w`: each joint's limits and soft limit set in place on its live
/// constraint (`readLimits`), its frames and its cone's middle kept; false when its part count is
/// not the ragdoll's. No body is woken: a joint past a narrower limit comes back within it as Jolt
/// next solves it, at once for a body that moves.
bool limit(Rig &rig, const uint32_t *w) {
  if (w[2] != rig.parts.size()) return false;
  rig.soft = false;
  for (size_t i = 1; i < rig.parts.size(); ++i) {
    const uint32_t *l = w + RAGDOLL_LIMITS_WORDS + i * RAGDOLL_LIMITS_PART_WORDS;
    RagdollPartState &part = rig.parts[i];
    float was[] = {part.aboutNormal, part.aboutPlane, part.twistMin, part.twistMax};
    // Its four limits, then its soft limit; a joint whose four limits stand as they were is left as
    // it is.
    if (readLimits(part, l, l + 4)) rig.soft = true;
    bool same = was[0] == part.aboutNormal && was[1] == part.aboutPlane;
    if (same && was[2] == part.twistMin && was[3] == part.twistMax) continue;
    setLimits(part, part.broken ? rig.tuned[TUNE_FRACTURE_GIVE] : 0.0f);
  }
  return true;
}

/// Runs the command at `w` on the ragdoll it names; false on a bad one.
bool run(Rig &rig, const uint32_t *w) {
  switch (w[0]) {
    case RAGDOLL_DRIVE: return drive(rig, w);
    case RAGDOLL_POSE: return pose(rig, w);
    case RAGDOLL_TARGET: return (setTarget(rig, w), true);
    case RAGDOLL_WEAPON: return (setWeapon(rig, w), true);
    case RAGDOLL_SHOT: return (takeShot(rig, w), true);
    case RAGDOLL_LIMITS: return limit(rig, w);
    case RAGDOLL_ACT: return setAct(rig, w);
    default: return tune(rig, w);
  }
}

}  // namespace

bool ragdollCommand(const uint32_t *w, uint32_t &words) {
  if (w[0] == RAGDOLL) {
    words = RAGDOLL_WORDS + w[2] * RAGDOLL_PART_WORDS;
    return make(w);
  }
  words = wordsOf(w);
  Rig *rig = rigAt(w[1] & INDEX_MASK);
  // A ragdoll taken out since the page wrote this (a part removed or diverged): nothing to drive.
  if (!rig || rig->id != w[1]) return true;
  if (run(*rig, w)) return true;
  return (world().error = BAD_COMMAND, false);
}

void dropRagdollOf(uint32_t index) {
  World &w = world();
  Rig *rig = rigAt(w.slots[index].rig);
  if (!rig) return;
  releaseGrips(*rig, RAGDOLL_HAND_LEFT | RAGDOLL_HAND_RIGHT);
  dropActs(*rig);
  // It holds and carries nothing more, and no other ragdoll grips, aims with or carries its parts:
  // a grip left on one would keep a body freed with the ragdoll.
  for (Weapon &weapon : rig->reflexes.targets.weapons) {
    countHeld(weapon.body, false);
    weapon = Weapon{};
  }
  rig->carried.clear();
  for (const BodyID &id : rig->ragdoll->GetBodyIDs()) forgetBody(id);
  // What the ragdolls hold read anew once, its own weapons and carried bodies gone with it.
  noteHeld();
  rig->ragdoll->RemoveFromPhysicsSystem(false);
  // Each part's pairs left and its joints and vehicles taken out; the slots but `index` wait for
  // the page's own REMOVE, as a refused body's.
  for (const RagdollPartState &part : rig->parts) {
    Slot &slot = w.slots[part.slot];
    leaveAll(slot.engine);
    dropJoints(part.slot);
    dropVehicles(part.slot);
    slot = Slot{};
    slot.refused = part.slot != index;
  }
  *rig = Rig{};
}

void driveRagdolls(float dt) {
  if (dt <= 0) return;
  for (Rig &rig : rigs) {
    if (!rig.ragdoll || rig.mode == RAGDOLL_ASLEEP) continue;
    stepTargets(rig);
    breakParts(rig, dt);
    rig.measured = false;
    // Its reflexes at rest, asleep and asked nothing new — with none, the pose follower idle and
    // asked nothing new —: what they would drive stands still.
    bool still = rig.controller ? reflexesAtRest(rig) : !rig.redrive && idle(rig);
    if (!still) {
      (rig.controller ? rig.controller : followPose)(rig, dt);
      applyDrive(rig, dt);
    }
    // Its soft limits and its tumble's damping, whatever drives it, while it is simulated and
    // awake.
    if (hasPassive(rig) && rig.mode != RAGDOLL_ANIMATED && !(rig.status & RAGDOLL_STATUS_ASLEEP)) applyPassive(rig, dt);
  }
}

void writeRagdolls() {
  state.clear();
  for (Rig &rig : rigs) {
    // The animation draws an animated ragdoll: nothing to measure or send.
    if (!rig.ragdoll || rig.mode == RAGDOLL_ANIMATED) continue;
    measureStatus(rig);
    bool asleep = rig.status & RAGDOLL_STATUS_ASLEEP;
    if (asleep && !rig.fresh && rig.restWrites >= REST_WRITES) continue;
    rig.restWrites = asleep ? rig.restWrites + 1 : 0;
    rig.fresh = false;
    writeRig(rig);
  }
}

}  // namespace trillion

extern "C" {

/// The ragdolls' state after the last step (`ragdollLayout.ts`): its words, then their count.
const uint32_t *jolt_ragdolls() { return trillion::state.data(); }
uint32_t jolt_ragdoll_words() { return uint32_t(trillion::state.size()); }

}  // extern "C"
