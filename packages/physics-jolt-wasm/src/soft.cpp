// Soft bodies (SOFT, `packages/sdk-core/src/physics/soft/softLayout.ts`): cloths, ropes and volumes on
// Jolt's soft bodies, made from the page's vertices or restored from the compiler's cook, and their
// vertices written back after each step in the frame of the geometry they came from. Each one
// collides a centimetre thick, and passes through the static bodies its pins hang inside.
//
// Its solver's input is bounded when it is made, so that no soft body can run away: no bend is
// stiffer than the solver resolves (`floorBends`, `softSettings.h`: a bend corrects at most five
// sixths of its error a substep, never overshooting), no vertex ends a step faster than its swing
// or its fall (`hold`), and no gas pushes a vertex past that speed within a step, nor swells its
// skin past a tenth of its rest volume at the fixed step it runs (`heldPressure`): Jolt holds the
// speed only once the step is over (`SoftBodyMotionProperties::UpdateSoftBodyState`), never
// between its substeps, so a pressure its skin cannot hold would carry a vertex metres before the
// bound applies. A vertex goes non-finite only on non-finite input (taken out,
// `World::diverged`). Carried further than `SOFT_TELEPORT`, it starts again in its rest shape.
#include "binding.h"
#include "blob.h"
#include "softPlacement.h"
#include "softSettings.h"

#include <Jolt/Physics/SoftBody/SoftBodyCreationSettings.h>
#include <Jolt/Physics/SoftBody/SoftBodyMotionProperties.h>

#include <algorithm>
#include <cmath>
#include <cstring>

using namespace JPH;

namespace trillion {

namespace {

/// Declared: a soft body's parts move no faster than a fall from this many times its own size
/// (the diagonal of its rest bounds) under its pull: 59 m/s for a 1.8 m flag, 84 for a 3.6 m one,
/// ten times the speed of its swing (`sqrt(2·g·size)`). Neither its weight nor what it meets drives
/// its parts so fast: only a solver gone wrong would, and this bound holds it.
constexpr float SOFT_FALL = 100;
/// The physics module's bound on a soft body's vertex speed, m/s (`SoftBodyCreationSettings::mMaxLinearVelocity`):
/// one that declares no damping falls freely under it.
constexpr float JOLT_FASTEST = 500;
/// Declared: a soft body's vertices keep this far from what they collide with, m (the module's
/// `mVertexRadius`): a centimetre of thickness, so a cloth laid on a surface rests on it, not in it.
constexpr float SOFT_VERTEX_RADIUS = 0.01f;
/// Declared: a soft body carried further than this in one move, m, starts again at rest in its rest
/// shape where it now is; a shorter move carries it as it lies, its motion kept.
constexpr float SOFT_TELEPORT = 3;
/// Declared: how far a soft body's free vertices start off their rest shape, along their normals,
/// as a share of its size (`unsettle`): 3.6 µm on a 3.6 m flag, below any pixel it is drawn at; a
/// body at rest still writes back its own vertices (`softWriteback.test.ts`).
constexpr float SOFT_IMPERFECTION = 1e-6f;

/// A static body a soft body's bounds met, judged once where both stand (`hangsOn`).
struct Support {
  uint32_t engine;
  bool holds;
  RVec3 at;
  Quat turn;
  uint32_t placed;
};

/// What turns a simulated vertex, in the world, back into its geometry's frame.
struct Soft {
  uint32_t index = 0, engine = 0;
  Vec3 origin = Vec3::sZero(), inverseScale = Vec3::sReplicate(1);
  Quat inverse = Quat::sIdentity();
  /** The diagonal of its rest bounds in Jolt's frame of its vertices, m: its size, which its
   *  speed is held to (`SOFT_FALL`). */
  float rest = 0;
  /** The gauge pressure its page asks of its gas, Pa, the volume its faces enclose at rest, m³, and
   *  the largest inverse mass times a third of the area of the faces meeting at a vertex, at rest
   *  (`pressurePush`); then, for a gas, its skin's free vertices' mean mass, kg, its faces' area,
   *  m², and its edges' mean compliance, m/N, read off its settings, a cooked body's as one made
   *  from the page's vertices (`readSkin`; 0 area: no gas, no hold): what its held pressure is
   *  reckoned from at any fixed step (`skinHolds`). */
  float pressure = 0, volume = 0, push = 0;
  float vertexMass = 0, area = 0, stretch = 0;
  /** Counts its placements: a support judged at an older one is out of date. */
  uint32_t placed = 0;
  /** The static bodies its bounds met, and whether its pins hang inside each. */
  std::vector<Support> supports;
  /** Its settings, and its bends' compliances as its command gave them, before their floor at
   *  the fixed step (`floorBends`): floored again from them at a new step (`restepSofts`). */
  Ref<SoftBodySharedSettings> shared;
  std::vector<float> bends;
};

std::vector<Soft> softs;
std::vector<uint32_t> state;

/// The settings a SOFT command carries into `shared`: restored from the cooked bytes it holds
/// (`byteCount`), else built from its vertices and corners (`softSettings.h`), null when they make
/// no soft body. False (with `world().error`) when the cooked bytes are unreadable.
bool settingsOf(const uint32_t *w, Ref<SoftBodySharedSettings> &shared) {
  const uint32_t count = w[19], corners = w[20], bytes = w[21], *v = w + SOFT_WORDS;
  const uint32_t *c = v + count * SOFT_VERTEX_WORDS;
  if (bytes == 0) {
    shared = softSettings(v, count, vec3(w + 9), c, corners, f32(w + 16), f32(w + 17));
    return true;
  }
  BlobIn blob(reinterpret_cast<const uint8_t *>(c + corners), bytes);
  SoftBodySharedSettings::IDToSharedSettingsMap settings;
  SoftBodySharedSettings::IDToMaterialMap materials;
  SoftBodySharedSettings::SettingsResult restored = SoftBodySharedSettings::sRestoreWithMaterials(blob, settings, materials);
  if (restored.HasError() || blob.IsFailed()) return (world().error = BAD_SHAPE, false);
  shared = restored.Get();
  return true;
}

/// The bounds of the vertices of `shared` at rest, turned by `turn`.
AABox restBounds(const SoftBodySharedSettings &shared, Quat turn) {
  AABox rest;
  for (const SoftBodySharedSettings::Vertex &v : shared.mVertices) rest.Encapsulate(turn * Vec3(v.mPosition));
  return rest;
}

/// The pull a soft body's bounds are reckoned with, m/s²: the gravity times its scale, never less
/// than Earth's (`STANDARD_GRAVITY`), so that one made afloat, or under a weaker pull, is still held
/// to its size.
float pullOf(const MotionProperties &motion) {
  return std::max(world().system->GetGravity().Length() * std::abs(motion.GetGravityFactor()), STANDARD_GRAVITY);
}

/// The largest, over the vertices of `shared` at rest, of its inverse mass times a third of the area
/// of the faces it is a corner of, m²/kg: Jolt's gas at pressure `p` pushes each vertex by
/// `p · w · A / 3` (m/s²) (`SoftBodyMotionProperties::ApplyPressure`, each face's force shared by its
/// three corners). Zero without faces, which no gas pushes.
float pressurePush(const SoftBodySharedSettings &shared) {
  std::vector<float> area(shared.mVertices.size(), 0.0f);
  for (const SoftBodySharedSettings::Face &f : shared.mFaces) {
    const Vec3 a(shared.mVertices[f.mVertex[0]].mPosition), b(shared.mVertices[f.mVertex[1]].mPosition),
        c(shared.mVertices[f.mVertex[2]].mPosition);
    const float third = (b - a).Cross(c - a).Length() / 6;
    for (uint32 i : f.mVertex) area[i] += third;
  }
  float push = 0;
  for (size_t i = 0; i < area.size(); ++i) push = std::max(push, shared.mVertices[i].mInvMass * area[i]);
  return push;
}

/// Reads off `shared` what the skin of `soft`, a gas, holds it by at any fixed step (`skinHolds`),
/// as the page reckons it for a volume it makes (soft.ts `heldPressure`): its faces' area, m², a
/// free vertex's mean mass, kg (a pin weighs nothing to the solver), and its edges' mean
/// compliance, m/N — none, `FLT_MAX`, for a skin of no edge, which holds no gas. A cooked body's
/// settings hold its own, read alike.
void readSkin(Soft &soft, const SoftBodySharedSettings &shared) {
  double area = 0, mass = 0, stretch = 0;
  uint32_t count = 0;
  for (const SoftBodySharedSettings::Face &f : shared.mFaces) {
    const Vec3 a(shared.mVertices[f.mVertex[0]].mPosition), b(shared.mVertices[f.mVertex[1]].mPosition),
        c(shared.mVertices[f.mVertex[2]].mPosition);
    area += (b - a).Cross(c - a).Length() / 2;
  }
  for (const SoftBodySharedSettings::Vertex &v : shared.mVertices) {
    if (v.mInvMass <= 0) continue;
    mass += 1.0 / v.mInvMass;
    ++count;
  }
  for (const SoftBodySharedSettings::Edge &e : shared.mEdgeConstraints) stretch += e.mCompliance;
  const size_t edges = shared.mEdgeConstraints.size();
  soft.area = float(area);
  soft.vertexMass = count > 0 ? float(mass / count) : 0;
  soft.stretch = edges > 0 ? float(stretch / double(edges)) : FLT_MAX;
}

/// The most gauge pressure, Pa, `soft`'s skin holds within `SOFT_MAX_SWELL` of its rest volume in
/// fixed steps of `step` s: the page's `heldPressure` (soft.ts), reckoned here from its settings
/// (`readSkin`), so that a step written live reckons it again as a fresh make at that step would.
/// Without an area or a free vertex — no gas —, no hold: its pressure as given.
float skinHolds(const Soft &soft, float step) {
  if (soft.area <= 0 || soft.vertexMass <= 0) return soft.pressure;
  const float dt = step / float(SOFT_SUBSTEPS), radius = std::sqrt(soft.area / (4 * JPH_PI));
  const float give = (soft.stretch + dt * dt / soft.vertexMass) * radius / (2 * std::sqrt(3.0f));
  return (std::cbrt(1 + SOFT_MAX_SWELL) - 1) / give;
}

/// The gauge pressure `soft`'s skin holds under the speed bound `fastest` (m/s) and the page's step
/// `step` (s): Jolt bounds the speed only at the end of a step, and over its substeps, however many,
/// its gas pushes a vertex at rest by `pressure · push · step` (`pressurePush`). The rule: that
/// push never exceeds the bound, so a vertex blown from rest is no faster than the bound at the
/// end of the step, the bound Jolt then holds it to. Squeezed below its rest volume a gas pushes
/// harder, by the ratio of the volumes, which the skin's own constraints resist; blown out it
/// pushes less. The page's pressure, under that and under what its skin holds (`skinHolds`).
float heldPressure(const Soft &soft, float fastest, float step) {
  const float asked = std::min(soft.pressure, skinHolds(soft, step));
  return soft.push > 0 ? std::min(asked, fastest / (soft.push * step)) : asked;
}

/// Holds `soft` to the pull it is under now: the speed Jolt holds each of its vertices under — the
/// faster of its swing (`SOFT_FALL`) and its fall through its own damping, `pull / damping`
/// (Jolt's own bound with none): neither a body falling whole nor its swing is ever held back —,
/// and the pressure of its gas under what that speed lets its skin hold (`heldPressure`). Jolt's
/// pressure is n·R·T, the gauge pressure times the volume, which a gas at one temperature keeps as
/// it is squeezed: given at rest.
void hold(const Soft &soft, Body &body) {
  auto &motion = *static_cast<SoftBodyMotionProperties *>(body.GetMotionProperties());
  const float pull = pullOf(motion);
  const float swing = std::sqrt(2 * pull * SOFT_FALL * soft.rest);
  const float damping = motion.GetLinearDamping();
  const float fastest = std::max(swing, damping > 0 ? pull / damping : JOLT_FASTEST);
  motion.SetMaxLinearVelocity(fastest);
  motion.SetPressure(heldPressure(soft, fastest, world().fixedStep) * soft.volume);
}

/// Moves each free vertex of `soft` off its rest shape along its normal, by its share of
/// `SOFT_IMPERFECTION` that a hash of its index gives, between minus and plus one: a sheet whose
/// load lies in its own plane — a flag on its pole, a curtain, under gravity — is in an equilibrium
/// that float arithmetic, exact under the sheet's own symmetry, never leaves, held flat and stiff
/// in the air for ever. Off its plane, its own weight buckles it, as any real sheet's
/// imperfections do. The same for every make of the same body: its steps stay reproducible.
void unsettle(const Soft &soft, Body &body) {
  auto &motion = *static_cast<SoftBodyMotionProperties *>(body.GetMotionProperties());
  Array<SoftBodyVertex> &vertices = motion.GetVertices();
  std::vector<Vec3> normals(vertices.size(), Vec3::sZero());
  for (const SoftBodySharedSettings::Face &f : motion.GetSettings()->mFaces) {
    const Vec3 a = vertices[f.mVertex[0]].mPosition;
    const Vec3 n = (vertices[f.mVertex[1]].mPosition - a).Cross(vertices[f.mVertex[2]].mPosition - a);
    for (uint32 i : f.mVertex) normals[i] += n;
  }
  for (size_t i = 0; i < vertices.size(); ++i) {
    SoftBodyVertex &v = vertices[i];
    if (v.mInvMass == 0 || normals[i].IsNearZero()) continue;
    // Knuth's multiplicative hash of the index, its top bits a share in [-1, 1).
    const float share = float(uint32_t(i + 1) * 2654435761u >> 8) / float(1 << 23) - 1;
    v.mPreviousPosition = v.mPosition += normals[i].Normalized() * (share * SOFT_IMPERFECTION * soft.rest);
  }
}

/// Brings `soft` back to its rest shape, at rest, where the page placed it (`unsettle`). Jolt's
/// bounds follow at the next step.
void bringBack(const Soft &soft, Body &body) {
  auto &motion = *static_cast<SoftBodyMotionProperties *>(body.GetMotionProperties());
  const SoftBodySharedSettings &shared = *motion.GetSettings();
  Array<SoftBodyVertex> &vertices = motion.GetVertices();
  const Quat turn = soft.inverse.Conjugated();
  const RMat44 back = body.GetCenterOfMassTransform().InversedRotationTranslation();
  for (size_t i = 0; i < vertices.size(); ++i) {
    SoftBodyVertex &v = vertices[i];
    v.mPreviousPosition = v.mPosition = Vec3(back * RVec3(soft.origin + turn * Vec3(shared.mVertices[i].mPosition)));
    v.mVelocity = Vec3::sZero();
  }
  unsettle(soft, body);
}

/// Writes the vertices of `soft` into `state` from word `start` (`SOFT_STATE_WORDS`), each in its
/// geometry's frame; false when one is not finite.
bool written(const Soft &soft, const Body &body, size_t start) {
  const auto &vertices = static_cast<const SoftBodyMotionProperties *>(body.GetMotionProperties())->GetVertices();
  state.resize(start + 2 + vertices.size() * 3);
  state[start] = soft.engine;
  state[start + 1] = uint32_t(vertices.size());
  // World to geometry, composed once per body (PHY-06): scale⁻¹ · rotation⁻¹ ·
  // translation(−origin) · centre of mass. The vertices are those the per-vertex chain gave but
  // for float rounding, a few ulps of the world coordinate (`softWriteback.test.ts`), far below
  // a tenth of a pixel; the simulation never reads them back.
  const Mat44 back = toGeometry(soft.inverseScale, soft.inverse, soft.origin, body);
  uint32_t *out = state.data() + start + 2;
  bool finite = true;
  for (const SoftBodyVertex &v : vertices) {
    const Vec3 local = back * v.mPosition;
    const float xyz[3] = {local.GetX(), local.GetY(), local.GetZ()};
    finite = finite && std::isfinite(xyz[0]) && std::isfinite(xyz[1]) && std::isfinite(xyz[2]);
    std::memcpy(out, xyz, sizeof(xyz));
    out += 3;
  }
  return finite;
}

}  // namespace

bool addSoft(const uint32_t *w) {
  World &world = trillion::world();
  uint32_t engine = w[1], index = engine & INDEX_MASK;
  if (index >= world.slots.size() || world.slots[index].used || world.slots[index].refused ||
      !filterOf(w[23]).defined)
    return (world.error = BAD_COMMAND, false);
  Ref<SoftBodySharedSettings> shared;
  if (!settingsOf(w, shared)) return false;
  if (!shared) {
    world.slots[index] = {};
    world.slots[index].refused = true;
    world.refused.push_back(engine);
    return true;
  }
  SoftBodyCreationSettings settings(shared, RVec3(vec3(w + 2)), quat(w + 5), ObjectLayer(w[23]));
  // No bend stiffer than its solver resolves in a substep of the page's step (`SOFT_BEND_FLOOR`),
  // the command's own kept to floor again at another step (`restepSofts`).
  std::vector<float> bends;
  bends.reserve(shared->mDihedralBendConstraints.size());
  for (const SoftBodySharedSettings::DihedralBend &b : shared->mDihedralBendConstraints) bends.push_back(b.mCompliance);
  floorBends(*shared, world.fixedStep / float(settings.mNumIterations));
  settings.mUserData = engine;
  settings.mFriction = f32(w + 12);
  settings.mRestitution = f32(w + 13);
  settings.mGravityFactor = f32(w + 14);
  settings.mLinearDamping = f32(w + 15);
  settings.mVertexRadius = SOFT_VERTEX_RADIUS;
  // Jolt holds its vertices turned by the rotation it was made with (`mMakeRotationIdentity`).
  const float rest = std::max(restBounds(*shared, settings.mRotation).GetSize().Length(), 1e-3f);
  BodyInterface &bodies = world.system->GetBodyInterfaceNoLock();
  Body *body = bodies.CreateSoftBody(settings);
  if (!body) return (world.error = BODY_LIMIT, false);
  // Its gas at rest: the volume Jolt's own faces enclose (positive when they face out); its pressure
  // is set, held, with its speed (`hold`).
  auto &motion = *static_cast<SoftBodyMotionProperties *>(body->GetMotionProperties());
  const float volume = std::max(0.0f, motion.GetVolume());
  bodies.AddBody(body->GetID(), EActivation::Activate);
  Slot &slot = world.slots[index];
  slot = {};
  slot.id = body->GetID();
  slot.engine = engine;
  slot.used = slot.soft = true;
  world.engineOf[body->GetID().GetIndex()] = engine;
  slot.softAt = uint32_t(softs.size());
  Soft &soft = softs.emplace_back();
  soft.index = index;
  soft.engine = engine;
  soft.origin = vec3(w + 2);
  soft.inverseScale = Vec3::sReplicate(1) / vec3(w + 9);
  soft.inverse = quat(w + 5).Conjugated();
  // Its size, pull and damping bound its speed, and its speed its gas (`hold`).
  soft.rest = rest;
  soft.pressure = f32(w + 18);
  soft.volume = volume;
  soft.push = soft.pressure > 0 && volume > 0 ? pressurePush(*shared) : 0;
  if (soft.push > 0) readSkin(soft, *shared);
  soft.shared = shared;
  soft.bends = std::move(bends);
  // A page's soft body made again at another scale goes on from the one it replaces, still in its
  // slot until the REMOVE that follows (`carries`): its vertices' places and velocities carried,
  // scaled from the old geometry frame into the new. A new one starts just off its rest shape.
  bool carried = false;
  if (const uint32_t carries = w[22]; carries != MISS) {
    const Slot &from = world.slots[carries & INDEX_MASK];
    BodyLockRead old(world.system->GetBodyLockInterfaceNoLock(), from.id);
    if (from.used && from.soft && from.engine == carries && old.Succeeded()) {
      const Soft &was = softs[from.softAt];
      carryVertices(old.GetBody(), toGeometry(was.inverseScale, was.inverse, was.origin, old.GetBody()), *body,
                    toGeometry(soft.inverseScale, soft.inverse, soft.origin, *body));
      carried = true;
    }
  }
  if (!carried) unsettle(soft, *body);
  hold(soft, *body);
  return true;
}

void teleportSoft(const Slot &slot, Vec3 position, Quat rotation) {
  World &world = trillion::world();
  // Found by its slot, not by a scan (PHY-22): `addSoft` and `writeSoft` keep it in step.
  Soft &soft = softs[slot.softAt];
  // Jolt keeps the body at the centre of its vertices, not at the place it was made: the turn
  // from the old place to the new one carries the body, and its vertices with it.
  BodyInterface &bodies = world.system->GetBodyInterfaceNoLock();
  const Quat turn = rotation * soft.inverse;
  const Vec3 at = Vec3(bodies.GetPosition(slot.id));
  const RVec3 moved(position + turn * (at - soft.origin));
  bodies.SetPositionAndRotation(slot.id, moved, (turn * bodies.GetRotation(slot.id)).Normalized(), EActivation::Activate);
  const bool far = (position - soft.origin).Length() > SOFT_TELEPORT;
  soft.origin = position;
  soft.inverse = rotation.Conjugated();
  ++soft.placed;
  // Carried further than `SOFT_TELEPORT`, it starts again at rest in its rest shape where it is now.
  if (!far) return;
  BodyLockWrite lock(world.system->GetBodyLockInterfaceNoLock(), slot.id);
  if (lock.Succeeded()) bringBack(soft, lock.GetBody());
}

void holdSoft(const Slot &slot) {
  BodyLockWrite lock(world().system->GetBodyLockInterfaceNoLock(), slot.id);
  if (lock.Succeeded()) hold(softs[slot.softAt], lock.GetBody());
}

void restepSofts() {
  const World &world = trillion::world();
  for (Soft &soft : softs) {
    const Slot &slot = world.slots[soft.index];
    if (!slot.used || !slot.soft || slot.engine != soft.engine) continue;
    BodyLockWrite lock(world.system->GetBodyLockInterfaceNoLock(), slot.id);
    if (!lock.Succeeded()) continue;
    const auto &motion = *static_cast<const SoftBodyMotionProperties *>(lock.GetBody().GetMotionProperties());
    for (size_t i = 0; i < soft.bends.size(); ++i) soft.shared->mDihedralBendConstraints[i].mCompliance = soft.bends[i];
    floorBends(*soft.shared, world.fixedStep / float(motion.GetNumIterations()));
    hold(soft, lock.GetBody());
  }
}

void holdSofts() {
  const World &world = trillion::world();
  for (const Soft &soft : softs) {
    const Slot &slot = world.slots[soft.index];
    // A body removed since the last step is dropped from the list at the next (`writeSoft`).
    if (slot.used && slot.soft && slot.engine == soft.engine) holdSoft(slot);
  }
}

bool hangsOn(const Body &softBody, const Body &other) {
  // Only what stands still holds a pin: a moving body is met wherever it goes.
  if (!other.IsStatic() || other.IsSensor()) return false;
  const World &world = trillion::world();
  const uint32_t engine = uint32_t(softBody.GetUserData());
  const Slot &slot = world.slots[engine & INDEX_MASK];
  if (!slot.used || !slot.soft || slot.engine != engine) return false;
  // Jolt collides each soft body on one thread at a time: its own entry is this thread's alone.
  Soft &soft = softs[slot.softAt];
  const uint32_t id = uint32_t(other.GetUserData());
  const RVec3 at = other.GetPosition();
  const Quat turn = other.GetRotation();
  const auto judge = [&] {
    return startsIn(soft.origin, soft.inverse.Conjugated(), *static_cast<const SoftBodyMotionProperties *>(softBody.GetMotionProperties())->GetSettings(), other);
  };
  for (Support &s : soft.supports)
    if (s.engine == id) {
      if (s.placed != soft.placed || s.at != at || s.turn != turn) s = {id, judge(), at, turn, soft.placed};
      return s.holds;
    }
  soft.supports.push_back({id, judge(), at, turn, soft.placed});
  return soft.supports.back().holds;
}

void writeSoft() {
  World &world = trillion::world();
  const BodyLockInterfaceNoLock &locks = world.system->GetBodyLockInterfaceNoLock();
  state.clear();
  // Bodies removed since are dropped from the list; the others keep their order.
  size_t kept = 0;
  for (size_t at = 0; at < softs.size(); ++at) {
    {
      const Soft &next = softs[at];
      const Slot &slot = world.slots[next.index];
      if (!slot.used || !slot.soft || slot.engine != next.engine) continue;
    }
    if (kept != at) softs[kept] = std::move(softs[at]);
    Soft &soft = softs[kept++];
    Slot &slot = world.slots[soft.index];
    slot.softAt = uint32_t(kept - 1);
    // The supports judged before that have left (a tile streamed out) are forgotten.
    std::vector<Support> &supports = soft.supports;
    supports.erase(std::remove_if(supports.begin(), supports.end(),
                                  [&](const Support &s) {
                                    const Slot &other = world.slots[s.engine & INDEX_MASK];
                                    return !other.used || other.engine != s.engine;
                                  }),
                   supports.end());
    BodyLockWrite lock(locks, slot.id);
    if (!lock.Succeeded()) continue;
    Body &body = lock.GetBody();
    const bool hidden = (slot.flags & HIDDEN) != 0, active = body.IsActive();
    // Hidden by the page, it sends no vertex; shown again, it is written once, asleep or not.
    // Shown, it is written while it moves and once at rest (`Slot::rests`).
    if (hidden) slot.restWrites = 0;
    if (hidden || slot.rests(active, 1)) continue;
    const size_t start = state.size();
    // A diverged body sends no vertex: it leaves the simulation after the step (`jolt_step`).
    if (!written(soft, body, start)) {
      state.resize(start);
      world.diverged.push_back(soft.engine);
    }
  }
  softs.resize(kept);
}

}  // namespace trillion

extern "C" {

/// The soft bodies the last step moved (layout: softLayout.ts), and their word count.
uint32_t *jolt_soft() { return trillion::state.data(); }
uint32_t jolt_soft_words() { return uint32_t(trillion::state.size()); }

}  // extern "C"
