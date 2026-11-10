// A terrain's static height field bodies (`terrain.cpp`): built by ADD (`SHAPE.heightField`),
// written again by region (`HEIGHT_FIELD_WRITE`), each quad of one material — a hole one no
// contact, ray, wheel nor the character meets. Word layouts:
// `packages/sdk-core/src/physics/layout.ts`.
#pragma once

#include <Jolt/Jolt.h>
#include <Jolt/Physics/Body/Body.h>
#include <Jolt/Physics/Collision/CollideShape.h>
#include <Jolt/Physics/Collision/ContactListener.h>
#include <Jolt/Physics/Collision/NarrowPhaseQuery.h>
#include <Jolt/Physics/Collision/RayCast.h>
#include <Jolt/Physics/Collision/Shape/Shape.h>
#include <Jolt/Physics/Vehicle/VehicleCollisionTester.h>

#include <cstdint>
#include <vector>

namespace trillion {

struct Slot;

/// The height field an ADD's data words describe (`words` of them), scaled by `scale`; null for
/// data of another length, or a shape Jolt refuses.
JPH::RefConst<JPH::Shape> heightFieldShape(const uint32_t *data, uint32_t words, JPH::Vec3 scale);

/// Runs HEIGHT_FIELD_WRITE `w`: false (`world().error` set) for a slot that holds no height field.
bool heightFieldCommand(const uint32_t *w);

/// Whether sub-shape `id` of `body` is a hole of a height field: nothing meets it.
bool isHole(const JPH::Body &body, const JPH::SubShapeID &id);
/// The same of body `body`, looked up: false for a body gone.
bool holeAt(const JPH::BodyID &body, const JPH::SubShapeID &id);

/// What a contact on sub-shape `id` of `body` validates as: rejected on a hole, every contact of a
/// pair with a height field asked again (its next one may be a hole), any other pair's accepted
/// whole as Jolt does by default.
JPH::ValidateResult validateTerrain(const JPH::Body &a, const JPH::SubShapeID &sa,
                                    const JPH::Body &b, const JPH::SubShapeID &sb);

/// The friction and restitution a contact on sub-shape `id` of `body` meets: its quad's
/// material's on a height field, where it names one, else the body's own.
float frictionAt(const JPH::Body &body, const JPH::SubShapeID &id);
float restitutionAt(const JPH::Body &body, const JPH::SubShapeID &id);

/// The closest hit of `ray` through what `blocks` and `ignored` let it meet, on either face of a
/// mesh's or a field's triangles, holes passed through.
bool castRayPastHoles(const JPH::NarrowPhaseQuery &query, const JPH::RRayCast &ray,
                      JPH::RayCastResult &hit, const JPH::ObjectLayerFilter &blocks,
                      const JPH::BodyFilter &ignored);

/// A body a height write may bury (`terrainLift.cpp`): its bounds and the highest ground under
/// them before the write, in the field's frame.
struct Buried {
  JPH::BodyID id;
  JPH::AABox bounds;
  float ground;
};
/// The dynamic bodies standing on or over samples `[x, x + width) × [z, z + depth)` of the height
/// field body of `slot`, below `top` (metres in its frame), before a write there.
std::vector<Buried> overGround(const Slot &slot, uint32_t x, uint32_t z, uint32_t width, uint32_t depth, float top);
/// Each of `over` the written ground rose above, moved up by what it rose under it and woken.
void liftBuried(const Slot &slot, const std::vector<Buried> &over);

/// Jolt's wheel ray (a tracked vehicle's), its hits on a height field's holes passed as every
/// ray's are (`terrainWheels.cpp`).
class WheelRay final : public JPH::VehicleCollisionTesterRay {
public:
  WheelRay(JPH::ObjectLayer layer, JPH::Vec3Arg up);
  bool Collide(JPH::PhysicsSystem &system, const JPH::VehicleConstraint &vehicle, JPH::uint wheel,
               JPH::RVec3Arg origin, JPH::Vec3Arg direction, const JPH::BodyID &self, JPH::Body *&body,
               JPH::SubShapeID &part, JPH::RVec3 &contact, JPH::Vec3 &normal, float &length) const override;

private:
  /// Jolt's own up and steepest ground, which its tester keeps to itself.
  JPH::Vec3 up;
  float cosSlope;
};

/// Jolt's wheel cylinder cast (a car's, a motorcycle's), of `convexFraction` of its half width as
/// its rounding, its hits on a height field's holes passed (`terrainWheels.cpp`).
class WheelCylinder final : public JPH::VehicleCollisionTesterCastCylinder {
public:
  WheelCylinder(JPH::ObjectLayer layer, float convexFraction);
  bool Collide(JPH::PhysicsSystem &system, const JPH::VehicleConstraint &vehicle, JPH::uint wheel,
               JPH::RVec3Arg origin, JPH::Vec3Arg direction, const JPH::BodyID &self, JPH::Body *&body,
               JPH::SubShapeID &part, JPH::RVec3 &contact, JPH::Vec3 &normal, float &length) const override;

private:
  float convexFraction;
};

}  // namespace trillion
