// The command buffer: body creation with its shape, cooked shapes restored and released, removal
// (its joints and vehicles first), teleport, kinematic moves, velocities, impulses (at the centre
// of mass, at a point, angular), wake/freeze, gravity; joints are `joints.cpp`'s, vehicles
// `vehicles.cpp`'s, ragdolls `ragdoll.cpp`'s. Word layouts: `packages/sdk-core/src/physics/layout.ts`.
#include "binding.h"
#include "filters.h"
#include "restore.h"
#include "terrain.h"
#include "words.h"

#include <Jolt/Physics/Body/BodyCreationSettings.h>
#include <Jolt/Physics/Collision/Shape/OffsetCenterOfMassShape.h>

using namespace JPH;

namespace trillion {

namespace {

/// Words of each fixed-size command, by opcode (layout.ts); 0 for those read elsewhere.
constexpr uint32_t SIZES[] = {0, 0, 2, 9, 9, 5, 5, 2, 4, 3, 9, 3, 4, 0, 0,
                              0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 5, 8};
static_assert(sizeof(SIZES) / sizeof(SIZES[0]) == IMPULSE_AT + 1, "a size for every opcode");

/// Whether `op` names one body by its slot, in a command of a fixed size.
bool namesBody(uint32_t op) {
  return (op >= REMOVE && op <= MATERIAL) || (op >= ANGULAR_VELOCITY && op <= IMPULSE_AT);
}
/** Adds in one batch past which the broad phase is rebuilt after it. */
constexpr uint32_t BULK_ADDS = 256;

/// A dynamic body's mass modifiers: its inertia as if its shape were stretched by `scale` along the
/// body's axes at the same mass (mass not scaled); then its centre of mass
/// moved by `offset`, the body's frame, and its inertia taken about it by the parallel-axis theorem
/// (`MassProperties::Translate`). Scales of 1 and no offset leave
/// the module's own.
void modifyMass(BodyCreationSettings &settings, Vec3Arg offset, Vec3Arg scale) {
  if (offset == Vec3::sZero() && scale == Vec3::sReplicate(1.0f)) return;
  MassProperties properties = settings.GetMassProperties();
  Mat44 &inertia = properties.mInertia;
  Vec3 diagonal(inertia(0, 0), inertia(1, 1), inertia(2, 2));
  Vec3 squared = (Vec3::sReplicate(0.5f * (diagonal.GetX() + diagonal.GetY() + diagonal.GetZ())) - diagonal) * scale * scale;
  for (uint32_t axis = 0; axis < 3; ++axis) {
    uint32_t a = (axis + 1) % 3, b = (axis + 2) % 3;
    inertia(axis, axis) = squared[a] + squared[b];
    inertia(a, b) = inertia(b, a) = inertia(a, b) * scale[a] * scale[b];
  }
  properties.Translate(offset);
  if (offset != Vec3::sZero()) settings.SetShape(new OffsetCenterOfMassShape(settings.GetShape(), offset));
  settings.mOverrideMassProperties = EOverrideMassProperties::MassAndInertiaProvided;
  settings.mMassPropertiesOverride = properties;
}

bool add(const uint32_t *w) {
  World &world = trillion::world();
  uint32_t engine = w[1], index = engine & INDEX_MASK, motion = w[2], layer = w[3], flags = w[5];
  if (index >= world.slots.size() || world.slots[index].used || world.slots[index].refused || !filterOf(layer).defined)
    return (world.error = BAD_COMMAND, false);
  const Filter &filter = filterOf(layer);
  RefConst<Shape> shape = shapeOf(w);
  // A refused shape fails its body alone: the page hears its id and removes it.
  if (!shape) {
    world.slots[index] = {};
    world.slots[index].refused = true;
    world.refused.push_back(engine);
    return true;
  }
  EMotionType type = motion == 0 ? EMotionType::Static : motion == 1 ? EMotionType::Kinematic : EMotionType::Dynamic;
  BodyCreationSettings settings(shape, RVec3(vec3(w + 6)), quat(w + 9), type, ObjectLayer(layer));
  settings.mUserData = engine;
  // A body that takes no part in the simulation is a sensor: it reports what it overlaps and
  // moves nothing; a moving one senses the bodies that do not move too.
  settings.mIsSensor = (flags & SENSOR) != 0 || !filter.physics;
  settings.mCollideKinematicVsNonDynamic = settings.mIsSensor && type == EMotionType::Kinematic;
  settings.mMotionQuality = (flags & CCD) ? EMotionQuality::LinearCast : EMotionQuality::Discrete;
  settings.mFriction = f32(w + 18);
  settings.mRestitution = f32(w + 19);
  settings.mGravityFactor = f32(w + 20);
  settings.mLinearDamping = f32(w + 21);
  settings.mAngularDamping = f32(w + 22);
  settings.mMaxAngularVelocity = f32(w + ADD_AT_MAX_ANGULAR_VELOCITY);
  if (type == EMotionType::Dynamic) {
    float mass = f32(w + 16);
    if (mass <= 0) mass = f32(w + 17) * shape->GetMassProperties().mMass / SHAPE_DENSITY;
    settings.mOverrideMassProperties = EOverrideMassProperties::CalculateInertia;
    settings.mMassPropertiesOverride.mMass = std::max(mass, 1e-6f);
    uint32_t words;
    const uint32_t *frame = massFrame(w, words);
    if (words == 12) {
      const uint32_t *i = frame + 3;
      settings.mOverrideMassProperties = EOverrideMassProperties::MassAndInertiaProvided;
      settings.mMassPropertiesOverride.mInertia =
          Mat44(Vec4(vec3(i), 0), Vec4(vec3(i + 3), 0), Vec4(vec3(i + 6), 0), Vec4(0, 0, 0, 1));
    }
    modifyMass(settings, vec3(w + ADD_AT_CENTER_OF_MASS_OFFSET), vec3(w + ADD_AT_INERTIA_SCALE));
  }
  Body *body = world.system->GetBodyInterfaceNoLock().CreateBody(settings);
  if (!body) return (world.error = BODY_LIMIT, false);
  bool asleep = type == EMotionType::Static || (flags & ASLEEP);
  world.system->GetBodyInterfaceNoLock().AddBody(body->GetID(), asleep ? EActivation::DontActivate : EActivation::Activate);
  Slot &slot = world.slots[index];
  slot = {};
  slot.id = body->GetID();
  slot.engine = engine;
  slot.flags = flags;
  slot.used = true;
  slot.gravityScale = settings.mGravityFactor;
  // It may lie in a ragdoll set on its ground: added within its reach, it is read at that ragdoll's
  // next drive (`Slot::added`).
  slot.added = world.drives;
  // A height field keeps its samples a side and its scale: its writes are read in them.
  if (w[4] == HEIGHT_FIELD) slot.fieldSamples = w[ADD_WORDS], slot.fieldScale = Float3(f32(w + 13), f32(w + 14), f32(w + 15));
  world.engineOf[body->GetID().GetIndex()] = engine;
  // The point a kinematic body is moved by, its shape's centre of mass, told the page once: what
  // it reads the body's velocity at — a hull's centroid, which the page never builds.
  if (type == EMotionType::Kinematic) {
    Vec3 centre = body->GetShape()->GetCenterOfMass();
    world.centred.emplace_back(engine, Float3(centre.GetX(), centre.GetY(), centre.GetZ()));
  }
  return true;
}

/// Keeps the body `id` awake to move by the velocity or the impulse `given` it: Jolt sleeps a body
/// by how far it moved over its sleep time, whatever its speed at the end of it, and would stop
/// one struck in that time's last step. None given, it sleeps when it would, as Jolt wakes no body
/// for a zero velocity.
void keepAwake(BodyInterface &bodies, BodyID id, Vec3 given) {
  if (!given.IsNearZero() && bodies.IsActive(id)) bodies.ResetSleepTimer(id);
}

/// Runs command `w` on the body of slot `index`, held and of a kind the command moves.
void runOnBody(const uint32_t *w, Slot &slot, uint32_t index) {
  World &world = trillion::world();
  BodyInterface &bodies = world.system->GetBodyInterfaceNoLock();
  switch (w[0]) {
    case REMOVE:
      removeBody(index, (w[1] & REMOVE_WAKES) != 0);
      break;
    case TELEPORT:
      // A static body moved changes what stands still (`World::staticEpoch`).
      if (!slot.soft && bodies.GetMotionType(slot.id) == EMotionType::Static) ++world.staticEpoch;
      if (slot.soft) teleportSoft(slot, vec3(w + 2), quat(w + 5));
      else bodies.SetPositionAndRotation(slot.id, RVec3(vec3(w + 2)), quat(w + 5), EActivation::Activate);
      if (slot.held) redriveHolders(slot.id);
      break;
    // Driven there over the fixed steps of the page's frame — in a run without a step, over the
    // next one —: its speed that move's
    // alone, and none once it is there (`stopKinematic`).
    case MOVE_KINEMATIC:
      bodies.MoveKinematic(slot.id, RVec3(vec3(w + 2)), quat(w + 5), world.fixedStep * float(world.frameSteps));
      // Moved again before its last move ran out — in a run without a step, or twice in one —,
      // this move's steps alone count.
      if (slot.moveLeft == 0) world.moving.push_back({slot.id, index});
      slot.moveLeft = world.frameSteps;
      break;
    case VELOCITY:
      bodies.SetLinearVelocity(slot.id, vec3(w + 2));
      keepAwake(bodies, slot.id, vec3(w + 2));
      break;
    case IMPULSE:
      bodies.AddImpulse(slot.id, vec3(w + 2));
      keepAwake(bodies, slot.id, vec3(w + 2));
      break;
    case ANGULAR_VELOCITY:
      bodies.SetAngularVelocity(slot.id, vec3(w + 2));
      keepAwake(bodies, slot.id, vec3(w + 2));
      break;
    case ANGULAR_IMPULSE:
      bodies.AddAngularImpulse(slot.id, vec3(w + 2));
      keepAwake(bodies, slot.id, vec3(w + 2));
      break;
    case IMPULSE_AT:
      bodies.AddImpulse(slot.id, vec3(w + 2), RVec3(vec3(w + 5)));
      keepAwake(bodies, slot.id, vec3(w + 2));
      if (slot.part) noteRagdollHit(index, vec3(w + 2));
      break;
    case WAKE:
      bodies.ActivateBody(slot.id);
      break;
    case GRAVITY_SCALE:
      slot.gravityScale = f32(w + 2);
      bodies.SetGravityFactor(slot.id, slot.gravityScale);
      if (slot.soft) holdSoft(slot);
      break;
    case FLAGS: {
      // The continuous-collision bit moves a moving rigid body's motion quality at once.
      bool ccd = ((slot.flags ^ w[2]) & CCD) != 0;
      slot.flags = w[2];
      if (ccd && !slot.soft && bodies.GetMotionType(slot.id) != EMotionType::Static)
        bodies.SetMotionQuality(slot.id, (slot.flags & CCD) ? EMotionQuality::LinearCast : EMotionQuality::Discrete);
      break;
    }
    default:  // MATERIAL
      // A friction changed: what the ragdolls' soles on it grip by is read anew
      // (`World::frictionChanged`).
      if (bodies.GetFriction(slot.id) != f32(w + 2)) world.frictionChanged.push_back(slot.id);
      bodies.SetFriction(slot.id, f32(w + 2));
      bodies.SetRestitution(slot.id, f32(w + 3));
  }
}

/// Runs a command on the world rather than on one body — gravity, a shape let go of, the water's
/// push, the view —: the words it takes, 0 when `w` is none of them.
uint32_t worldCommand(const uint32_t *w) {
  switch (w[0]) {
    case GRAVITY:
      // A new up turns the casts the ground under the ragdolls' soles was proved by
      // (`World::staticEpoch`).
      if (vec3(w + 1) != trillion::world().system->GetGravity()) ++trillion::world().staticEpoch;
      trillion::world().system->SetGravity(vec3(w + 1));
      holdSofts();
      return 4;
    case RELEASE:
      releaseShape(w);
      return RELEASE_WORDS;
    case BUOYANCY:
      return runBuoyancy(w);
    case VIEW:
      setView({vec3(w + 1), vec3(w + 4).NormalizedOr(Vec3(0, 0, -1)), f32(w + 7), f32(w + 8)});
      return VIEW_WORDS;
    default:
      return 0;
  }
}

/// Runs a command that names one body by its slot (`namesBody`): false on an error, set.
bool bodyCommand(const uint32_t *w) {
  World &world = trillion::world();
  // REMOVE's slot word says too whether the body leaves for good (`REMOVE_WAKES`).
  uint32_t op = w[0], index = op == REMOVE ? w[1] & ~REMOVE_WAKES : w[1];
  if (!namesBody(op)) return (world.error = BAD_COMMAND, false);
  if (index >= world.slots.size()) return (world.error = UNKNOWN_BODY, false);
  Slot &slot = world.slots[index];
  // Commands the page wrote before it heard of a refused shape.
  if (slot.refused) {
    if (op == REMOVE) slot = Slot{};
    return true;
  }
  if (!slot.used) return (world.error = UNKNOWN_BODY, false);
  // A soft body is moved by its vertices alone, but for a teleport that carries them.
  bool moves = op == MOVE_KINEMATIC || op == VELOCITY || op == IMPULSE || op >= ANGULAR_VELOCITY;
  if (!(slot.soft && moves)) runOnBody(w, slot, index);
  return true;
}

}  // namespace

void stopKinematic() {
  World &world = trillion::world();
  if (world.moving.empty()) return;
  BodyInterface &bodies = world.system->GetBodyInterfaceNoLock();
  size_t kept = 0;
  for (KinematicMove move : world.moving) {
    // A body taken out since — its slot emptied or another's — is moved no more.
    Slot &slot = world.slots[move.slot];
    if (!slot.used || slot.id != move.id) continue;
    if (--slot.moveLeft == 0) bodies.SetLinearAndAngularVelocity(move.id, Vec3::sZero(), Vec3::sZero());
    else world.moving[kept++] = move;
  }
  world.moving.resize(kept);
}

bool runCommands(const uint32_t *w, uint32_t count) {
  World &world = trillion::world();
  const uint32_t *end = w + count;
  uint32_t added = 0;
  while (w < end) {
    uint32_t op = w[0];
    if (op == ADD) {
      if (!add(w)) return false;
      w += ADD_WORDS + w[23] * 3 + w[24];
      ++added;
      continue;
    }
    if (op == FILTER) {
      if (!defineFilter(w)) return (world.error = BAD_COMMAND, false);
      w += FILTER_WORDS;
      continue;
    }
    if (op == SOFT) {
      if (!addSoft(w)) return false;
      w += SOFT_WORDS + w[19] * SOFT_VERTEX_WORDS + w[20] + (w[21] + 3) / 4;
      ++added;
      continue;
    }
    if (op == JOINT || op == UNJOINT || op == MOTOR) {
      w += jointCommand(w);
      continue;
    }
    if (op == VEHICLE || op == UNVEHICLE || op == DRIVE || op == VEHICLE_TUNE) {
      w += vehicleCommand(w);
      continue;
    }
    if (op == RAGDOLL || op == RAGDOLL_DRIVE || op == RAGDOLL_POSE || (op >= RAGDOLL_TARGET && op <= RAGDOLL_COLLISION)) {
      uint32_t words = 0;
      if (!ragdollCommand(w, words)) return false;
      w += words;
      continue;
    }
    if (op == CHARACTER || op == CHARACTER_MOVE) {
      w += characterCommand(w);
      continue;
    }
    if (op == HEIGHT_FIELD_WRITE) {
      if (!heightFieldCommand(w)) return false;
      w += HEIGHT_FIELD_WORDS + w[5] * w[6];
      continue;
    }
    if (op == RESTORE) {
      if (!restoreShape(w)) return false;
      w += RESTORE_WORDS + (w[2] + 3) / 4;
      continue;
    }
    if (uint32_t words = worldCommand(w)) {
      w += words;
      continue;
    }
    if (!bodyCommand(w)) return false;
    w += SIZES[op];
  }
  // Bodies added in bulk leave the broad phase tree unbalanced: rebuilt once, after the batch.
  if (added >= BULK_ADDS) world.system->OptimizeBroadPhase();
  return true;
}

}  // namespace trillion
