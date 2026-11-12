// What a ragdoll's reflexes cast through (`ragdollReflexes.h`): the scene its parts collide with,
// its own parts passed over — the ground a fall strikes, a drop's edge, a wall's face and top.
#pragma once

#include "ragdollShared.h"
#include "terrain.h"

#include <Jolt/Physics/Body/BodyFilter.h>
#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Collision/CastResult.h>
#include <Jolt/Physics/Collision/NarrowPhaseQuery.h>
#include <Jolt/Physics/Collision/RayCast.h>

namespace trillion {

/// The object layers a ragdoll's parts collide with: what a fall strikes.
class MetByParts final : public JPH::ObjectLayerFilter {
public:
  explicit MetByParts(JPH::ObjectLayer layer) : layer(layer) {}
  bool ShouldCollide(JPH::ObjectLayer other) const override { return takenLayers(layer, other) == Meeting::Block; }

private:
  JPH::ObjectLayer layer;
};

/// Every body but the ragdoll's own: its parts, which share its collision group's table, and what
/// it holds — the moving bodies jointed to its parts, which it carries, and its weapons. A rifle at
/// its hip is no wall, a crate in its arms no ground; a floor a foot is pinned to is ground still.
class NotTheRig final : public JPH::BodyFilter {
public:
  explicit NotTheRig(const Rig &rig) : rig(rig), own(rig.settings->mParts[0].mCollisionGroup.GetGroupFilter()) {}
  bool ShouldCollide(const JPH::BodyID &id) const override {
    for (const Weapon &weapon : rig.reflexes.targets.weapons)
      if (weapon.body == id) return false;
    return true;
  }
  bool ShouldCollideLocked(const JPH::Body &body) const override {
    if (body.GetCollisionGroup().GetGroupFilter() == own) return false;
    if (!body.IsDynamic()) return true;
    for (const Carried &carried : rig.carried)
      if (carried.body == body.GetID()) return false;
    return true;
  }

private:
  const Rig &rig;
  const JPH::GroupFilter *own;
};

/// Casts through the scene since the module started (`jolt_scene_cast_visits`): a reflex with
/// nothing to answer casts none.
inline uint32_t sceneCasts = 0;

/// The share of `way` at which a cast from `from` first meets what `rig`'s parts collide with, a
/// terrain's hole passed through (-1: nothing); `normal`, where asked, the surface's there.
inline float castScene(const Rig &rig, JPH::Vec3 from, JPH::Vec3 way, JPH::Vec3 *normal = nullptr) {
  ++sceneCasts;
  MetByParts layers(rig.settings->mParts[0].mObjectLayer);
  NotTheRig others(rig);
  JPH::RayCastResult hit;
  if (!castRayPastHoles(world().system->GetNarrowPhaseQueryNoLock(), JPH::RRayCast(JPH::RVec3(from), way), hit, layers, others))
    return -1;
  if (normal) {
    JPH::BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), hit.mBodyID);
    *normal = lock.Succeeded() ? lock.GetBody().GetWorldSpaceSurfaceNormal(hit.mSubShapeID2, JPH::RVec3(from + way * hit.mFraction))
                               : -way.NormalizedOr(JPH::Vec3::sAxisY());
  }
  return hit.mFraction;
}

/// What a cast that proves ground meets (`ragdollStep.cpp` standsOn): of what `NotTheRig` lets
/// through, the static bodies alone — what stays where it is while the world's static epoch does
/// (`World::staticEpoch`).
class StaticOfScene final : public JPH::BodyFilter {
public:
  explicit StaticOfScene(const Rig &rig) : others(rig) {}
  bool ShouldCollide(const JPH::BodyID &id) const override { return others.ShouldCollide(id); }
  bool ShouldCollideLocked(const JPH::Body &body) const override {
    return body.IsStatic() && others.ShouldCollideLocked(body);
  }

private:
  NotTheRig others;
};

/// The cast `castScene` makes from `from` along `way` through the static bodies alone
/// (`StaticOfScene`): whether it met one, and where in `hit`, given as made — the body met and the
/// piece of its shape.
inline bool castStatic(const Rig &rig, JPH::Vec3 from, JPH::Vec3 way, JPH::RayCastResult &hit) {
  ++sceneCasts;
  MetByParts layers(rig.settings->mParts[0].mObjectLayer);
  StaticOfScene statics(rig);
  JPH::RRayCast ray(JPH::RVec3(from), way);
  return castRayPastHoles(world().system->GetNarrowPhaseQueryNoLock(), ray, hit, layers, statics);
}

}  // namespace trillion
