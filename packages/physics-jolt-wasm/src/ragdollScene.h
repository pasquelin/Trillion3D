// What a ragdoll's reflexes cast through (`ragdollReflexes.h`): the scene its parts collide with,
// its own parts passed over — the ground a fall strikes, a drop's edge, a wall's face and top.
#pragma once

#include "contacts.h"
#include "ragdollShared.h"
#include "terrain.h"

#include <Jolt/Physics/Body/BodyFilter.h>
#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Collision/BroadPhase/BroadPhaseQuery.h>
#include <Jolt/Physics/Collision/CastResult.h>
#include <Jolt/Physics/Collision/NarrowPhaseQuery.h>
#include <Jolt/Physics/Collision/RayCast.h>

namespace trillion {

/// The object layers a ragdoll's parts collide with: what a fall strikes.
class MetByParts final : public JPH::ObjectLayerFilter {
public:
  explicit MetByParts(JPH::ObjectLayer layer) : layer(layer) {}
  bool ShouldCollide(JPH::ObjectLayer other) const override { return takenLayers(layer, other) == Meeting::Stop; }

private:
  JPH::ObjectLayer layer;
};

/// Every body but the ragdoll's own: its parts, which share its collision group's id — its id's slot
/// (`ragdoll.cpp` make), whatever filter keeps them apart (`collide`) — but those torn off it, and
/// what it holds — the
/// moving bodies jointed to its parts, which it carries, and its weapons. A rifle at its hip is no
/// wall, a crate in its arms no ground; a floor a foot is pinned to is ground still. No sensor
/// either, whatever channel it stops: a trigger zone is no surface — nothing rests on it, nothing
/// is stopped by it —, and a cast that met its face, or started inside it, would stand a foot, lay
/// a hand or find a fall's ground in the air. The water a ragdoll wades or swims in is the world's,
/// told to its parts by its own pass (`noteRagdollWater`), never met by a cast.
class NotTheRig final : public JPH::BodyFilter {
public:
  explicit NotTheRig(const Rig &rig) : rig(rig), own(rigIndex(rig)) {}
  bool ShouldCollide(const JPH::BodyID &id) const override {
    for (const Weapon &weapon : rig.reflexes.targets.weapons)
      if (weapon.body == id) return false;
    return true;
  }
  bool ShouldCollideLocked(const JPH::Body &body) const override {
    if (body.IsSensor()) return false;
    const JPH::CollisionGroup &group = body.GetCollisionGroup();
    // A part torn off is a body of its own (`ragdollTear.cpp`): what it meets, it meets.
    if (group.GetGroupID() == own) return rig.torn && rig.parts[group.GetSubGroupID()].torn;
    if (!body.IsDynamic()) return true;
    for (const Carried &carried : rig.carried)
      if (carried.body == body.GetID()) return false;
    return true;
  }

private:
  const Rig &rig;
  JPH::CollisionGroup::GroupID own;
};

/// Whether `body` stands firm against `rig`'s whole body (`Reflexes::mass`): static, kinematic, or a
/// moving body heavier than it — what its kinematic parts are set on as ground
/// (`ragdollGrounded.cpp`), and what a hand's grip the page asked hangs from rather than holds fast
/// (`ragdollGrab.cpp`). A lighter one gives way to it.
inline bool standsFirm(const Rig &rig, const JPH::Body &body) { return inverseMass(body) * rig.reflexes.mass < 1; }

/// Casts since the module started (`jolt_scene_cast_visits`), through the scene or against one body
/// of it (`ragdollGrounded.cpp`'s `Rising`): a reflex with nothing to answer casts none.
inline uint32_t sceneCasts = 0;

/// The cosine of the tilt under which ground is level: half a degree. A foot lies on it as planted.
constexpr float LEVEL_COSINE = 0.99996192f;

/// Whether a face whose normal is `normal` is level across `up` (`LEVEL_COSINE`).
inline bool isLevel(JPH::Vec3 normal, JPH::Vec3 up) { return normal.Dot(up) >= LEVEL_COSINE; }

/// How far down a sole's cast for the ground under one of its ends reaches, in the sole's radii
/// (`ragdollStep.cpp` standsOn): from a radius over that end to three under it, two under the
/// sole's lowest point — as thick as the sole again. Its rims' casts reach as far
/// (`rimFootprint`), a proof's as far shortened at each end (`provedGround`), and the sweep of its
/// shape for the slope it rests on as far, the shape's lowest point setting off a radius under
/// where that cast does (`ragdollGround.cpp` restingSlope).
constexpr float SOLE_CAST_RADII = 4;

/// The normal of the face `hit` met at `at`, a cast along `way` — `lock` its body's, against the
/// cast for a body gone since.
inline JPH::Vec3 faceNormal(const JPH::BodyLockRead &lock, const JPH::RayCastResult &hit, JPH::Vec3 at, JPH::Vec3 way) {
  return lock.Succeeded() ? lock.GetBody().GetWorldSpaceSurfaceNormal(hit.mSubShapeID2, JPH::RVec3(at))
                          : -way.NormalizedOr(JPH::Vec3::sAxisY());
}

/// What `hit`, met by a cast along `way` at `at`, is to a sole standing on it (`Met`): its body and
/// the piece of its shape, its friction and normal there, whether it moves and gives, whether it is
/// level across `up` — the world's, its caller's —; a body gone since, none — level, its normal
/// against the cast.
inline Met metBy(const JPH::RayCastResult &hit, JPH::Vec3 at, JPH::Vec3 way, JPH::Vec3 up) {
  Met met;
  JPH::BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), hit.mBodyID);
  met.normal = faceNormal(lock, hit, at, way);
  if (!lock.Succeeded()) return met;
  const JPH::Body &body = lock.GetBody();
  met.body = hit.mBodyID;
  met.sub = hit.mSubShapeID2;
  met.friction = frictionAt(body, hit.mSubShapeID2);
  met.moves = !body.IsStatic();
  met.gives = body.IsDynamic();
  met.level = isLevel(met.normal, up);
  return met;
}

/// The first thing a cast from `from` along `way` meets of what `rig`'s parts collide with and
/// `bodies` lets through, a terrain's hole passed through, in `hit`: whether it met one — counted
/// (`sceneCasts`).
inline bool castThrough(const Rig &rig, JPH::Vec3 from, JPH::Vec3 way, JPH::RayCastResult &hit, const JPH::BodyFilter &bodies) {
  ++sceneCasts;
  MetByParts layers(rig.settings->mParts[0].mObjectLayer);
  return castRayPastHoles(world().system->GetNarrowPhaseQueryNoLock(), JPH::RRayCast(JPH::RVec3(from), way), hit, layers, bodies);
}

/// The first thing a cast from `from` along `way` meets of the scene but `rig` and what it holds
/// (`NotTheRig`), in `hit`: whether it met one.
inline bool castHit(const Rig &rig, JPH::Vec3 from, JPH::Vec3 way, JPH::RayCastResult &hit) {
  return castThrough(rig, from, way, hit, NotTheRig(rig));
}

/// The share of `way` at which a cast from `from` first meets what `rig`'s parts collide with
/// (`castHit`; -1: nothing); `met`, where asked, what it met (`metBy`), level or not across `up` —
/// none given for a cast that reads a face's normal alone.
inline float castScene(const Rig &rig, JPH::Vec3 from, JPH::Vec3 way, Met *met = nullptr, JPH::Vec3 up = JPH::Vec3::sZero()) {
  JPH::RayCastResult hit;
  if (!castHit(rig, from, way, hit)) return -1;
  if (met) *met = metBy(hit, from + way * hit.mFraction, way, up);
  return hit.mFraction;
}

/// The share of `way` at which a cast from `from` first meets what `rig`'s parts collide with
/// (`castHit`; -1: nothing), the normal of the face it met in `normal` — a body gone since, against
/// the cast —: no more of it read.
inline float castNormal(const Rig &rig, JPH::Vec3 from, JPH::Vec3 way, JPH::Vec3 &normal) {
  JPH::RayCastResult hit;
  if (!castHit(rig, from, way, hit)) return -1;
  JPH::BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), hit.mBodyID);
  normal = faceNormal(lock, hit, from + way * hit.mFraction, way);
  return hit.mFraction;
}

/// What a cast that proves ground meets (`ragdollStep.cpp` standsOn), and what a hand reaching for a
/// point of the world is laid on and closes on (`ragdollGrab.cpp` laidAt, touched): of what
/// `NotTheRig` lets through, the static bodies alone — what stays where it is while the world's
/// static epoch does (`World::staticEpoch`).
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
  return castThrough(rig, from, way, hit, StaticOfScene(rig));
}

/// Whether, among the bodies the broad phase finds in what it was asked, one is of `bodies` — what
/// a cast meets (`NotTheRig`) in the box a wall is looked for in (`ragdollBalance.cpp`), one that
/// came in or a moving body a part is read whole against (`ragdollGrounded.cpp`) —: the first
/// found ends the search. Never a cast.
class AnyOf final : public JPH::CollideShapeBodyCollector {
public:
  explicit AnyOf(const JPH::BodyFilter &bodies) : bodies(bodies) {}
  void AddHit(const JPH::BodyID &id) override {
    if (!bodies.ShouldCollide(id)) return;
    JPH::BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), id);
    if (!lock.Succeeded() || !bodies.ShouldCollideLocked(lock.GetBody())) return;
    found = true;
    ForceEarlyOut();
  }
  bool found = false;

private:
  const JPH::BodyFilter &bodies;
};

}  // namespace trillion
