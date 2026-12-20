// Flat, batched C API over Jolt Physics for the engine's physics worker. One `jolt_step` call per
// fixed step reads a command buffer and writes a pose buffer and an event buffer; no per-object
// wrapper crosses the boundary. The word layouts are `packages/sdk-core/src/physics/layout.ts`
// (PHYSICS_LAYOUT_VERSION), printed into `layout.h`.
#pragma once

#include <Jolt/Jolt.h>

#include <Jolt/Core/JobSystem.h>
#include <Jolt/Core/Mutex.h>
#include <Jolt/Core/TempAllocator.h>
#include <Jolt/Physics/Body/BodyActivationListener.h>
#include <Jolt/Physics/Collision/ContactListener.h>
#include <Jolt/Physics/PhysicsSystem.h>
#include <Jolt/Physics/SoftBody/SoftBodyContactListener.h>

#include "filters.h"
#include "layout.h"
#include "pairIndex.h"

#include <cstdint>
#include <unordered_map>
#include <vector>

namespace trillion {

struct Slot {
  JPH::BodyID id;
  /** The engine id the page gave the body (slot and generation). */
  uint32_t engine = 0;
  uint32_t flags = 0;
  uint32_t sent = 0;  ///< The step whose pose buffer holds its record: one per body and step.
  /** In use; its shape refused (commands naming it skipped until the page removes it). */
  bool used = false, refused = false;
  /** Listed in `World::waiting`, as it froze. */
  bool waiting = false;
  /** Deactivated beyond the range, or decorative out of view; its velocities are kept here and
   *  given back on return. */
  bool frozen = false;
  /** A soft body (`soft.cpp`): a teleport carries its vertices; it takes no kinematic move,
   *  velocity, impulse, joint or vehicle. */
  bool soft = false;
  /** Its place in `soft.cpp`'s list, kept in step with it: a teleport finds it without a scan. */
  uint32_t softAt = 0;
  /** A ragdoll's part (`ragdoll.cpp`), of the ragdoll whose id slot is `rig`: its pose goes in its
   *  ragdoll's record, not the pose buffer, and its removal takes the whole ragdoll out. */
  bool part = false;
  uint32_t rig = 0;
  /** The ragdolls' hands that hold it — a weapon, a grip (`countHeld`) —: a contact of a body none
   *  holds asks no ragdoll whether it passes through (`ragdollHolds`). */
  uint32_t held = 0;
  /** A height field's samples a side and its frame's scale, as its ADD gave them: what its writes
   *  are read in (`terrain.cpp`); 0 samples for any other body. */
  uint32_t fieldSamples = 0;
  JPH::Float3 fieldScale = {1, 1, 1};
  /** Writes since it rested: a body's pose, a soft body's vertices, a vehicle's state go while
   *  it moves and `writes` times at rest; `rests` says when to skip. */
  uint32_t restWrites = 0;
  bool rests(bool active, uint32_t writes) {
    return active ? (restWrites = 0, false) : restWrites >= writes || (++restWrites, false);
  }
  /** Frozen beyond the range: surely still beyond it while `World::travel` stays below this and
   *  `World::viewEpoch` is `farEpoch` (the eye came no nearer than it travelled; `report.cpp`). */
  double farUntil = -1;
  uint32_t farEpoch = 0;
  /** The steps its last MOVE_KINEMATIC still runs after the last one taken: one count a body,
   *  whatever moves the page wrote it since (`World::moving`); 0, it is driven by none. */
  uint32_t moveLeft = 0;
  JPH::Vec3 linear = JPH::Vec3::sZero(), angular = JPH::Vec3::sZero();
  /** Its gravity scale, as ADD and GRAVITY_SCALE gave it: what a vehicle's own gravity, which
   *  Jolt applies in its place, gives back when it ends (`vehicleTune.cpp`). */
  float gravityScale = 1;
  /** The ragdolls' drives counted when ADD made its body (`World::drives`): added since they were
   *  last driven while it holds the count of now; 0 for a body no ADD made. */
  uint32_t added = 0;
};

/** The page's view (VIEW command): what is simulated (range) and what is sent (the cone). */
struct View {
  JPH::Vec3 eye = JPH::Vec3::sZero(), facing = JPH::Vec3(0, 0, -1);
  /** Half angle of the cone around `facing` that holds the frame; 0 sees everything. */
  float halfCone = 0;
  /** Beyond this distance, bodies are frozen; 0 is no range. */
  float range = 0;
  /** cos and sin of `halfCone`, for the cone test without inverse trigonometry (`report.cpp`). */
  float cosHalf = 1, sinHalf = 0;
};

/** A kinematic body on its way to the pose a MOVE_KINEMATIC gave it, by its slot, which counts the
 *  steps its move still runs (`Slot::moveLeft`, `World::moving`). */
struct KinematicMove {
  JPH::BodyID id;
  uint32_t slot = 0;
};

class Listener final : public JPH::ContactListener,
                       public JPH::BodyActivationListener,
                       public JPH::SoftBodyContactListener {
public:
  void OnContactAdded(const JPH::Body &a, const JPH::Body &b, const JPH::ContactManifold &manifold,
                      JPH::ContactSettings &settings) override;
  void OnContactPersisted(const JPH::Body &a, const JPH::Body &b, const JPH::ContactManifold &manifold,
                          JPH::ContactSettings &settings) override;
  void OnContactRemoved(const JPH::SubShapeIDPair &pair) override;
  /// A contact on a height field's hole is none (`terrain.cpp`, `validateTerrain`).
  JPH::ValidateResult OnContactValidate(const JPH::Body &a, const JPH::Body &b, JPH::RVec3Arg base,
                                        const JPH::CollideShapeResult &result) override;
  void OnBodyActivated(const JPH::BodyID &, JPH::uint64) override {}
  void OnBodyDeactivated(const JPH::BodyID &id, JPH::uint64 user) override;
  /// A soft body's contacts (`softContacts.cpp`).
  JPH::SoftBodyValidateResult OnSoftBodyContactValidate(const JPH::Body &soft, const JPH::Body &other,
                                                        JPH::SoftBodyContactSettings &settings) override;
  void OnSoftBodyContactAdded(const JPH::Body &soft, const JPH::SoftBodyManifold &manifold) override;

private:
  /// Jolt calls these from its jobs, on every thread of the pool at once.
  JPH::Mutex lock;
};

struct World {
  JPH::TempAllocator *temp = nullptr;
  JPH::JobSystem *jobs = nullptr;
  JPH::PhysicsSystem *system = nullptr;
  Listener listener;
  std::vector<Slot> slots;
  /// Jolt body index -> engine id, so a contact's removal names the bodies it was reported with.
  std::vector<uint32_t> engineOf;
  /** Engine ids of the bodies Jolt put to sleep during the step. */
  std::vector<uint32_t> deactivated;
  /** Frozen bodies: examined again every step, each as its margin allows (`report.cpp`). */
  std::vector<uint32_t> waiting;
  View view;
  /** Distance the eye has travelled, summed over the VIEW commands; `viewEpoch` counts range changes
   *  and non-finite eyes. */
  double travel = 0;
  uint32_t viewEpoch = 1;
  /** Counts the changes of what stands still — a static body removed or moved, a height field
   *  written — and of up (gravity): the ground proved under the ragdolls' soles stands while it
   *  does not move on (`Leg::proved`). A body added only adds to what a cast meets. */
  uint32_t staticEpoch = 1;
  /** Counts the steps that drove the ragdolls (`driveRagdolls`), from 1: a body whose slot holds
   *  the count of now (`Slot::added`) was added since. A ragdoll set on its ground, its targets
   *  still, reads its ground again for one added within its reach, which may lie in its parts
   *  (`groundHolds`), asked at each of those steps. */
  uint32_t drives = 1;
  /** The bodies whose friction changed (MATERIAL) since the ragdolls last read their grips: what a
   *  planted sole on one of them grips by is read anew (`Leg::grip`), no ground looked for again —
   *  no other sole read. */
  std::vector<JPH::BodyID> frictionChanged;
  /** Touching pairs by engine ids: sub-shape contacts counted, `ENTERED` once the page was told;
   *  a soft body's with the step that last saw it touch (`softContacts.cpp`). */
  PairIndex pairs;
  /** Leaves that found the event buffer full: written first at the next step, never lost. */
  std::vector<uint64_t> leaving;
  /** This step's bodies (engine ids) whose shape was refused, whose pose or vertices went
   *  non-finite (sent nothing, taken out); then its enters the buffer dropped. */
  std::vector<uint32_t> refused, diverged;
  /** This step's kinematic bodies added, each the centre of mass of the shape it was built on, in
   *  its frame (`Shape::GetCenterOfMass`): what `MoveKinematic` moves, and what the page reads its
   *  velocity at (`jolt_centred`). */
  std::vector<std::pair<uint32_t, JPH::Float3>> centred;
  uint32_t dropped = 0;
  std::unordered_map<uint64_t, JPH::RefConst<JPH::Shape>> primitives;
  uint32_t *buffers[3] = {nullptr, nullptr, nullptr};
  uint32_t capacity[3] = {0, 0, 0}, eventWords = 0, error = NONE;
  uint32_t updateError = 0, step = 0;  ///< What the last Update could not hold (bits); runs so far.
  /** The page's fixed step, s (`jolt_init`), the only step the world advances by; and whether
   *  this run advances by it (`jolt_step`): the seconds it advances, `elapsed`. */
  float fixedStep = 0;
  /** The page's restitution threshold, m/s² (`jolt_init`, `jolt_restitution`), and the approach
   *  speed, m/s, below which a contact does not bounce: that threshold times the fixed step. */
  float restitutionThreshold = 0, restitutionSpeed = 0;
  bool stepping = false;
  /** The fixed steps of the page's frame this run's kinematic moves reach their pose over
   *  (`jolt_step`): at least 1, the next step for a run without one. */
  uint32_t frameSteps = 1;
  /** The kinematic bodies a MOVE_KINEMATIC drives, each listed once however often it is moved, its
   *  slot counting the steps its last move still runs (`Slot::moveLeft`): stopped at its pose once
   *  none is left (`stopKinematic`). A body not moved is never listed. */
  std::vector<KinematicMove> moving;
  float elapsed() const { return stepping ? fixedStep : 0.0f; }
  /** The seconds the world has advanced, each run's `elapsed`: a paused run's none. */
  double time = 0;
};

World &world();

/// The slot whose body engine id `engine` names, or null: past the slots, free, or another body's
/// since (its generation moved on).
inline Slot *slotOf(uint32_t engine) {
  std::vector<Slot> &slots = world().slots;
  const uint32_t index = engine & INDEX_MASK;
  return index < slots.size() && slots[index].used && slots[index].engine == engine ? &slots[index] : nullptr;
}

/// The index of the slot of the simulated body `id` (valid).
inline uint32_t slotIndexOf(JPH::BodyID id) { return world().engineOf[id.GetIndex()] & INDEX_MASK; }

/// Executes `words` command words; returns false (with `world().error` set) on the first failure.
bool runCommands(const uint32_t *words, uint32_t count);
/// After a step: each kinematic move counts it, and a body whose move it ended stops at the pose
/// it was sent — its speed was that move's alone (`World::moving`). Nothing for a world that
/// moved none.
void stopKinematic();
/// The page's leave for every pair a body being removed was in; its later removal is ignored.
void leaveAll(uint32_t engine);
/// Takes the body in slot `index` out of the simulation: its pairs left, its joints and vehicles;
/// `wakes`, it leaves the world for good and what rested on it asleep is woken (`REMOVE_WAKES`).
void removeBody(uint32_t index, bool wakes = false);
/// Wakes what stands within `about` and a contact's reach of it — what rested on a body that leaves
/// or that it now passes through —, but the parts of a ragdoll the level of detail paused.
void wakeAbout(JPH::AABox about);
/// The shape an ADD command (`w`, from its opcode) describes, or null when refused.
JPH::RefConst<JPH::Shape> shapeOf(const uint32_t *w);
/// The capsule of `radius` whose cylinder reaches `half` each way of its centre along its y, about
/// that centre (`shapes.cpp`): a body's, a query's and a ragdoll part's capsule, made the sphere of
/// its radius where Jolt's contacts on its side would lie farther off it than that sphere falls
/// short of it. The character keeps its capsule: its own sweep reads the other body's face, never
/// its own.
JPH::RefConst<JPH::Shape> capsuleShape(float half, float radius);
/// An ADD command's mass frame — a primitive's 3 or 12 data words, a cooked shape's past its handle:
/// its centre of mass, then the inertia about it (nine, column-major) — and its `words`; null, 0,
/// for none.
const uint32_t *massFrame(const uint32_t *w, uint32_t &words);
/// Writes the leaves a full event buffer held back at the last step, before anything else.
void sendOwedLeaves();
/// After `Update`, the contact records of every thread in one order no thread decides
/// (`contacts.cpp`): the pairs counted, the enters and leaves written.
void replayContacts();
/// Runs the BUOYANCY command at `w` (`buoyancy.cpp`); returns its word count.
uint32_t runBuoyancy(const uint32_t *w);
/// Writes the poses of the dynamic bodies that moved during the step; returns their count.
uint32_t writePoses();
/// Takes the page's VIEW command (`report.cpp`): the eye's travel summed, a new range counted.
void setView(View next);

/// The character's commands and state (`character.cpp`, layout.ts).
/// Runs one character command; returns its word count.
uint32_t characterCommand(const uint32_t *w);
/// Moves the character by the velocity this step's CHARACTER_MOVE asked for, before the bodies.
void moveCharacter(float dt);
/// Brings the character on its feet down onto a floor that stepped away under it, once the
/// bodies have stepped.
void followFloor(float dt);
/// Writes the character's state once the bodies have stepped.
void writeCharacter();
/// Whether `id` is the character's inner capsule.
bool isCharacterBody(const JPH::BodyID &id);
/// Moves the character by `by` at once, its inner capsule with it: the ground raised under its
/// feet (`terrainLift.cpp`), its movement following its floor.
void liftCharacter(JPH::Vec3 by);

/// The joints' commands (`joints.cpp`, layout.ts JOINT_WORDS); JOINT is followed by its kind's own
/// words, their count in its word 7.
/// Runs one joint command; returns its word count.
uint32_t jointCommand(const uint32_t *w);
/// Takes out the joints of the body in slot `index`, before the body is removed.
void dropJoints(uint32_t index);
/// After a step of `dt` seconds, takes out the joints pulled past their break force.
void breakJoints(float dt);

/// The vehicles' commands (`vehicles.cpp`, vehicleLayout.ts): VEHICLE, VEHICLE_TUNE, UNVEHICLE and
/// DRIVE. Runs one vehicle command; returns its word count.
uint32_t vehicleCommand(const uint32_t *w);
/// Takes out the vehicles on the body in slot `index`, before the body is removed.
void dropVehicles(uint32_t index);
/// Hands each vehicle its driver's input before a step of `dt` seconds.
void driveVehicles(float dt);
/// Writes the vehicles' state once the bodies have stepped.
void writeVehicles();
/// Writes the run-time state of the vehicle the page's id `id` names — Jolt's `VehicleConstraint`
/// state (its engine's rpm, its gearbox's gear, clutch and shift timers, each wheel's spin, angle
/// and suspension) and the hand on its wheel and its parking — or reads it back: false when `id`
/// names none (`carry.cpp`).
bool saveVehicle(uint32_t id, JPH::StateRecorder &out);
bool restoreVehicle(uint32_t id, JPH::StateRecorder &in);
/// The states a module carried over from the one it replaces (`carry.cpp`), read into the things
/// the step's commands just made, before they step; nothing when none is due.
void loadCarry();

/// The ragdolls' commands (`ragdoll.cpp`, ragdollLayout.ts): RAGDOLL followed by its parts,
/// RAGDOLL_DRIVE and RAGDOLL_POSE by their per-part words.
/// Runs one ragdoll command, its word count in `words`; false (with `world().error`) on a bad one.
bool ragdollCommand(const uint32_t *w, uint32_t &words);
/// Takes out the ragdoll whose part is in slot `index`, every part with it (`removeBody`).
void dropRagdollOf(uint32_t index);
/// The ragdoll whose part is in slot `index` was pushed by `impulse` (N·s, world): its stagger and
/// its head guard (`ragdollReflexes.cpp`), and a planted sole swept past what its friction holds
/// (`ragdollGround.cpp`). Struck by a body (`contacts.cpp`) moving at `striker` m/s into the part
/// along `impulse` as they met, one too light to move it (`stagger.struck` of `stagger.speed`) is
/// none, and its reflexes feel `bump.felt` of the share that body brought (`bump.share`); a blow
/// they answer is written for a ragdoll that asks it (`EVENT_STRUCK`), naming that body, engine id
/// `by`.
void noteRagdollHit(uint32_t index, JPH::Vec3 impulse, bool struckByBody = false, float striker = 0,
                    uint32_t by = MISS);
/// Whether slot `index` is a part of a ragdoll whose reflexes run and answer the blows of a body
/// whose filter is `by` — its channel one of the ragdoll's `struckBy` (RAGDOLL_COLLISION): what a
/// blow on it is noted for. Read during the step, from any thread: nothing written.
bool ragdollReacts(uint32_t index, JPH::ObjectLayer by);
/// The mass of the ragdoll's part in slot `index` and of all that hangs from it, kg, as simulated —
/// what its reflexes weigh a blow on it against (`noteRagdollHit`); 0 for a slot of no ragdoll's
/// part. Read during the step, from any thread: nothing written.
float ragdollStruckMass(uint32_t index);
/// Whether slot `index` is a part of a ragdoll whose acts read the water (`noteRagdollWater`): one
/// asked none is borne up by the water alone, nothing of it noted.
bool ragdollReadsWater(uint32_t index);
/// The water reaches the ragdoll's part in slot `index` at this step (`buoyancy.cpp`), one whose
/// acts read it (`ragdollReadsWater`): `share` of its volume under the surface, which stands `level`
/// high along up over it, the water a medium of `yield` and `suction` Pa (none: water) — what its
/// acts in a medium read (`ragdollActsMedia.cpp`), noted before the ragdolls are driven; a part the
/// water does not reach is noted nothing.
void noteRagdollWater(uint32_t index, float share, float level, float yield, float suction);
/// What a medium that yields — mud: `yield` Pa against a motion through it, `suction` Pa against a
/// rise out of it, each over the area the part of `body`'s bounds under the surface — `share` of it
/// under — shows along that way (`areaSeen`): a sole sunk level its whole underside — holds `body`
/// by as it starts to rise along `rise` (a length 1) out of it, N: the
/// medium's own hold (`buoyancy.cpp` holdInMud) at a rise, what a leg must pull its foot out with.
float mudHold(const JPH::Body &body, JPH::Vec3Arg rise, float share, float yield, float suction);
/// The density of the flesh of the ragdoll's part in slot `index`, kg/m³: its flesh's own mass over
/// its capsule's volume (`RAGDOLL_PART_AT.flesh`), never the mass it is simulated at, held near its
/// parent's along its chain — what the world's water bears it as (`buoyancy.cpp`); 0 for a slot of
/// no ragdoll's part.
float ragdollFleshDensity(uint32_t index);
/// Whether slot `index` is a part of a ragdoll the level of detail paused (`RAGDOLL_ASLEEP`): it
/// waits asleep as it is until its drive wakes it (`ragdoll.cpp`).
bool ragdollPaused(uint32_t index);
/// A body left the world: no ragdoll grips it, aims with it or carries it any more
/// (`ragdollTargets.cpp`).
void forgetBody(JPH::BodyID body);
/// `ground` left the world for good: each ragdoll a planted sole of which stood on it is roused
/// (`rouseRig`), asleep on its feet or not — it feels its ground go, falls or hangs, and what it
/// grips bears its weight as it tires (`ragdollTargets.cpp`).
void rouseStanding(JPH::BodyID ground);
/// A body a ragdoll's hand grips was put elsewhere at once: each ragdoll gripping it runs its
/// controller before the next step, at rest or not, which opens a grip whose ends parted
/// (`ragdollGrab.cpp` holdGrip) rather than have its joint yank them together.
void redriveHolders(JPH::BodyID body);
/// The page jointed (`on`) or unjointed the body `body` and the ragdoll part in slot `part`, by
/// the joint `joint`: what the part's ragdoll carries, its balance counts (`joints.cpp`).
void carryBody(uint32_t part, JPH::BodyID body, uint32_t joint, bool on);
/// Whether the ragdoll whose part is in slot `part` holds `other`: what a hand aims with, or what
/// the part — the end of an arm — grips, closed around it. The two never collide (`contacts.cpp`).
/// `ragdollsHold` says whether any ragdoll holds or grips a body (`noteHeld`).
bool ragdollHolds(uint32_t part, JPH::BodyID other);
extern bool ragdollsHold;
/// Drives each ragdoll's parts for a step of `dt` seconds, before the bodies move.
void driveRagdolls(float dt);
/// Closes, once the bodies have stepped, the joints of each ragdoll held to what the solve never
/// moves, outward from its holds (`ragdollHeld.cpp`).
void closeHeldRagdolls();
/// Writes the ragdolls' state once the bodies have stepped.
void writeRagdolls();

/// The soft bodies' command (`soft.cpp`, softCommands.ts): its fixed words, then per vertex
/// `SOFT_VERTEX_WORDS` (`words.h`), then its triangle corners, then a cooked body's settings bytes.
/// Makes the soft body a SOFT command describes; false (with `world().error`) on a bad command.
bool addSoft(const uint32_t *w);
/// Moves the soft body in `slot` at once to `position` and `rotation`: its vertices carried
/// as they lie, their simulation kept, and written back in the frame of that new place; carried
/// further than `SOFT_TELEPORT` (`soft.cpp`), it starts again at rest in its rest shape there.
void teleportSoft(const Slot &slot, JPH::Vec3 position, JPH::Quat rotation);
/// Holds the soft body in `slot`, or every one, to the pull it is under now — its speed, and the
/// spread of its velocities past which it diverged (`soft.cpp`) —: after its gravity scale, or the
/// gravity, changed.
void holdSoft(const Slot &slot);
void holdSofts();
/// Every soft body made again at the world's fixed step (`jolt_fixed_step`), in place, its
/// vertices moving on as they moved: its bends floored again from its command's (`floorBends`),
/// its gas held again (`hold`).
void restepSofts();
/// Every vehicle's anti-roll bars made again at the world's fixed step (`vehicles.cpp`): the one
/// part of a vehicle its step was read into; its wheels, engine and gear keep turning.
void restepVehicles();
/// Writes the vertices of the soft bodies the step moved, once the bodies have stepped.
void writeSoft();
/// After a collision step, the leaves of the soft pairs a soft body it moved no longer touches.
void leaveSoft();
/// Whether `soft`'s pins hang inside `other`, a static body its bounds met: the cloth near a pin
/// starts in its shape. Such a support is passed through (`softContacts.cpp`). Called during
/// `Update`, on the one thread that collides `soft`.
bool hangsOn(const JPH::Body &soft, const JPH::Body &other);

}  // namespace trillion
