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
#include <Jolt/Physics/Collision/Shape/HeightFieldShape.h>
#include <Jolt/Physics/Collision/Shape/Shape.h>
#include <Jolt/Physics/Collision/ShapeCast.h>
#include <Jolt/Physics/Vehicle/VehicleCollisionTester.h>

#include "words.h"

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
/// The rank of the terrain material sub-shape `id` of `body` is made of — its index in the height
/// field's materials, as the page gave them —, or −1 on any other shape or material.
int terrainRankAt(const JPH::Body &body, const JPH::SubShapeID &id);
/// The friction two materials of frictions `a` and `b` meet at: the mean of theirs, the world's
/// rule for every contact (`world.cpp`) and a ragdoll sole's grip on its ground alike.
inline float combinedFriction(float a, float b) { return 0.5f * (a + b); }

/// The closest hit of `ray` through what `blocks` and `ignored` let it meet, on either face of a
/// mesh's or a field's triangles, holes passed through.
bool castRayPastHoles(const JPH::NarrowPhaseQuery &query, const JPH::RRayCast &ray,
                      JPH::RayCastResult &hit, const JPH::ObjectLayerFilter &blocks,
                      const JPH::BodyFilter &ignored);

/// The way out of what a shape's cast met at `hit`, toward the shape — the face's own way out
/// there —: against the axis the cast gives to move what it met out of the shape
/// (`ShapeCastResult::mPenetrationAxis`), of unit length; none for no axis. What a sweep the page
/// asks gives as the normal of what it met (`restore.cpp`), and what a ragdoll's sweeps read
/// (`ragdollGrounded.cpp` facingUp, `ragdollGround.cpp` restingSlope).
inline JPH::Vec3 wayOut(const JPH::ShapeCastResult &hit) {
  return -hit.mPenetrationAxis.NormalizedOr(JPH::Vec3::sZero());
}

/// A region a HEIGHT_FIELD_WRITE names and its values, `width` × `depth` row by row along x: the
/// page's heights before the body's scale, or quads' material ranks.
struct Written {
  uint32_t x, z, width, depth;
  const uint32_t *values;
  /// Whether sample (or quad) `(i, j)` of the field lies in the region.
  bool covers(uint32_t i, uint32_t j) const { return i - x < width && j - z < depth; }
  /// The height written at `(i, j)` of the region, taken by `scaleY` (Jolt's heights are in the
  /// shape's frame, its scale applied); no collision stays none.
  float at(uint32_t i, uint32_t j, float scaleY) const {
    const float h = f32(values + size_t(j) * width + i);
    return h == JPH::HeightFieldShapeConstants::cNoCollisionValue ? h : h * scaleY;
  }
};

/// A body over the ground a write changes (`terrainLift.cpp`): what the write raises the ground
/// under it by, along the field's up — 0 for one under the ground, a sensor or a soft body, or
/// ground lowered —, and whether it is the character's capsule.
struct Over {
  JPH::BodyID id;
  float lift;
  bool character;
};
/// The dynamic bodies and the character over the ground `written` changes on `field` (slot
/// `slot`, its frame `frame`) — a write of `heights`, else of quads' materials —, gathered before
/// the write, each with what it raises the ground under it by. Reused: valid until the next call.
const std::vector<Over> &overGround(const JPH::HeightFieldShape &field, JPH::RMat44Arg frame, const Slot &slot,
                                    const Written &written, bool heights);
/// After the write, each of `over` lifted by what the ground rose under it, or woken.
void settleOver(JPH::RMat44Arg frame, const std::vector<Over> &over);

/// Jolt's wheel ray (a tracked vehicle's by default), standing on no ground steeper than `maxSlope`
/// radians from `up`, its hits on a height field's holes passed as every ray's are
/// (`terrainWheels.cpp`).
class WheelRay final : public JPH::VehicleCollisionTesterRay {
public:
  WheelRay(JPH::ObjectLayer layer, JPH::Vec3Arg up, float maxSlope);
  bool Collide(JPH::PhysicsSystem &system, const JPH::VehicleConstraint &vehicle, JPH::uint wheel,
               JPH::RVec3Arg origin, JPH::Vec3Arg direction, const JPH::BodyID &self, JPH::Body *&body,
               JPH::SubShapeID &part, JPH::RVec3 &contact, JPH::Vec3 &normal, float &length) const override;
  /// Its steepest ground set in place, between two steps (VEHICLE_TUNE).
  void SetMaxSlope(float maxSlope) { cosSlope = JPH::Cos(maxSlope); }

private:
  /// Jolt's own up and steepest ground, which its tester keeps to itself.
  JPH::Vec3 up;
  float cosSlope;
};

/// A sphere cast of each wheel's own radius down its suspension — Jolt's sphere cast is of one
/// radius for every wheel —, standing on no ground steeper than `maxSlope` radians from `up`, its
/// hits on a height field's holes passed (`terrainWheels.cpp`).
class WheelSphere final : public JPH::VehicleCollisionTester {
public:
  WheelSphere(JPH::ObjectLayer layer, JPH::Vec3Arg up, float maxSlope);
  bool Collide(JPH::PhysicsSystem &system, const JPH::VehicleConstraint &vehicle, JPH::uint wheel,
               JPH::RVec3Arg origin, JPH::Vec3Arg direction, const JPH::BodyID &self, JPH::Body *&body,
               JPH::SubShapeID &part, JPH::RVec3 &contact, JPH::Vec3 &normal, float &length) const override;
  void PredictContactProperties(JPH::PhysicsSystem &system, const JPH::VehicleConstraint &vehicle, JPH::uint wheel,
                                JPH::RVec3Arg origin, JPH::Vec3Arg direction, const JPH::BodyID &self,
                                JPH::Body *&body, JPH::SubShapeID &part, JPH::RVec3 &contact, JPH::Vec3 &normal,
                                float &length) const override;
  /// Its steepest ground set in place, between two steps (VEHICLE_TUNE).
  void SetMaxSlope(float maxSlope) { cosSlope = JPH::Cos(maxSlope); }

private:
  JPH::Vec3 up;
  float cosSlope;
};

/// Jolt's wheel cylinder cast (a car's, a motorcycle's by default), of `convexFraction` of its half
/// width as its rounding, its hits on a height field's holes passed, its contact on its tread's
/// flat taken under its centre, and its prediction between two casts of that same cylinder
/// (`terrainWheels.cpp`).
class WheelCylinder final : public JPH::VehicleCollisionTesterCastCylinder {
public:
  WheelCylinder(JPH::ObjectLayer layer, float convexFraction);
  bool Collide(JPH::PhysicsSystem &system, const JPH::VehicleConstraint &vehicle, JPH::uint wheel,
               JPH::RVec3Arg origin, JPH::Vec3Arg direction, const JPH::BodyID &self, JPH::Body *&body,
               JPH::SubShapeID &part, JPH::RVec3 &contact, JPH::Vec3 &normal, float &length) const override;
  void PredictContactProperties(JPH::PhysicsSystem &system, const JPH::VehicleConstraint &vehicle, JPH::uint wheel,
                                JPH::RVec3Arg origin, JPH::Vec3Arg direction, const JPH::BodyID &self,
                                JPH::Body *&body, JPH::SubShapeID &part, JPH::RVec3 &contact, JPH::Vec3 &normal,
                                float &length) const override;
  /// Its rounding set in place, between two steps (VEHICLE_TUNE).
  void SetRounding(float rounding) { convexFraction = rounding; }

private:
  float convexFraction;
};

}  // namespace trillion
