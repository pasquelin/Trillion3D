// The event records the contact listeners share, rigid pairs (`contacts.cpp`) and soft ones
// (`softContacts.cpp`): pairs keyed by engine ids, enters and leaves in the event buffer.
#pragma once

#include "binding.h"

#include <algorithm>

namespace trillion {

/// The key of the pair of engine ids `a` and `b`, in either order.
uint64_t pairKey(uint32_t a, uint32_t b);
/// Set on a pair's count once its enter reached the event buffer: only then is a leave owed.
constexpr uint32_t ENTERED = 0x80000000u;
/// Writes one event record (`EventType`); false when the event buffer is full.
bool pushEvent(uint32_t type, uint32_t a, uint32_t b, float impulse, JPH::Vec3 point);
/// A leave the buffer cannot take waits for the next step: an enter the page saw always ends.
void pushLeave(uint64_t key);
/// Whether the body of engine id `engine` asked for contact events.
bool wantsEvents(uint32_t engine);
/// The engine id of a body a contact names, or `~0u` when that body was removed since.
uint32_t live(const JPH::BodyID &id);
/// What a contact callback saw during `Update`: a rigid pair's sub-shape contact added or removed,
/// a soft body's touch, or a ragdoll's part `a` struck by body `b` — for STRUCK, `point` is the
/// impulse it took (N·s, world) and `impulse` the speed `b` came into it at along it (m/s) —;
/// `passes` whether an ADDED or SOFT pair passes through each other, a sensor's or an overlap's
/// (its enter an EVENT_OVERLAP: no real touch); `order` is the global order the callbacks ran in.
struct ContactRecord {
  enum Kind : uint32_t { ADDED, REMOVED, SOFT, STRUCK } kind;
  uint32_t a, b;
  float impulse;
  JPH::Float3 point;
  bool passes;
  uint64_t order;
};
/// Keeps `record` in the calling thread's own list, next in the global order: during `Update` the
/// callbacks only read the pairs, and take no lock.
void deferContact(ContactRecord record);
/// A body's inverse mass, 0 unless it is dynamic.
inline float inverseMass(const JPH::Body &body) {
  return body.IsDynamic() ? body.GetMotionProperties()->GetInverseMass() : 0.0f;
}
/// A body's inverse inertia in world space, zero unless it is dynamic.
inline JPH::Mat44 inverseInertia(const JPH::Body &body) {
  return body.IsDynamic() ? body.GetInverseInertia() : JPH::Mat44::sZero();
}
/// The inverse mass `body` opposes to an impulse along a direction at a point, `arm` being that
/// point's offset from its centre of mass crossed with the direction (world space):
/// `m⁻¹ + arm·I⁻¹ arm`, 0 for a body that is not dynamic.
inline float inverseMassAlong(const JPH::Body &body, JPH::Vec3 arm) {
  return inverseMass(body) + arm.Dot(inverseInertia(body).Multiply3x3(arm));
}
/// The approach speed along the normal the solver takes out of a contact: all of `speed`, and
/// `restitution` times more when it comes faster than `threshold` (it bounces back).
inline float bounced(float speed, float restitution, float threshold) {
  return speed > threshold ? (1 + restitution) * speed : speed;
}

}  // namespace trillion
