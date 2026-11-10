// What stands on the ground a height write changes (`terrain.h`). Jolt's height field meets a body
// from above alone: one the raised ground has swallowed sits under its triangles, met by none, and
// falls through. So before a write the bodies over the ground it changes — the written samples and
// a quad about them — are gathered, each with what the write raises the ground under it: the most
// it raises a sample of the quads the body stands over, the written height against the field's at
// the same sample. After it each is moved up by that along the field's up and woken, a resting body
// keeping its contact; the character too, whose movement follows its floor as the reference's
// does. Bodies already under the ground stay. Word layouts: `packages/sdk-core/src/physics/layout.ts`
// (`HEIGHT_FIELD_WORDS`).
#include "terrain.h"

#include "binding.h"

#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Collision/CollisionCollectorImpl.h>
#include <Jolt/Physics/PhysicsSystem.h>

#include <algorithm>
#include <cfloat>
#include <cmath>
#include <initializer_list>

using namespace JPH;

namespace trillion {

namespace {

/// Metres a body's lowest point may stand under the lowest ground beneath it and still count as
/// standing on it (the contacts' slop and more): a body deeper was under the ground, and stays.
constexpr float RESTING_SLACK = 0.1f;
constexpr float NONE = HeightFieldShapeConstants::cNoCollisionValue;

/// The bodies the last write met, and those over its ground: reused, a write allocates nothing
/// once they have grown.
std::vector<BodyID> met;
std::vector<Over> found;

/// Gathers the bodies a broad phase query meets.
class Gathered final : public CollideShapeBodyCollector {
public:
  void AddHit(const BodyID &id) override { met.push_back(id); }
};

/// The ground `written` changes on `field` (slot `slot`), in the field's frame: the samples it
/// writes and a quad about them (for `heights`; for quads' materials, their corners), from the
/// lowest ground there, old or written, less the slack, to the highest, with it. Empty for none.
AABox changedBox(const HeightFieldShape &field, const Slot &slot, const Written &written, bool heights) {
  const Vec3 scale(slot.fieldScale);
  const uint32_t around = heights ? 1 : 0, last = slot.fieldSamples - 1;
  const uint32_t x0 = written.x - std::min(written.x, around), z0 = written.z - std::min(written.z, around);
  const uint32_t x1 = std::min(written.x + written.width, last), z1 = std::min(written.z + written.depth, last);
  float low = FLT_MAX, high = -FLT_MAX;
  for (uint32_t j = z0; j <= z1; ++j)
    for (uint32_t i = x0; i <= x1; ++i) {
      const float was = field.IsNoCollision(i, j) ? NONE : field.GetPosition(i, j).GetY();
      const float now = heights && written.covers(i, j) ? written.at(i - written.x, j - written.z, scale.GetY()) : NONE;
      for (float h : {was, now})
        if (h != NONE) low = std::min(low, h), high = std::max(high, h);
    }
  if (low > high) return AABox();
  return AABox(Vec3(float(x0) * scale.GetX(), low - RESTING_SLACK, float(z0) * scale.GetZ()),
               Vec3(float(x1) * scale.GetX(), high + RESTING_SLACK, float(z1) * scale.GetZ()));
}

/// The samples of the quads under `box`'s x and z (in the field's frame, samples `scale` apart,
/// `count` a side), `from` to `to` along x then z, clamped to the field; false for a box off it.
bool samplesUnder(const AABox &box, Vec3 scale, uint32_t count, uint32_t (&from)[2], uint32_t (&to)[2]) {
  const float last = float(count - 1);
  const float x0 = box.mMin.GetX() / scale.GetX(), x1 = box.mMax.GetX() / scale.GetX();
  const float z0 = box.mMin.GetZ() / scale.GetZ(), z1 = box.mMax.GetZ() / scale.GetZ();
  if (x1 < 0 || z1 < 0 || x0 > last || z0 > last) return false;
  from[0] = uint32_t(std::max(0.0f, std::floor(x0))), to[0] = uint32_t(std::min(last, std::ceil(x1)));
  from[1] = uint32_t(std::max(0.0f, std::floor(z0))), to[1] = uint32_t(std::min(last, std::ceil(z1)));
  return true;
}

/// What `written` raises the ground under `box` (in the field's frame) by: the most it raises a
/// sample of the quads under it, the written height against the field's at the same sample. 0 for
/// a box under the ground — its lowest point deeper than `RESTING_SLACK` under the lowest of those
/// samples —, off the field, or over ground lowered.
float liftUnder(const HeightFieldShape &field, const Slot &slot, const Written &written, const AABox &box) {
  const Vec3 scale(slot.fieldScale);
  uint32_t from[2], to[2];
  if (!samplesUnder(box, scale, slot.fieldSamples, from, to)) return 0;
  float low = FLT_MAX, rise = 0;
  for (uint32_t j = from[1]; j <= to[1]; ++j)
    for (uint32_t i = from[0]; i <= to[0]; ++i) {
      if (field.IsNoCollision(i, j)) continue;
      const float was = field.GetPosition(i, j).GetY();
      low = std::min(low, was);
      if (!written.covers(i, j)) continue;
      const float now = written.at(i - written.x, j - written.z, scale.GetY());
      if (now != NONE) rise = std::max(rise, now - was);
    }
  return box.mMin.GetY() >= low - RESTING_SLACK ? rise : 0;
}

}  // namespace

const std::vector<Over> &overGround(const HeightFieldShape &field, RMat44Arg frame, const Slot &slot,
                                    const Written &written, bool heights) {
  met.clear();
  found.clear();
  const AABox changed = changedBox(field, slot, written, heights);
  if (!changed.IsValid()) return found;
  Gathered gathered;
  world().system->GetBroadPhaseQuery().CollideAABox(changed.Transformed(Mat44(frame)), gathered);
  const Mat44 toField = Mat44(frame).InversedRotationTranslation();
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  for (const BodyID &id : met) {
    BodyLockRead lock(locks, id);
    if (!lock.Succeeded()) continue;
    const Body &body = lock.GetBody();
    const bool character = isCharacterBody(id);
    if (!body.IsDynamic() && !character) continue;
    // A rigid body or the character is lifted; a sensor or a soft body woken alone.
    const bool lifted = heights && (character || (body.IsRigidBody() && !body.IsSensor()));
    const AABox bounds = body.GetWorldSpaceBounds().Transformed(toField);
    found.push_back({id, lifted ? liftUnder(field, slot, written, bounds) : 0.0f, character});
  }
  return found;
}

void settleOver(RMat44Arg frame, const std::vector<Over> &over) {
  const Vec3 up = frame.GetAxisY().Normalized();
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (const Over &body : over) {
    if (body.character) {
      if (body.lift > 0) liftCharacter(up * body.lift);
    } else if (body.lift > 0) {
      bodies.SetPosition(body.id, bodies.GetPosition(body.id) + RVec3(up * body.lift), EActivation::Activate);
    } else {
      bodies.ActivateBody(body.id);
    }
  }
}

}  // namespace trillion
