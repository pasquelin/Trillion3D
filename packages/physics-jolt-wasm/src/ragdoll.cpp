// The world's ragdolls (`ragdoll.h`): made by the page's RAGDOLL over its body slots with Jolt's own
// ragdoll — the parts' masses evened along each chain (`RagdollSettings::Stabilize`), a part kept
// off its parent and off the parts it overlaps at rest (`DisableParentChildCollisions`) —, driven by
// RAGDOLL_DRIVE and RAGDOLL_POSE (`ragdollDrive.cpp`), written back after each step. A part's body
// is an ordinary slot to the rest of the module — contacts, queries, joints —, but its pose goes in
// its ragdoll's record, never in the pose buffer (`report.cpp`). Word layouts:
// `packages/sdk-core/src/physics/ragdoll/ragdollLayout.ts`.
#include "ragdoll.h"
#include "contacts.h"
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
/// A target carried farther than this by one pose, metres: the ragdoll is put there at once rather
/// than flung across by its drive (the page moved its model).
constexpr float TELEPORT = 1.0f;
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
/// its centre of mass (`LocalToBodyCOM`): `parent` and `part` are their shapes' centres.
Ref<SwingTwistConstraintSettings> jointOf(const uint32_t *p, Vec3 parent, Vec3 part) {
  const uint32_t *a = p + RAGDOLL_AT_JOINT_ON_PARENT, *b = p + RAGDOLL_AT_JOINT_ON_PART, *l = p + RAGDOLL_AT_LIMITS;
  Ref<SwingTwistConstraintSettings> joint = new SwingTwistConstraintSettings;
  joint->mSpace = EConstraintSpace::LocalToBodyCOM;
  joint->mPosition1 = RVec3(vec3(a) - parent);
  joint->mTwistAxis1 = vec3(a + 3).NormalizedOr(Vec3::sAxisY());
  joint->mPlaneAxis1 = vec3(a + 6).NormalizedOr(Vec3::sAxisX());
  joint->mPosition2 = RVec3(vec3(b) - part);
  joint->mTwistAxis2 = vec3(b + 3).NormalizedOr(Vec3::sAxisY());
  joint->mPlaneAxis2 = vec3(b + 6).NormalizedOr(Vec3::sAxisX());
  joint->mNormalHalfConeAngle = Clamp(f32(l), 0.0f, JPH_PI);
  joint->mPlaneHalfConeAngle = Clamp(f32(l + 1), 0.0f, JPH_PI);
  joint->mTwistMinAngle = Clamp(f32(l + 2), -JPH_PI, JPH_PI);
  joint->mTwistMaxAngle = Clamp(f32(l + 3), joint->mTwistMinAngle, JPH_PI);
  return joint;
}

/// A part's frame in a RAGDOLL part, at `w`: position, then turn.
Mat44 frameAt(const uint32_t *w) { return Mat44::sRotationTranslation(quat(w + 3), vec3(w)); }

/// Each joint's load (`RagdollPartState::load`): its subtree's weight times each part's distance
/// from the joint at rest; and the root's height above the lowest part at rest (`Rig::stand`).
void measureLoads(Rig &rig, const uint32_t *w, const std::vector<Mat44> &rest) {
  const RagdollSettings &settings = *rig.settings;
  float lowest = rest[0].GetTranslation().GetY();
  for (size_t i = rig.parts.size(); i-- > 0;) {
    const uint32_t *p = w + RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS;
    Vec3 joint = rest[i] * vec3(p + RAGDOLL_AT_JOINT_ON_PART);
    lowest = std::min(lowest, rest[i].GetTranslation().GetY());
    for (size_t j = i; j < rig.parts.size(); ++j) {
      bool below = j == i;
      for (int k = rig.parts[j].parent; !below && k >= int(i); k = rig.parts[k].parent) below = k == int(i);
      if (!below) continue;
      const RagdollSettings::Part &part = settings.mParts[j];
      Vec3 centre = rest[j] * part.GetShape()->GetCenterOfMass();
      rig.parts[i].load += STANDARD_GRAVITY * part.GetMassProperties().mMass * (centre - joint).Length();
    }
  }
  rig.stand = rest[0].GetTranslation().GetY() - lowest;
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
    state.to = state.at = state.before = part.mPosition;
    state.toTurn = state.atTurn = state.beforeTurn = part.mRotation;
    if (parent >= 0)
      part.mToParent = jointOf(p, rig.settings->mParts[parent].GetShape()->GetCenterOfMass(), part.GetShape()->GetCenterOfMass());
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
/// command (`world().error` set). Its parts are of its model's collision group (`w[4]`): a static
/// body of that group (ADD's owner, `commands.cpp`), its skin at rest an older cook held as
/// ground, meets none of them — Jolt's group filter keeps apart two bodies of one group whose
/// filters differ —, as Unreal never lets a skeletal mesh's bodies meet its own component's.
bool make(const uint32_t *w) {
  World &world = trillion::world();
  uint32_t index = w[1] & INDEX_MASK, count = w[2], owner = w[4];
  if (count == 0 || !filterOf(w[3]).defined || owner == MISS) return (world.error = BAD_COMMAND, false);
  for (uint32_t i = 0; i < count; ++i) {
    uint32_t slot = w[RAGDOLL_WORDS + i * RAGDOLL_PART_WORDS] & INDEX_MASK;
    if (slot >= world.slots.size() || world.slots[slot].used || world.slots[slot].refused) return (world.error = BAD_COMMAND, false);
  }
  if (index >= rigs.size()) rigs.resize(index + 1);
  Rig &rig = rigs[index];
  // The page takes a ragdoll out (its parts' REMOVE) before its id is given again.
  if (rig.ragdoll) return (world.error = BAD_COMMAND, false);
  if (!settle(rig, w)) return (rig = Rig{}, world.error = BAD_COMMAND, false);
  rig.ragdoll = rig.settings->CreateRagdoll(CollisionGroup::GroupID(owner), 0, world.system);
  if (!rig.ragdoll) return (rig = Rig{}, world.error = BODY_LIMIT, false);
  rig.id = w[1];
  rig.owner = owner;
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
  resetReflexes(rig);
}

/// Takes the RAGDOLL_DRIVE at `w`: the mode and each part's asks; false when its part count is not
/// the ragdoll's. Taken back by the animation, the parts are put on its pose at once.
bool drive(Rig &rig, const uint32_t *w) {
  if (w[3] != rig.parts.size()) return false;
  uint32_t was = rig.mode;
  rig.mode = w[2];
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const uint32_t *p = w + RAGDOLL_DRIVE_WORDS + i * RAGDOLL_DRIVE_PART_WORDS;
    RagdollPartState &part = rig.parts[i];
    part.muscle = std::max(f32(p), 0.0f);
    part.hold = Clamp(f32(p + 1), 0.0f, 1.0f);
    part.kinematic = f32(p + 2) != 0;
  }
  setReflexes(rig, w, was);
  rig.redrive = rig.fresh = true;
  rig.moving = std::max(rig.moving, 1u);
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  const Array<BodyID> &ids = rig.ragdoll->GetBodyIDs();
  if (rig.mode == RAGDOLL_ASLEEP) bodies.DeactivateBodies(ids.data(), int(ids.size()));
  else if (was == RAGDOLL_ASLEEP || rig.mode != RAGDOLL_ANIMATED) bodies.ActivateBodies(ids.data(), int(ids.size()));
  if (rig.mode == RAGDOLL_ANIMATED && was != RAGDOLL_ANIMATED) placeAll(rig);
  if (rig.mode == RAGDOLL_ANIMATED) rig.status = 0;
  return true;
}

/// Takes the RAGDOLL_POSE at `w`: the targets the steps reach next; a root carried past `TELEPORT`
/// puts every part on its target at once.
bool pose(Rig &rig, const uint32_t *w) {
  if (w[2] != rig.parts.size()) return false;
  const uint32_t *first = w + RAGDOLL_POSE_WORDS;
  bool carried = (vec3(first) - rig.parts[0].at).Length() > TELEPORT;
  for (size_t i = 0; i < rig.parts.size(); ++i) {
    const uint32_t *p = first + i * PART_POSE_WORDS;
    rig.parts[i].to = vec3(p);
    rig.parts[i].toTurn = quat(p + 3);
  }
  rig.left = std::max(w[3], 1u);
  // A limp ragdoll keeps where it lies: its targets only say where the animation would hold it.
  if (carried && rig.mode != RAGDOLL_LIMP && rig.mode != RAGDOLL_ASLEEP) {
    placeAll(rig);
    rig.fresh = true;
  }
  return true;
}

/// Whether every part of `rig` sleeps; whether it fell (`Rig::stand`), up being against gravity.
void measureStatus(Rig &rig) {
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  bool asleep = true;
  for (const BodyID &id : rig.ragdoll->GetBodyIDs()) {
    BodyLockRead lock(locks, id);
    asleep = asleep && lock.Succeeded() && !lock.GetBody().IsActive();
  }
  Vec3 up = -world().system->GetGravity().NormalizedOr(Vec3(0, -1, 0));
  BodyLockRead root(locks, rig.ragdoll->GetBodyID(0));
  float drop = root.Succeeded() ? (rig.parts[0].to - Vec3(root.GetBody().GetPosition())).Dot(up) : 0.0f;
  bool fallen = rig.status & RAGDOLL_STATUS_FALLEN;
  // Fallen past half its standing height, up again within a quarter of it.
  if (drop > 0.5f * rig.stand) fallen = true;
  else if (drop < 0.25f * rig.stand) fallen = false;
  rig.status = (asleep ? RAGDOLL_STATUS_ASLEEP : 0) | (fallen ? RAGDOLL_STATUS_FALLEN : 0) | rig.reflexes.bits;
}

/// Writes `rig`'s record; a part gone non-finite writes nothing and takes the ragdoll out after the
/// step (`World::diverged`).
void writeRig(Rig &rig) {
  size_t at = state.size();
  state.push_back(rig.id);
  state.push_back(uint32_t(rig.parts.size()));
  state.push_back(rig.status);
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

bool ragdollCommand(const uint32_t *w, uint32_t &words) {
  if (w[0] == RAGDOLL) {
    words = RAGDOLL_WORDS + w[2] * RAGDOLL_PART_WORDS;
    return make(w);
  }
  bool driving = w[0] == RAGDOLL_DRIVE;
  words = driving ? RAGDOLL_DRIVE_WORDS + w[3] * RAGDOLL_DRIVE_PART_WORDS : RAGDOLL_POSE_WORDS + w[2] * PART_POSE_WORDS;
  Rig *rig = rigAt(w[1] & INDEX_MASK);
  // A ragdoll taken out since the page wrote this (a part removed or diverged): nothing to drive.
  if (!rig || rig->id != w[1]) return true;
  if (driving ? drive(*rig, w) : pose(*rig, w)) return true;
  return (world().error = BAD_COMMAND, false);
}

void dropRagdollOf(uint32_t index) {
  World &w = world();
  Rig *rig = rigAt(w.slots[index].rig);
  if (!rig) return;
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
    // Animated and standing still, or limp, and asked nothing new: the pose follower has nothing
    // to do, its kinematic parts rest and a plain ragdoll needs no drive.
    bool idle = rig.mode == RAGDOLL_ANIMATED ? !rig.moving : rig.mode == RAGDOLL_LIMP;
    if (!rig.controller && idle && !rig.redrive) continue;
    // Its reflexes at rest, asleep and asked nothing new: what they would drive stands still.
    if (rig.controller && reflexesAtRest(rig)) continue;
    (rig.controller ? rig.controller : followPose)(rig, dt);
    applyDrive(rig, dt);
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
