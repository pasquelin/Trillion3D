// What a module hands the one a session opened in its place makes (`jolt_carry_*`): the run-time
// state Jolt keeps of each thing the page lists — every dynamic body's place, turn, velocities and
// sleep, a soft body's vertices with their velocities; a vehicle's engine, gearbox, clutch and
// wheels —, and the length of its last step, which the first step of the new one warm-starts the
// vehicles' carried impulses by, written by Jolt's own `SaveState` and read back by its
// `RestoreState`, as Jolt rolls a system back (`StateRecorder`). The words between the two modules
// are theirs alone: the page carries them over unread, naming each thing by its id in either
// (`packages/sdk-browser/src/physics/session/sessionCarry.ts`).
#include "binding.h"
#include "blob.h"

#include <Jolt/Physics/Body/BodyLock.h>

#include <cstring>

using namespace JPH;

namespace trillion {

namespace {

/// The ids the page lists — its bodies' engine ids, then its vehicles' ids — and how many are
/// bodies'.
std::vector<uint32_t> ids;
uint32_t bodyCount = 0;
/// The world's state, then each listed thing's in their order — its byte count, then its bytes
/// padded to whole words; a lone 0 for one not found —, and whether it is read in after the next
/// step's commands.
std::vector<uint32_t> words;
bool due = false;

/// The body engine id `engine` names, read: none when gone, or frozen beyond the view's range —
/// its velocities kept aside, given back on its return (`report.cpp`), which a module made in its
/// place knows nothing of: that one makes it again as the page last saw it, and freezes it again.
bool saveBody(uint32_t engine, StateRecorder &out) {
  const Slot *slot = slotOf(engine);
  if (!slot || slot->frozen) return false;
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), slot->id);
  if (!lock.Succeeded()) return false;
  world().system->SaveBodyState(lock.GetBody(), out);
  return true;
}

/// Jolt's body restore notifies the broad phase of its new bounds and lists it awake or asleep
/// as it was, but tells no activation listener: one put to sleep so is told to the page's own
/// (`Listener::OnBodyDeactivated`), as Jolt's own sleep is, so its last pose goes out at rest.
bool restoreBody(uint32_t engine, StateRecorder &in) {
  const Slot *slot = slotOf(engine);
  if (!slot) return false;
  BodyLockWrite lock(world().system->GetBodyLockInterfaceNoLock(), slot->id);
  if (!lock.Succeeded()) return false;
  Body &body = lock.GetBody();
  const bool awake = body.IsActive();
  world().system->RestoreBodyState(body, in);
  if (awake && !body.IsActive()) world().listener.OnBodyDeactivated(body.GetID(), body.GetUserData());
  return true;
}

/// The world's last step length (Jolt's global state: what a step's warm start is scaled by), its
/// gravity kept as the page's commands set it.
bool saveWorld(uint32_t, StateRecorder &out) {
  world().system->SaveState(out, EStateRecorderState::Global);
  return true;
}

bool restoreWorld(uint32_t, StateRecorder &in) {
  PhysicsSystem &system = *world().system;
  const Vec3 gravity = system.GetGravity();
  system.RestoreState(in);
  system.SetGravity(gravity);
  return true;
}

/// Appends the state `save` writes of the thing `id` names: its byte count, then its bytes.
template <class Save> void put(Save save, uint32_t id) {
  StateBlob blob;
  if (!save(id, blob)) return words.push_back(0);
  const size_t bytes = blob.bytes.size(), at = words.size() + 1;
  words.push_back(uint32_t(bytes));
  words.resize(at + (bytes + 3) / 4, 0);
  std::memcpy(words.data() + at, blob.bytes.data(), bytes);
}

/// Reads the state at word `at` of the carry buffer into the thing `id` names, `at` moved past
/// it, when a save of that thing now is as long (counted, `StateCount`): made alike — a body of
/// the same kind, a soft body of as many vertices, a vehicle of the same controller and wheels —,
/// the state reads where it was written; any other is left as made.
template <class Save, class Restore> void take(Save save, Restore restore, uint32_t id, size_t &at) {
  if (at >= words.size()) return;
  const uint32_t bytes = words[at];
  const uint32_t *entry = words.data() + at + 1;
  at += 1 + (size_t(bytes) + 3) / 4;
  // None kept, or words that hold less than they claim: nothing read.
  if (bytes == 0 || at > words.size()) return;
  StateCount now;
  if (!save(id, now) || now.bytes != bytes) return;
  StateBlob kept(reinterpret_cast<const uint8_t *>(entry), bytes);
  restore(id, kept);
}

}  // namespace

void loadCarry() {
  if (!due) return;
  due = false;
  size_t at = 0;
  take(saveWorld, restoreWorld, 0, at);
  for (size_t i = 0; i < ids.size(); ++i) {
    if (i < bodyCount) take(saveBody, restoreBody, ids[i], at);
    else take(saveVehicle, restoreVehicle, ids[i], at);
  }
  ids.clear();
  ids.shrink_to_fit();
  words.clear();
  words.shrink_to_fit();
}

}  // namespace trillion

extern "C" {

/// Lists `bodies` engine ids, then `vehicles` vehicle ids, which the page writes where this
/// returns: the things whose state the next save writes, or the next load reads into
/// (`0xFFFFFFFF` for one not made here). Each in the order the other module listed them.
uint32_t *jolt_carry_ids(uint32_t bodies, uint32_t vehicles) {
  trillion::bodyCount = bodies;
  trillion::ids.assign(size_t(bodies) + vehicles, trillion::MISS);
  return trillion::ids.data();
}

/// Writes the state of each listed thing, as the last step left it, into the carry buffer
/// (`jolt_carry_buffer`); returns its word count.
uint32_t jolt_carry_save() {
  trillion::words.clear();
  trillion::put(trillion::saveWorld, 0);
  for (size_t i = 0; i < trillion::ids.size(); ++i) {
    if (i < trillion::bodyCount) trillion::put(trillion::saveBody, trillion::ids[i]);
    else trillion::put(trillion::saveVehicle, trillion::ids[i]);
  }
  return uint32_t(trillion::words.size());
}

/// The carry buffer, `count` words long: read after a save; written, in the module made in its
/// place, before a load.
uint32_t *jolt_carry_buffer(uint32_t count) {
  trillion::words.resize(count);
  return trillion::words.data();
}

/// The carry buffer read into the listed things after the next step's commands, which make them,
/// before any of them steps.
void jolt_carry_load() { trillion::due = true; }

}  // extern "C"
