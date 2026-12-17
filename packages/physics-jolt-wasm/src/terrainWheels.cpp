// The wheels' collision testers (`terrain.h`): Jolt's own ray and cylinder cast, and a sphere cast
// of each wheel's own radius, their hits on a height field's holes passed as every ray's are
// (`castRayPastHoles`): a wheel's trace passes them as any scene query does. Jolt's testers take no
// shape filter and keep their collectors to themselves: their query alone is made here again, as
// theirs but for the holes; the prediction between two collisions is Jolt's for the ray, the
// sphere's of the wheel's radius, and the cylinder's of its own rounded cylinder, its contact where
// its tread stands (`standing`).
#include "terrain.h"

#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Collision/CastResult.h>
#include <Jolt/Physics/Collision/Shape/CylinderShape.h>
#include <Jolt/Physics/Collision/Shape/SphereShape.h>
#include <Jolt/Physics/Collision/ShapeCast.h>
#include <Jolt/Physics/PhysicsSystem.h>
#include <Jolt/Physics/Vehicle/VehicleConstraint.h>

#include <algorithm>

using namespace JPH;

namespace trillion {

namespace {

/// What a wheel's cast meets, as Jolt's testers ask it: a tester's own filters where it has them,
/// else its layer's and every body but the vehicle's.
struct WheelFilters {
  WheelFilters(const PhysicsSystem &system, ObjectLayer layer, const BodyID &self, const BroadPhaseLayerFilter *setBroad,
               const ObjectLayerFilter *setLayers, const BodyFilter *setOthers)
      : ownBroad(system.GetDefaultBroadPhaseLayerFilter(layer)), ownLayers(system.GetDefaultLayerFilter(layer)),
        ownOthers(self), broad(setBroad ? *setBroad : ownBroad), layers(setLayers ? *setLayers : ownLayers),
        others(setOthers ? *setOthers : ownOthers) {}
  const DefaultBroadPhaseLayerFilter ownBroad;
  const DefaultObjectLayerFilter ownLayers;
  const IgnoreSingleBodyFilter ownOthers;
  const BroadPhaseLayerFilter &broad;
  const ObjectLayerFilter &layers;
  const BodyFilter &others;
};

/// The ground a wheel's cast found: its body, the sub-shape, the contact and the normal there.
struct Ground {
  const Body *body = nullptr;
  SubShapeID part;
  RVec3 contact;
  Vec3 normal;
  /// Hands the ground found to a tester's outputs.
  void give(Body *&outBody, SubShapeID &outPart, RVec3 &outContact, Vec3 &outNormal) const {
    outBody = const_cast<Body *>(body), outPart = part, outContact = contact, outNormal = normal;
  }
};

/// The body a cast hit names, when a wheel may stand on it: no sensor, and no hole of a field.
const Body *standable(const PhysicsSystem &system, const BodyID &id, const SubShapeID &part) {
  BodyLockRead lock(system.GetBodyLockInterfaceNoLock(), id);
  if (!lock.Succeeded()) return nullptr;
  const Body &body = lock.GetBody();
  return body.IsSensor() || isHole(body, part) ? nullptr : &body;
}

/// A cylinder wheel's tread as its cast holds it: Jolt's `CylinderShape` of its half width and
/// radius, rounded by `convexFraction` of the smaller, its flat the half width inside the rounding
/// and its inner radius the radius inside it, the cylinder its rounding sweeps.
struct Tread {
  Tread(const WheelSettings &settings, float convexFraction)
      : halfWidth(0.5f * settings.mWidth), radius(settings.mRadius),
        rounding(std::min(halfWidth, radius) * convexFraction), flat(halfWidth - rounding),
        inner(radius - rounding) {}
  /// How far its lowest point lies under its centre, square to a ground whose normal meets its
  /// axle at `tilt` (their dot product): its inner cylinder's lowest point, as the cast finds it
  /// (`CylinderShape::Cylinder::GetSupport`), and its rounding under that.
  float lowest(float tilt) const {
    return inner * Sqrt(std::max(0.0f, 1.0f - tilt * tilt)) + flat * std::abs(tilt) + rounding;
  }
  const float halfWidth, radius, rounding, flat, inner;
};

/// Where `tread`, centred at `centre` on the axle `axis`, stands on the ground of `normal` through
/// `contact`, set in `contact`: whether it stands on its flat. A tyre's tread on the ground bears
/// across its whole flat, its load where its centre stands over it: the foot of its centre, wherever
/// that falls under the flat. Leant past it, the tread stands on the rounding of its shoulder, at
/// the flat's edge nearest the foot, the edge the cylinder's lowest point is on — the foot reaches
/// that edge as the lean does, so the point goes from the one to the other without a jump. Its
/// axle square to the ground, it stands on its side: the foot, its face's middle.
bool standing(const Tread &tread, RVec3Arg centre, Vec3Arg axis, Vec3Arg normal, RVec3 &contact) {
  const float tilt = axis.Dot(normal);
  const Vec3 across = axis - tilt * normal;  // the axle laid on the ground, of length cos tilt
  const float level = across.LengthSq();
  contact = centre - Vec3(centre - contact).Dot(normal) * normal;
  if (level <= 1.0e-12f) return false;
  // Along `across`, in its own length, the bottom of the wheel's mid-plane lies `inner tan tilt`
  // from the foot, and the flat spans `flat` on each side of it.
  const float bottom = tread.inner * tilt / Sqrt(level);
  contact += (bottom - Clamp(bottom, -tread.flat, tread.flat)) * across;
  return std::abs(bottom) < tread.flat;
}

/// The closest ground of a wheel's ray, no wall steeper than its slope (Jolt's ray tester's).
class RayGround final : public CastRayCollector {
public:
  RayGround(const PhysicsSystem &system, const RRayCast &ray, Vec3 up, float cosSlope)
      : system(system), ray(ray), up(up), cosSlope(cosSlope) {}
  void AddHit(const RayCastResult &hit) override {
    if (hit.mFraction >= GetEarlyOutFraction()) return;
    const Body *body = standable(system, hit.mBodyID, hit.mSubShapeID2);
    if (body == nullptr) return;
    const RVec3 at = ray.GetPointOnRay(hit.mFraction);
    const Vec3 normal = body->GetWorldSpaceSurfaceNormal(hit.mSubShapeID2, at);
    if (normal.Dot(up) <= cosSlope) return;
    UpdateEarlyOutFraction(hit.mFraction);
    found = {body, hit.mSubShapeID2, at, normal};
  }
  Ground found;

private:
  const PhysicsSystem &system;
  const RRayCast &ray;
  const Vec3 up;
  const float cosSlope;
};

/// The closest, else deepest, ground of a wheel's shape cast (Jolt's cylinder and sphere
/// testers'), no wall steeper than its slope (the sphere's; a cylinder stands on any).
class CastGround final : public CastShapeCollector {
public:
  CastGround(const PhysicsSystem &system, RVec3 start, Vec3 up = Vec3::sAxisY(), float cosSlope = -FLT_MAX)
      : system(system), start(start), up(up), cosSlope(cosSlope) {}
  void AddHit(const ShapeCastResult &hit) override {
    const float early = hit.GetEarlyOutFraction();
    if (early >= GetEarlyOutFraction()) return;
    const Body *body = standable(system, hit.mBodyID2, hit.mSubShapeID2);
    if (body == nullptr) return;
    const Vec3 normal = -hit.mPenetrationAxis.Normalized();
    if (normal.Dot(up) <= cosSlope) return;
    UpdateEarlyOutFraction(early);
    found = {body, hit.mSubShapeID2, start + hit.mContactPointOn2, normal};
    fraction = hit.mFraction;
  }
  Ground found;
  float fraction = 0;

private:
  const PhysicsSystem &system;
  const RVec3 start;
  const Vec3 up;
  const float cosSlope;
};

}  // namespace

WheelRay::WheelRay(ObjectLayer layer, Vec3Arg up, float maxSlope)
    : VehicleCollisionTesterRay(layer, up, maxSlope), up(up), cosSlope(Cos(maxSlope)) {}

bool WheelRay::Collide(PhysicsSystem &system, const VehicleConstraint &vehicle, uint wheel, RVec3Arg origin,
                       Vec3Arg direction, const BodyID &self, Body *&body, SubShapeID &part, RVec3 &contact,
                       Vec3 &normal, float &length) const {
  const WheelFilters filters(system, mObjectLayer, self, mBroadPhaseLayerFilter, mObjectLayerFilter, mBodyFilter);
  const WheelSettings *settings = vehicle.GetWheel(wheel)->GetSettings();
  const float reach = settings->mSuspensionMaxLength + settings->mRadius;
  const RRayCast ray{origin, reach * direction};
  RayGround ground(system, ray, up, cosSlope);
  system.GetNarrowPhaseQueryNoLock().CastRay(ray, RayCastSettings(), ground, filters.broad, filters.layers,
                                             filters.others);
  if (ground.found.body == nullptr) return false;
  ground.found.give(body, part, contact, normal);
  length = std::max(0.0f, reach * ground.GetEarlyOutFraction() - settings->mRadius);
  return true;
}

WheelSphere::WheelSphere(ObjectLayer layer, Vec3Arg up, float maxSlope)
    : VehicleCollisionTester(layer), up(up), cosSlope(Cos(maxSlope)) {}

bool WheelSphere::Collide(PhysicsSystem &system, const VehicleConstraint &vehicle, uint wheel, RVec3Arg origin,
                          Vec3Arg direction, const BodyID &self, Body *&body, SubShapeID &part, RVec3 &contact,
                          Vec3 &normal, float &length) const {
  const WheelFilters filters(system, mObjectLayer, self, mBroadPhaseLayerFilter, mObjectLayerFilter, mBodyFilter);
  const WheelSettings *settings = vehicle.GetWheel(wheel)->GetSettings();
  // The sphere is the wheel's own: its centre is the wheel's at every length of the suspension.
  const float travel = settings->mSuspensionMaxLength;
  SphereShape sphere(settings->mRadius);
  sphere.SetEmbedded();
  const RShapeCast cast(&sphere, Vec3::sOne(), RMat44::sTranslation(origin), direction * travel);
  ShapeCastSettings how;
  how.mUseShrunkenShapeAndConvexRadius = true;
  how.mReturnDeepestPoint = true;
  CastGround ground(system, cast.mCenterOfMassStart.GetTranslation(), up, cosSlope);
  system.GetNarrowPhaseQueryNoLock().CastShape(cast, how, cast.mCenterOfMassStart.GetTranslation(), ground,
                                               filters.broad, filters.layers, filters.others);
  if (ground.found.body == nullptr) return false;
  ground.found.give(body, part, contact, normal);
  length = std::max(0.0f, travel * ground.fraction);
  return true;
}

void WheelSphere::PredictContactProperties(PhysicsSystem &, const VehicleConstraint &vehicle, uint wheel,
                                           RVec3Arg origin, Vec3Arg direction, const BodyID &, Body *&,
                                           SubShapeID &, RVec3 &contact, Vec3 &normal, float &length) const {
  // The contact taken on the plane of the last one, as Jolt's sphere tester does with its radius:
  // the wheel's own here.
  const WheelSettings *settings = vehicle.GetWheel(wheel)->GetSettings();
  const float radius = settings->mRadius, along = direction.Dot(normal);
  if (along >= -1.0e-6f) {
    length = settings->mSuspensionMaxLength;  // a ground facing away is left
    return;
  }
  const float fraction = (radius + Vec3(contact - origin).Dot(normal)) / along;
  contact = origin + fraction * direction - radius * normal;
  length = Clamp(fraction, 0.0f, settings->mSuspensionMaxLength);
}

WheelCylinder::WheelCylinder(ObjectLayer layer, float convexFraction)
    : VehicleCollisionTesterCastCylinder(layer, convexFraction), convexFraction(convexFraction) {}

bool WheelCylinder::Collide(PhysicsSystem &system, const VehicleConstraint &vehicle, uint wheel, RVec3Arg origin,
                            Vec3Arg direction, const BodyID &self, Body *&body, SubShapeID &part, RVec3 &contact,
                            Vec3 &normal, float &length) const {
  const WheelFilters filters(system, mObjectLayer, self, mBroadPhaseLayerFilter, mObjectLayerFilter, mBodyFilter);
  const WheelSettings *settings = vehicle.GetWheel(wheel)->GetSettings();
  const float travel = settings->mSuspensionMaxLength;
  // The wheel's frame at the suspension's top, the cylinder about its y axis.
  RMat44 start = vehicle.GetWheelWorldTransform(wheel, Vec3::sAxisY(), Vec3::sAxisX());
  start.SetTranslation(origin);
  const Tread tread(*settings, convexFraction);
  CylinderShape cylinder(tread.halfWidth, tread.radius, tread.rounding);
  cylinder.SetEmbedded();
  const RShapeCast cast(&cylinder, Vec3::sOne(), start, direction * travel);
  ShapeCastSettings how;
  how.mUseShrunkenShapeAndConvexRadius = true;
  how.mReturnDeepestPoint = true;
  CastGround ground(system, cast.mCenterOfMassStart.GetTranslation());
  system.GetNarrowPhaseQueryNoLock().CastShape(cast, how, cast.mCenterOfMassStart.GetTranslation(), ground,
                                               filters.broad, filters.layers, filters.others);
  if (ground.found.body == nullptr) return false;
  ground.found.give(body, part, contact, normal);
  length = travel * ground.fraction;
  // The cast meets the flat along a line across it and hands one point of it, an end Jolt's
  // support ties to its axle: its support point lies at `sign(d.y) × half height` along it, `d` the
  // direction asked in its frame and `sign(0)` = +1, so a cast square to the axle gets its +y end,
  // the same side of the world for a left wheel as for a right one, swapped by a breath of roll.
  // On its flat the tread stands under its centre (`standing`); on its shoulder the cast's point is
  // that edge already, and is kept.
  RVec3 under = contact;
  if (standing(tread, origin + length * direction, start.GetAxisY(), normal, under)) contact = under;
  return true;
}

void WheelCylinder::PredictContactProperties(PhysicsSystem &, const VehicleConstraint &vehicle, uint wheel,
                                             RVec3Arg origin, Vec3Arg direction, const BodyID &, Body *&,
                                             SubShapeID &, RVec3 &contact, Vec3 &normal, float &length) const {
  // The contact taken on the plane of the last one, as Jolt's cylinder tester does, but of the
  // cylinder the cast is of, rounded: the wheel's centre where its lowest point meets the plane,
  // and its tread standing there. Jolt's is of a sharp cylinder, whose support ties to one end on
  // the flat as its cast's does, and reads the length off the last contact, not the new one.
  const WheelSettings *settings = vehicle.GetWheel(wheel)->GetSettings();
  const float along = direction.Dot(normal);
  if (along >= -1.0e-6f) {
    length = settings->mSuspensionMaxLength;  // a ground facing away is left
    return;
  }
  const Tread tread(*settings, convexFraction);
  const Vec3 axis = vehicle.GetWheelWorldTransform(wheel, Vec3::sAxisY(), Vec3::sAxisX()).GetAxisY();
  const float fraction = (tread.lowest(axis.Dot(normal)) + Vec3(contact - origin).Dot(normal)) / along;
  standing(tread, origin + fraction * direction, axis, normal, contact);
  length = Clamp(fraction, 0.0f, settings->mSuspensionMaxLength);
}

}  // namespace trillion
