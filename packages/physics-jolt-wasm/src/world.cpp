// World creation, collision layers, and the exported entry points.
#include "binding.h"
#include "restore.h"
#include "terrain.h"

#include <Jolt/Core/Factory.h>
#include <Jolt/Core/JobSystemSingleThreaded.h>
#include <Jolt/Core/JobSystemThreadPool.h>
#include <Jolt/Physics/Collision/BroadPhase/BroadPhaseLayer.h>
#include <Jolt/Physics/Collision/CollisionCollectorImpl.h>
#include <Jolt/RegisterTypes.h>

#include <algorithm>
#include <cmath>
#include <cstdlib>

using namespace JPH;

namespace trillion {

namespace {

constexpr BroadPhaseLayer BP_STATIC(0), BP_MOVING(1);

class BroadPhaseLayers final : public BroadPhaseLayerInterface {
public:
  uint GetNumBroadPhaseLayers() const override { return 2; }
  BroadPhaseLayer GetBroadPhaseLayer(ObjectLayer layer) const override {
    return filterOf(layer).still ? BP_STATIC : BP_MOVING;
  }
#if defined(JPH_EXTERNAL_PROFILE) || defined(JPH_PROFILE_ENABLED)
  // Named for the profiler of the bench builds (`bench/profile.cpp`).
  const char *GetBroadPhaseLayerName(BroadPhaseLayer layer) const override {
    return layer == BP_STATIC ? "static" : "moving";
  }
#endif
};

class ObjectVsBroadPhase final : public ObjectVsBroadPhaseLayerFilter {
public:
  bool ShouldCollide(ObjectLayer layer, BroadPhaseLayer bp) const override {
    return !filterOf(layer).still || bp == BP_MOVING;
  }
};

class ObjectPairs final : public ObjectLayerPairFilter {
public:
  // Two bodies that do not move never meet; the others by what each answers to the other's channel.
  bool ShouldCollide(ObjectLayer a, ObjectLayer b) const override {
    return layersCollide(a, b);
  }
};

BroadPhaseLayers broadPhaseLayers;
ObjectVsBroadPhase objectVsBroadPhase;
ObjectPairs objectPairs;
World instance;

/// Jolt's pool behind a bound on the jobs a step splits its work into (`jolt_concurrency`): the
/// threads stay, and those the bound leaves out wait idle instead of contending. The jobs are the
/// pool's, which queues and frees them itself.
class BoundedPool final : public JobSystem {
public:
  explicit BoundedPool(int threads) : pool(cMaxPhysicsJobs, cMaxPhysicsBarriers, threads - 1), bound(threads) {}
  int GetMaxConcurrency() const override { return bound; }
  JobHandle CreateJob(const char *name, ColorArg color, const JobFunction &function, uint32 dependencies) override {
    return pool.CreateJob(name, color, function, dependencies);
  }
  void CreateJobs(const char *name, ColorArg color, const JobFunction &function, JobHandle *jobs, uint32 count,
                  uint32 dependencies) override {
    pool.CreateJobs(name, color, function, jobs, count, dependencies);
  }
  Barrier *CreateBarrier() override { return pool.CreateBarrier(); }
  void DestroyBarrier(Barrier *barrier) override { pool.DestroyBarrier(barrier); }
  void WaitForJobs(Barrier *barrier) override { pool.WaitForJobs(barrier); }

  JobSystemThreadPool pool;
  int bound;

protected:
  void QueueJob(Job *) override { JPH_ASSERT(false); }
  void QueueJobs(Job **, uint) override { JPH_ASSERT(false); }
  void FreeJob(Job *) override { JPH_ASSERT(false); }
};

BoundedPool *bounded = nullptr;

}  // namespace

World &world() { return instance; }

void removeBody(uint32_t index, bool wakes) {
  if (instance.slots[index].part) return dropRagdollOf(index);
  Slot &slot = instance.slots[index];
  const BodyID id = slot.id;
  leaveAll(slot.engine);
  dropJoints(index);
  dropVehicles(index);
  forgetBody(id);
  slot = Slot{};
  BodyInterface &bodies = instance.system->GetBodyInterfaceNoLock();
  // A static body gone changes what stands still (`World::staticEpoch`).
  if (bodies.GetMotionType(id) == EMotionType::Static) ++instance.staticEpoch;
  // Gone for good (`wakes`), what rested on it asleep stands on nothing: woken, where Jolt wakes
  // none of itself (`wakeAbout`) — and a ragdoll planted on it, whose holds may bear it a touch
  // over it, past what its bounds reach (`rouseStanding`). One that only leaves the simulation
  // wakes nothing, for its return.
  AABox about = bodies.GetTransformedShape(id).GetWorldSpaceBounds();
  bodies.RemoveBody(id);
  bodies.DestroyBody(id);
  if (!wakes) return;
  wakeAbout(about);
  rouseStanding(id);
}

void wakeAbout(AABox about) {
  // The bodies about it, by its bounds a contact's reach wider. A part of a ragdoll the level of
  // detail paused waits as it is: woken, its whole ragdoll would fall with nothing to drive it.
  about.ExpandBy(Vec3::sReplicate(2 * instance.system->GetPhysicsSettings().mSpeculativeContactDistance));
  AllHitCollisionCollector<CollideShapeBodyCollector> near;
  instance.system->GetBroadPhaseQuery().CollideAABox(about, near);
  BodyInterface &bodies = instance.system->GetBodyInterfaceNoLock();
  for (const BodyID &other : near.mHits)
    if (!ragdollPaused(instance.engineOf[other.GetIndex()] & INDEX_MASK)) bodies.ActivateBody(other);
}

/// Takes out the bodies the step left with a non-finite pose or vertex: the page hears their ids
/// and removes them; until then their slot skips the commands it wrote, as a refused shape's.
static void dropDiverged() {
  for (uint32_t engine : instance.diverged) {
    const uint32_t index = engine & INDEX_MASK;
    const Slot &slot = instance.slots[index];
    if (!slot.used || slot.engine != engine) continue;
    removeBody(index);
    instance.slots[index].refused = true;
  }
}

/// Whether `threshold` is a restitution threshold: a finite number of m/s² from 0.
static bool isThreshold(float threshold) { return threshold >= 0 && std::isfinite(threshold); }
/// Whether `step` is a fixed step: a finite number of seconds above 0.
static bool isStep(float step) { return step > 0 && std::isfinite(step); }

/// A contact bounces past `threshold` m/s² times the fixed step of approach: the speed the page's
/// own contacts read (`contacts.cpp`, `softContacts.cpp`) and Jolt's, which reads
/// `mMinVelocityForRestitution` at each step's contacts.
static void setRestitution(float threshold) {
  instance.restitutionThreshold = threshold;
  instance.restitutionSpeed = threshold * instance.fixedStep;
  PhysicsSettings settings = instance.system->GetPhysicsSettings();
  settings.mMinVelocityForRestitution = instance.restitutionSpeed;
  instance.system->SetPhysicsSettings(settings);
}

/// How far bodies sink into each other before their contacts push them apart as the module is made,
/// m, where Jolt's own is 2 cm: the twin of the page's `DEFAULT_PENETRATION_SLOP`
/// (`packages/sdk-core/src/physics/options.ts`, which says why 5 mm), held equal by a test of a world
/// that never writes its slop (`packages/sdk-browser/src/physics/contacts/restDepth.test.ts`).
constexpr float DEFAULT_PENETRATION_SLOP = 0.005f;

/// Bodies sink `slop` m into each other before their contacts push them apart, from the next step
/// on: Jolt reads `mPenetrationSlop` at each step's contacts and casts.
static void setSlop(float slop) {
  PhysicsSettings settings = instance.system->GetPhysicsSettings();
  settings.mPenetrationSlop = slop;
  instance.system->SetPhysicsSettings(settings);
}

}  // namespace trillion

using trillion::world;

extern "C" {

/// Creates the physics system for at most `maxBodies` bodies, `bodyPairs` broad phase pairs and
/// `contactConstraints` contacts per step (the budget's), stepped by `threads` threads (the
/// caller's included; 1 steps on the caller alone) in fixed steps of `step` seconds, the page's,
/// a contact bouncing past `restitutionThreshold` m/s² times the step of approach.
/// Returns 0, or 1 when called twice, past the bodies an engine id can name, or with a step that
/// is not a finite number of seconds above 0 or a threshold that is not a finite number from 0.
uint32_t jolt_init(uint32_t maxBodies, uint32_t bodyPairs, uint32_t contactConstraints,
                   uint32_t tempBytes, uint32_t threads, float step, float restitutionThreshold) {
  trillion::World &w = world();
  if (w.system || maxBodies > trillion::INDEX_MASK || !trillion::isStep(step) ||
      !trillion::isThreshold(restitutionThreshold))
    return 1;
  w.fixedStep = step;
  RegisterDefaultAllocator();
  Factory::sInstance = new Factory();
  RegisterTypes();
  w.temp = new TempAllocatorImplWithMallocFallback(tempBytes);
  // Jolt's own pool: its threads are started through `pthread_create`, which the loader answers
  // with one worker per thread on the module's shared memory (`joltModule.ts`).
  if (threads > 1)
    w.jobs = trillion::bounded = new trillion::BoundedPool(int(threads));
  else
    w.jobs = new JobSystemSingleThreaded(cMaxPhysicsJobs);
  w.system = new PhysicsSystem();
  // One body more than the page's: the character's inner capsule (`character.cpp`).
  uint32_t bodies = maxBodies + 1;
  // A step that needs more scratch than `tempBytes` takes it from the heap, inside the memory budget.
  w.system->Init(bodies, 0, bodyPairs, contactConstraints, trillion::broadPhaseLayers,
                 trillion::objectVsBroadPhase, trillion::objectPairs);
  // Two materials meet at the mean of their frictions and of their restitutions; a bounce needs
  // the restitution speed of approach to rebound at all.
  // A terrain's quad meets at its layer's material (`terrain.cpp`), any other body at its own.
  w.system->SetCombineFriction([](const Body &a, const SubShapeID &sa, const Body &b, const SubShapeID &sb) {
    return trillion::combinedFriction(trillion::frictionAt(a, sa), trillion::frictionAt(b, sb));
  });
  w.system->SetCombineRestitution([](const Body &a, const SubShapeID &sa, const Body &b, const SubShapeID &sb) {
    return 0.5f * (trillion::restitutionAt(a, sa) + trillion::restitutionAt(b, sb));
  });
  trillion::setRestitution(restitutionThreshold);
  // The page's default slop, not Jolt's: a world that never writes its `penetrationSlop`
  // (`jolt_penetration_slop`) steps as one that writes the default does.
  trillion::setSlop(trillion::DEFAULT_PENETRATION_SLOP);
  w.system->SetContactListener(&w.listener);
  w.system->SetBodyActivationListener(&w.listener);
  w.system->SetSoftBodyContactListener(&w.listener);
  w.slots.resize(bodies);
  w.engineOf.assign(bodies, 0);
  trillion::clearFilters();
  return 0;
}

/// Returns buffer `which` (0 commands, 1 poses, 2 events) grown to at least `words` words.
uint32_t *jolt_buffer(uint32_t which, uint32_t words) {
  trillion::World &w = world();
  if (w.capacity[which] < words) {
    std::free(w.buffers[which]);
    w.buffers[which] = static_cast<uint32_t *>(std::malloc(size_t(words) * 4));
    w.capacity[which] = w.buffers[which] ? words : 0;
  }
  return w.buffers[which];
}

/// Runs `commandWords` words of commands, then, when `dt` is above 0, advances by one fixed step
/// (`jolt_init`'s, the only one the page steps by) in one collision step; the commands' kinematic
/// moves reach the pose they were sent over `frameSteps` steps, the page's frame's
/// (`World::frameSteps`).
/// Returns the pose count, or 0xFFFFFFFF on failure (`jolt_error`).
uint32_t jolt_step(uint32_t commandWords, float dt, uint32_t frameSteps) {
  trillion::World &w = world();
  w.eventWords = w.dropped = w.updateError = 0;
  w.refused.clear();
  w.diverged.clear();
  w.centred.clear();
  // The last run took a step: the kinematic moves it ended stop before this run's commands drive
  // their bodies anew (`stopKinematic`).
  if (w.stepping) trillion::stopKinematic();
  w.stepping = dt > 0;
  w.frameSteps = std::max(frameSteps, 1u);
  dt = w.elapsed();
  w.time += dt;
  ++w.step;
  trillion::sendOwedLeaves();
  trillion::prunePrimitives();
  if (!trillion::runCommands(w.buffers[0], commandWords)) return 0xFFFFFFFFu;
  // A body removed awake was put to sleep by its removal: not a body of this step.
  w.deactivated.clear();
  // A module made in another's place takes on its state once the commands made its things: one
  // carried asleep is put to sleep and told so (`restoreBody`), its pose sent at rest this step.
  trillion::loadCarry();
  trillion::moveCharacter(dt);
  trillion::driveVehicles(dt);
  trillion::driveRagdolls(dt);
  if (dt > 0) {
    // Driven, each ragdoll set on its ground read its ground, or the bodies added within its reach
    // (`groundHolds`): every body added so far is read (`World::drives`).
    ++w.drives;
    w.updateError = uint32_t(w.system->Update(dt, 1, w.temp, w.jobs));
    trillion::followFloor(dt);
    trillion::replayContacts();
    trillion::leaveSoft();
  }
  trillion::breakJoints(dt);
  if (dt > 0) trillion::closeHeldRagdolls();
  trillion::writeVehicles();
  trillion::writeCharacter();
  trillion::writeSoft();
  trillion::writeRagdolls();
  const uint32_t posed = trillion::writePoses();
  trillion::dropDiverged();
  return posed;
}

/// Sets the restitution threshold, m/s², from the next step on (the world's `restitutionThreshold`
/// written live): no body is made again. Returns 0, or 1 before `jolt_init` or for a threshold that
/// is not a finite number from 0, nothing changed.
uint32_t jolt_restitution(float restitutionThreshold) {
  if (!world().system || !trillion::isThreshold(restitutionThreshold)) return 1;
  trillion::setRestitution(restitutionThreshold);
  return 0;
}

/// Sets how far bodies sink into each other before their contacts push them apart, m
/// (`PhysicsSettings::mPenetrationSlop`, `DEFAULT_PENETRATION_SLOP` as the module is made), from
/// the next step on (the world's `penetrationSlop` written live): no body is made again. Returns 0,
/// or 1 before `jolt_init` or for a slop that is not a number from 0 to 0.1, nothing changed.
uint32_t jolt_penetration_slop(float slop) {
  if (!world().system || !(slop >= 0 && slop <= 0.1f)) return 1;
  trillion::setSlop(slop);
  return 0;
}

/// Sets the fixed step, s, from the next step on (the world's `fixedStep` written live): no body is made again. What reads
/// the step as it goes reads the new one; what was made with it — the restitution speed, the soft
/// bodies' bend floors and held pressure, the vehicles' anti-roll bars — is set again for it in
/// place, every body, wheel and engine moving on as it moved. Returns 0, or 1 before `jolt_init`
/// or for a step that is not a finite number of seconds above 0, nothing changed.
uint32_t jolt_fixed_step(float step) {
  if (!world().system || !trillion::isStep(step)) return 1;
  world().fixedStep = step;
  trillion::setRestitution(world().restitutionThreshold);
  trillion::restepSofts();
  trillion::restepVehicles();
  return 0;
}

/// Bounds the jobs a step splits its work into at `count`, from 1 to the threads the world was
/// made with: Jolt computes the same step on any count, only split otherwise. Returns the bound.
uint32_t jolt_concurrency(uint32_t count) {
  trillion::BoundedPool *pool = trillion::bounded;
  if (!pool) return 1;
  pool->bound = std::clamp(int(count), 1, pool->pool.GetMaxConcurrency());
  return uint32_t(pool->bound);
}

uint32_t jolt_event_count() { return world().eventWords / trillion::EVENT_WORDS; }
/// Enters the last step's event buffer could not hold (their leaves are never sent).
uint32_t jolt_dropped_events() { return world().dropped; }
/// What the last step's collision could not hold (`EPhysicsUpdateError` bits: 1 manifold cache,
/// 2 body pairs, 4 contact constraints): contacts were missed, the budget is too small.
uint32_t jolt_update_error() { return world().updateError; }
/// The last step's bodies whose shape was refused: their count, then each engine id.
uint32_t jolt_refused_count() { return uint32_t(world().refused.size()); }
uint32_t jolt_refused(uint32_t i) { return world().refused[i]; }
/// The last step's bodies whose pose or vertices went non-finite, taken out: count, engine ids.
uint32_t jolt_diverged_count() { return uint32_t(world().diverged.size()); }
uint32_t jolt_diverged(uint32_t i) { return world().diverged[i]; }
/// The last step's kinematic bodies added: their count, then each engine id, and the centre of
/// mass of its shape along `axis` (0 x, 1 y, 2 z), metres in its frame (`World::centred`).
uint32_t jolt_centred_count() { return uint32_t(world().centred.size()); }
uint32_t jolt_centred(uint32_t i) { return world().centred[i].first; }
float jolt_centre(uint32_t i, uint32_t axis) { return world().centred[i].second[int(axis)]; }
uint32_t jolt_error() { return world().error; }
/// Leaves still owed from a step whose event buffer was full: the next step writes them first.
uint32_t jolt_owed_leaves() { return uint32_t(world().leaving.size()); }
uint32_t jolt_active_count() {
  const PhysicsSystem &system = *world().system;
  return system.GetNumActiveBodies(EBodyType::RigidBody) + system.GetNumActiveBodies(EBodyType::SoftBody);
}

}  // extern "C"
