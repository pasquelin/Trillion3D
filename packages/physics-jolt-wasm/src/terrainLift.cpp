// A height write that raises a terrain under a resting body lifts the body onto the new ground
// (`terrain.h`). Jolt's height field meets a body from above alone: one the raised ground has
// swallowed whole sits under its triangles, met by none, and falls through. A write that lifts
// the field under a body moves the body up by what the ground rose under it, then wakes it, as an
// edit of the reference's landscape leaves nothing buried. Word layouts:
// `packages/sdk-core/src/physics/layout.ts` (`HEIGHT_FIELD_WORDS`).
#include "terrain.h"

#include "binding.h"

#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Collision/CollisionCollectorImpl.h>
#include <Jolt/Physics/Collision/Shape/HeightFieldShape.h>
#include <Jolt/Physics/PhysicsSystem.h>

#include <algorithm>
#include <cfloat>
#include <cmath>

using namespace JPH;

namespace trillion {

namespace {

/// Metres a body's lowest point may stand under the ground and still count as resting on it (the
/// contacts' slop and more): a body deeper was under the ground before the write, and stays.
constexpr float RESTING_SLACK = 0.1f;

/// The height field of slot `slot`'s body and its frame in the world, null for none.
const HeightFieldShape *fieldOf(const Slot &slot, RMat44 &frame) {
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), slot.id);
  if (!lock.Succeeded()) return nullptr;
  const Shape *shape = lock.GetBody().GetShape();
  if (shape->GetSubType() != EShapeSubType::HeightField) return nullptr;
  frame = lock.GetBody().GetWorldTransform();
  return static_cast<const HeightFieldShape *>(shape);
}

/// The highest ground of `field` (`count` samples a side, `scale` apart) under `box`'s x and z in
/// its frame; `-FLT_MAX` where the box stands off the field or over no sample with collision.
float groundUnder(const HeightFieldShape &field, uint32_t count, Vec3 scale, const AABox &box) {
  const float last = float(count - 1);
  const float x0 = box.mMin.GetX() / scale.GetX(), x1 = box.mMax.GetX() / scale.GetX();
  const float z0 = box.mMin.GetZ() / scale.GetZ(), z1 = box.mMax.GetZ() / scale.GetZ();
  if (x1 < 0 || z1 < 0 || x0 > last || z0 > last) return -FLT_MAX;
  float high = -FLT_MAX;
  for (uint32_t j = uint32_t(std::max(0.0f, std::floor(z0))); j <= uint32_t(std::min(last, std::ceil(z1))); ++j)
    for (uint32_t i = uint32_t(std::max(0.0f, std::floor(x0))); i <= uint32_t(std::min(last, std::ceil(x1))); ++i)
      if (!field.IsNoCollision(i, j)) high = std::max(high, field.GetPosition(i, j).GetY());
  return high;
}

/// Gathers the bodies a broad phase query meets.
class Gathered final : public CollideShapeBodyCollector {
public:
  void AddHit(const BodyID &id) override { ids.push_back(id); }
  std::vector<BodyID> ids;
};

}  // namespace

std::vector<Buried> overGround(const Slot &slot, uint32_t x, uint32_t z, uint32_t width, uint32_t depth, float top) {
  std::vector<Buried> over;
  RMat44 frame;
  const HeightFieldShape *field = fieldOf(slot, frame);
  if (field == nullptr) return over;
  const Vec3 scale(slot.fieldScale);
  // The region in the field's frame, from its lowest ground to the highest height written.
  AABox region(Vec3(float(x) * scale.GetX(), field->GetMinHeightValue() - RESTING_SLACK, float(z) * scale.GetZ()),
               Vec3(float(x + width - 1) * scale.GetX(), top, float(z + depth - 1) * scale.GetZ()));
  Gathered gathered;
  world().system->GetBroadPhaseQuery().CollideAABox(region.Transformed(Mat44(frame)), gathered);
  const Mat44 toField = Mat44(frame).InversedRotationTranslation();
  const BodyLockInterfaceNoLock &locks = world().system->GetBodyLockInterfaceNoLock();
  for (const BodyID &id : gathered.ids) {
    BodyLockRead lock(locks, id);
    if (!lock.Succeeded()) continue;
    const Body &body = lock.GetBody();
    if (!body.IsDynamic() || body.IsSensor() || body.IsSoftBody()) continue;
    const AABox bounds = body.GetWorldSpaceBounds().Transformed(toField);
    const float ground = groundUnder(*field, slot.fieldSamples, scale, bounds);
    // Standing on the ground or above it: what a raise could bury.
    if (ground > -FLT_MAX && bounds.mMin.GetY() >= ground - RESTING_SLACK)
      over.push_back({id, bounds, ground});
  }
  return over;
}

void liftBuried(const Slot &slot, const std::vector<Buried> &over) {
  RMat44 frame;
  const HeightFieldShape *field = fieldOf(slot, frame);
  if (field == nullptr) return;
  const Vec3 scale(slot.fieldScale), up = frame.GetAxisY().Normalized();
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  for (const Buried &buried : over) {
    // Up by what the ground rose under it past where it stood: resting, its contact kept.
    const float ground = groundUnder(*field, slot.fieldSamples, scale, buried.bounds);
    const float lift = ground - std::max(buried.bounds.mMin.GetY(), buried.ground);
    if (!(lift > 0)) continue;
    bodies.SetPosition(buried.id, bodies.GetPosition(buried.id) + RVec3(up * lift), EActivation::Activate);
  }
}

}  // namespace trillion
