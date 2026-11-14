// The wheels' collision testers (`terrain.h`): Jolt's own ray and cylinder cast
// (`VehicleCollisionTester.cpp`), and a sphere cast of each wheel's own radius, their hits on a
// height field's holes passed as every ray's are (`castRayPastHoles`) — the reference's hole
// material, which a wheel's trace passes as any scene query does. Jolt's testers take no shape
// filter and keep their collectors to themselves: their query alone is made here again, as theirs
// but for the holes; the prediction between two collisions is theirs, the sphere's of the wheel's
// radius.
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
  const float travel = settings->mSuspensionMaxLength, halfWidth = 0.5f * settings->mWidth;
  // The wheel's frame at the suspension's top, the cylinder about its y axis.
  RMat44 start = vehicle.GetWheelWorldTransform(wheel, Vec3::sAxisY(), Vec3::sAxisX());
  start.SetTranslation(origin);
  CylinderShape cylinder(halfWidth, settings->mRadius, std::min(halfWidth, settings->mRadius) * convexFraction);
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
  return true;
}

}  // namespace trillion
