// Contact events: the pairs a body touches, their enters and leaves in the event buffer, and the
// bodies Jolt puts to sleep. Jolt calls the listener from its jobs, on every pool thread at once:
// each call keeps a record in its own thread's list, so no call waits on another, and the step
// replays them all once `Update` is done in one order that depends on no thread (`canonical`): a
// pool of any size sends the single thread's events in the single thread's order.
#include "contacts.h"
#include "joints.h"
#include "terrain.h"

#include <Jolt/Physics/Collision/EstimateCollisionResponse.h>

#include <atomic>
#include <memory>

using namespace JPH;

namespace trillion {

uint64_t pairKey(uint32_t a, uint32_t b) {
  return a < b ? (uint64_t(a) << 32) | b : (uint64_t(b) << 32) | a;
}

bool pushEvent(uint32_t type, uint32_t a, uint32_t b, float impulse, Vec3 point) {
  World &w = world();
  if (w.eventWords + EVENT_WORDS > w.capacity[2]) return false;
  uint32_t *e = w.buffers[2] + w.eventWords;
  float *f = reinterpret_cast<float *>(e);
  e[0] = type;
  e[1] = a;
  e[2] = b;
  f[3] = impulse;
  f[4] = point.GetX();
  f[5] = point.GetY();
  f[6] = point.GetZ();
  w.eventWords += EVENT_WORDS;
  return true;
}

void pushLeave(uint64_t key) {
  if (!pushEvent(EVENT_END, uint32_t(key >> 32), uint32_t(key), 0.0f, Vec3::sZero()))
    world().leaving.push_back(key);
}

bool wantsEvents(uint32_t engine) {
  return (world().slots[engine & INDEX_MASK].flags & EVENTS) != 0;
}

uint32_t live(const BodyID &id) {
  uint32_t engine = world().engineOf[id.GetIndex()];
  const Slot &slot = world().slots[engine & INDEX_MASK];
  return slot.used && slot.id == id ? engine : ~0u;
}

void sendOwedLeaves() {
  std::vector<uint64_t> owed;
  owed.swap(world().leaving);
  for (uint64_t key : owed) pushLeave(key);
}

void leaveAll(uint32_t engine) {
  World &w = world();
  // Only the body's own pairs (PHY-15), a copy since leaving them unlists them, in key order so
  // that the leaves are written in the same order every run.
  static std::vector<uint64_t> keys;
  keys = w.pairs.of(engine & INDEX_MASK);
  std::sort(keys.begin(), keys.end());
  for (uint64_t key : keys) {
    auto at = w.pairs.find(key);
    if (at->second.count & ENTERED) pushLeave(key);
    w.pairs.erase(at);
  }
}

namespace {

/// Bodies that overlap by their filters (`filters.h`) pass through each other and report it: their
/// contact is a sensor's, no collision response.
void passThrough(const Body &a, const Body &b, ContactSettings &settings) {
  if (takenLayers(a.GetObjectLayer(), b.GetObjectLayer()) == Meeting::Overlap)
    settings.mIsSensor = true;
}

/// Whether the body of engine id `part`, a part of a ragdoll whose reflexes run, is struck by
/// `striking` (engine id `by`): a body that moves — dynamic or kinematic, not the static scene a
/// fall lands on —, of no part of the same ragdoll, of a channel the ragdoll answers (`struckBy`).
/// As Unreal's physical animation answers any impact, its reflexes answer that blow as they answer
/// a hit (`noteRagdollHit`).
bool struckPart(uint32_t part, uint32_t by, const Body &striking) {
  const Slot &own = world().slots[part & INDEX_MASK], &other = world().slots[by & INDEX_MASK];
  if (!own.part || striking.IsStatic() || (other.part && other.rig == own.rig)) return false;
  return ragdollReacts(part & INDEX_MASK, striking.GetObjectLayer());
}

/// How much harder than Jolt's estimate — the struck part met alone, at its own mass — the blow of
/// `striking` on ragdoll part `struck` (engine id `part`) is, its reflexes weighing it against the
/// part and all that hangs from it (`ragdollStruckMass`): the estimate's reduced mass of the two
/// bodies, the struck one's mass that whole's, the striker's its own — a kinematic one none to
/// spare. The same mass basis on both sides of the hit's measure (`noteRagdollHit`).
float subtreeBlow(const Body &struck, const Body &striking, uint32_t part) {
  float own = struck.GetMotionProperties()->GetInverseMass(), whole = ragdollStruckMass(part & INDEX_MASK);
  float other = striking.IsDynamic() ? striking.GetMotionProperties()->GetInverseMass() : 0.0f;
  return own > 0 && whole > 0 ? (other + own) / (other + 1 / whole) : 1.0f;
}

/// Keeps the blow `push` (N·s, world) body `by`, coming into it at `striker` m/s along it, gave
/// ragdoll part `part`, noted once `Update` is done (`replayContacts`).
void deferStrike(uint32_t part, uint32_t by, Vec3 push, float striker) {
  ContactRecord record{ContactRecord::STRUCK, part, by, striker, Float3(0, 0, 0), false, 0};
  push.StoreFloat3(&record.point);
  deferContact(record);
}

}  // namespace

void Listener::OnContactPersisted(const Body &a, const Body &b, const ContactManifold &,
                                  ContactSettings &settings) {
  passThrough(a, b, settings);
}

void Listener::OnContactAdded(const Body &a, const Body &b, const ContactManifold &manifold,
                              ContactSettings &settings) {
  passThrough(a, b, settings);
  uint32_t ia = uint32_t(a.GetUserData()), ib = uint32_t(b.GetUserData());
  bool events = wantsEvents(ia) || wantsEvents(ib);
  bool solid = !settings.mIsSensor;
  bool strikesA = solid && struckPart(ia, ib, b), strikesB = solid && struckPart(ib, ia, a);
  if (!events && !strikesA && !strikesB) return;
  // Only a pair's first contact sends its impulse (`replayContacts`).
  // Estimated before the solver runs, at the pair's friction and restitution, bounced back past
  // the page's restitution speed, over the estimator's own iteration count.
  // A pair that passes through exerts none.
  float impulse = 0;
  if (solid) {
    CollisionEstimationResult estimate;
    EstimateCollisionResponse(a, b, manifold, estimate, settings, world().restitutionSpeed);
    for (float lambda : estimate.mContactImpulse) impulse += lambda;
  }
  RVec3 point = manifold.GetWorldSpaceContactPointOn1(0);
  if (events) {
    Float3 at;
    Vec3(point).StoreFloat3(&at);
    deferContact({ContactRecord::ADDED, ia, ib, impulse, at, !solid, 0});
  }
  // The normal moves body 2 out of the contact: it takes the impulse along it, body 1 against it —
  // each struck at the speed the other comes into it there along that way, read before the solver.
  Vec3 normal = manifold.mWorldSpaceNormal, push = normal * impulse;
  if (strikesA) deferStrike(ia, ib, -push * subtreeBlow(a, b, ia), -b.GetPointVelocity(point).Dot(normal));
  if (strikesB) deferStrike(ib, ia, push * subtreeBlow(b, a, ib), a.GetPointVelocity(point).Dot(normal));
}

ValidateResult Listener::OnContactValidate(const Body &a, const Body &b, RVec3Arg,
                                          const CollideShapeResult &result) {
  // A pair a joint keeps apart — a body hung so from a ragdoll's part, and every part of that
  // ragdoll —, a ragdoll's part and what its hand aims with, or the end of an arm and what it
  // grips, never collide.
  if (jointedApart(a, b)) return ValidateResult::RejectAllContactsForThisBodyPair;
  if (ragdollsHold) {
    const std::vector<Slot> &slots = world().slots;
    const std::vector<uint32_t> &engineOf = world().engineOf;
    uint32_t sa = engineOf[a.GetID().GetIndex()] & INDEX_MASK, sb = engineOf[b.GetID().GetIndex()] & INDEX_MASK;
    // A body no hand holds asks no ragdoll (`Slot::held`).
    bool partA = slots[sa].part && slots[sa].id == a.GetID(), partB = slots[sb].part && slots[sb].id == b.GetID();
    bool heldByA = partA && slots[sb].held && ragdollHolds(sa, b.GetID());
    bool heldByB = partB && slots[sa].held && ragdollHolds(sb, a.GetID());
    if (heldByA || heldByB) return ValidateResult::RejectAllContactsForThisBodyPair;
  }
  return validateTerrain(a, result.mSubShapeID1, b, result.mSubShapeID2);
}

void Listener::OnContactRemoved(const SubShapeIDPair &pair) {
  // A removed body's pairs were closed when it left (`leaveAll`).
  uint32_t ia = live(pair.GetBody1ID()), ib = live(pair.GetBody2ID());
  if (ia == ~0u || ib == ~0u) return;
  deferContact({ContactRecord::REMOVED, ia, ib, 0.0f, Float3(0, 0, 0), false, 0});
}

namespace {

/// The records of every thread that ran a callback, each list its own thread's; kept, never freed.
Mutex threadsLock;
std::vector<std::unique_ptr<std::vector<ContactRecord>>> threadRecords;
std::atomic<uint64_t> nextOrder{0};

/// The engine's own order, not Jolt's callback order: pair by pair, in key order, each pair's
/// records in the order its callbacks ran. Jolt runs one pair's callbacks one after the other, in
/// the same order on any thread count, and computes the same records: so sorted, they give the
/// single thread's events in one order a pool of any size gives too.
bool canonical(const ContactRecord &x, const ContactRecord &y) {
  uint64_t kx = pairKey(x.a, x.b), ky = pairKey(y.a, y.b);
  return kx != ky ? kx < ky : x.order < y.order;
}

/// The enter a pair's first record sends: a touch, or an overlap for a pair that passes through
/// each other (`ContactRecord::passes`), which the page tells no `contact`.
EventType enterOf(const ContactRecord &r) { return r.passes ? EVENT_OVERLAP : EVENT_BEGIN; }

/// A rigid pair's contact added: its first one sends the enter.
void added(World &w, const ContactRecord &r) {
  uint32_t &pair = w.pairs[pairKey(r.a, r.b)];
  if (pair++ != 0) return;
  // An enter the buffer cannot take is counted, and its leave is never sent.
  if (pushEvent(enterOf(r), r.a, r.b, r.impulse, Vec3(r.point))) pair |= ENTERED;
  else ++w.dropped;
}

/// A rigid pair's contact removed: its last one sends the leave, once the enter was sent.
void removed(World &w, const ContactRecord &r) {
  auto found = w.pairs.find(pairKey(r.a, r.b));
  if (found == w.pairs.end() || (--found->second.count & ~ENTERED) != 0) return;
  if (found->second.count & ENTERED) pushLeave(found->first);
  w.pairs.erase(found);
}

/// A soft body's touch: stamped with the step; the pair's first sends the enter.
void soft(World &w, const ContactRecord &r) {
  uint32_t *pair = w.pairs.touchSoft(pairKey(r.a, r.b), w.step);
  if (!pair) return;
  *pair = 1;
  if (pushEvent(enterOf(r), r.a, r.b, r.impulse, Vec3(r.point))) *pair |= ENTERED;
  else ++w.dropped;
}

}  // namespace

void deferContact(ContactRecord record) {
  thread_local std::vector<ContactRecord> *mine = nullptr;
  if (!mine) {
    std::lock_guard guard(threadsLock);
    mine = threadRecords.emplace_back(std::make_unique<std::vector<ContactRecord>>()).get();
  }
  record.order = nextOrder.fetch_add(1, std::memory_order_relaxed);
  mine->push_back(record);
}

void replayContacts() {
  World &w = world();
  static std::vector<ContactRecord> all;
  all.clear();
  for (auto &records : threadRecords) {
    all.insert(all.end(), records->begin(), records->end());
    records->clear();
  }
  std::sort(all.begin(), all.end(), canonical);
  for (const ContactRecord &r : all) {
    if (r.kind == ContactRecord::ADDED) added(w, r);
    else if (r.kind == ContactRecord::REMOVED) removed(w, r);
    else if (r.kind == ContactRecord::SOFT) soft(w, r);
    else noteRagdollHit(r.a & INDEX_MASK, Vec3(r.point), true, r.impulse, r.b);
  }
}

void Listener::OnBodyDeactivated(const BodyID &, uint64 user) {
  std::lock_guard guard(lock);
  world().deactivated.push_back(uint32_t(user));
}

}  // namespace trillion
