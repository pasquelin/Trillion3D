// A terrain's static height field bodies: a Jolt `HeightFieldShape` per component, its quads of
// the materials its layers give them, a hole quad of a material no contact nor ray meets (the
// reference's `LandscapeHolePhysicalMaterial`), written again by region in place. Word layouts:
// `packages/sdk-core/src/physics/layout.ts` (`SHAPE.heightField`, `HEIGHT_FIELD_WORDS`).
#include "terrain.h"

#include "binding.h"
#include "layout.h"

#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Collision/CastResult.h>
#include <Jolt/Physics/Collision/CollisionCollectorImpl.h>
#include <Jolt/Physics/Collision/PhysicsMaterial.h>
#include <Jolt/Physics/PhysicsSystem.h>

#include <algorithm>
#include <cfloat>
#include <cmath>
#include <vector>

using namespace JPH;

namespace trillion {

namespace {

/// What a terrain's quads are made of: a friction and a restitution (NaN: the body's own), told
/// apart from Jolt's own materials by their name's address (the module is built without RTTI).
const char TERRAIN_MATERIAL[] = "terrain material";

class TerrainMaterial final : public PhysicsMaterial {
public:
  TerrainMaterial(float friction, float restitution, bool hole)
      : friction(friction), restitution(restitution), hole(hole) {}
  const char *GetDebugName() const override { return TERRAIN_MATERIAL; }
  const float friction, restitution;
  const bool hole;
};

/// The terrain material of sub-shape `id` of `body`, none for any other shape or material.
const TerrainMaterial *terrainMaterialOf(const Body &body, const SubShapeID &id) {
  const Shape *shape = body.GetShape();
  if (shape->GetSubType() != EShapeSubType::HeightField) return nullptr;
  const PhysicsMaterial *material = shape->GetMaterial(id);
  if (material == nullptr || material->GetDebugName() != TERRAIN_MATERIAL) return nullptr;
  return static_cast<const TerrainMaterial *>(material);
}

/// Height fields a write made again since the module started (`jolt_field_remakes`): a diagnostic
/// the tests read, counted, never timed.
uint32_t fieldRemakes = 0;

/// Metres of room a field is made with above its highest height and below its lowest, before its
/// scale, at least: its own range where wider. A write within it goes in place; past it the field
/// is made again (`remadeField`), as the reference's `EditGeomData` resamples its whole field.
constexpr float FIELD_ROOM = 64.0f;

/// Words of an ADD's height field data for `count` samples a side and `materials` materials.
uint32_t dataWords(uint32_t count, uint32_t materials) {
  return 2 + 2 * materials + count * count + (count - 1) * (count - 1);
}

/// A height field of `count` samples a side (`samples`, the page's metres before `scale`), each
/// quad of `materials[ranks[q]]`, quantized over its heights' range with `FIELD_ROOM` about it — a
/// field of no ground gets one too, its samples kept where Jolt would keep none — at 16 bits a
/// sample, Jolt's most and the reference's: in place as fine as made again. Null if Jolt refuses.
RefConst<Shape> madeField(const float *samples, uint32_t count, Vec3 scale, const uint8_t *ranks,
                          const PhysicsMaterialList &materials) {
  HeightFieldShapeSettings settings(samples, Vec3::sZero(), scale, count, ranks, materials);
  float low = FLT_MAX, high = -FLT_MAX;
  for (size_t k = 0; k < size_t(count) * count; ++k)
    if (samples[k] != HeightFieldShapeConstants::cNoCollisionValue)
      low = std::min(low, samples[k]), high = std::max(high, samples[k]);
  if (low > high) low = high = 0;
  const float room = std::max(high - low, FIELD_ROOM);
  settings.mMinHeightValue = low - room;
  settings.mMaxHeightValue = high + room;
  settings.mBitsPerSample = HeightFieldShapeConstants::cMaxBitsPerSample;
  ShapeSettings::ShapeResult result = settings.Create();
  return result.HasError() ? nullptr : result.Get();
}

/// The height field of `slot`'s body and the body's frame in the world; null for a slot that holds
/// none. Mutable: each height field body's shape is its own (`heightFieldShape`).
HeightFieldShape *heightFieldOf(const Slot &slot, RMat44 &frame) {
  if (!slot.used || slot.fieldSamples == 0) return nullptr;
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), slot.id);
  if (!lock.Succeeded()) return nullptr;
  const Body &body = lock.GetBody();
  if (body.GetShape()->GetSubType() != EShapeSubType::HeightField) return nullptr;
  frame = body.GetWorldTransform();
  return const_cast<HeightFieldShape *>(static_cast<const HeightFieldShape *>(body.GetShape()));
}

/// The blocks around `[from, from + size)` of a field of `count` samples (`block` a side), widened
/// to whole blocks within it.
void widen(uint32_t block, uint32_t count, uint32_t from, uint32_t size, uint32_t &at, uint32_t &span) {
  at = from / block * block;
  span = std::min((from + size + block - 1) / block * block, count) - at;
}

/// Whether `field` holds `written` in place. Jolt's `SetHeights` keeps the range hierarchy its
/// queries cull by over a power of two of blocks alone: else it writes the levels above the finest
/// at half their stride (`HeightFieldShape.cpp:1169`; upstream now at `1 << level`), so a body over
/// raised ground is culled and falls through while a ray still meets it. A terrain component
/// (`grain + 1` a side) is such a field, made again until Jolt carries the fix. Then the range it
/// was made over (with room, `madeField`) must reach each height: Jolt clamps one past it.
bool holds(const HeightFieldShape &field, const Written &written, float scaleY) {
  if (!IsPowerOf2(field.GetSampleCount() / field.GetBlockSize())) return false;
  const float low = field.GetMinHeightValue(), high = field.GetMaxHeightValue();
  for (uint32_t j = 0; j < written.depth; ++j)
    for (uint32_t i = 0; i < written.width; ++i) {
      const float h = written.at(i, j, scaleY);
      if (h != HeightFieldShapeConstants::cNoCollisionValue && (h < low || h > high)) return false;
    }
  return true;
}

/// `written` over the samples of `field`, in place: the whole blocks around it read first (Jolt
/// writes whole blocks), so what lies outside is kept; in the world's temporary memory.
void writeHeights(HeightFieldShape &field, const Written &written, float scaleY) {
  const uint32_t block = field.GetBlockSize(), count = field.GetSampleCount();
  uint32_t bx, bz, bw, bd;
  widen(block, count, written.x, written.width, bx, bw);
  widen(block, count, written.z, written.depth, bz, bd);
  TempAllocator &temp = *world().temp;
  const uint32_t bytes = bw * bd * uint32_t(sizeof(float));
  float *heights = static_cast<float *>(temp.Allocate(bytes));
  field.GetHeights(bx, bz, bw, bd, heights, intptr_t(bw));
  for (uint32_t j = 0; j < written.depth; ++j)
    for (uint32_t i = 0; i < written.width; ++i)
      heights[size_t(written.z + j - bz) * bw + (written.x + i - bx)] = written.at(i, j, scaleY);
  field.SetHeights(bx, bz, bw, bd, heights, intptr_t(bw), temp);
  temp.Free(heights, bytes);
}

/// `field` (of slot `slot`) made again from its heights, untouched, `written` over them: its range
/// that of its heights now with room about it, its frame and quads' materials kept.
RefConst<Shape> remadeField(const HeightFieldShape &field, const Slot &slot, const Written &written) {
  const uint32_t count = slot.fieldSamples, padded = field.GetSampleCount();
  const float scaleY = slot.fieldScale.y;
  std::vector<float> all(size_t(padded) * padded), samples(size_t(count) * count);
  field.GetHeights(0, 0, padded, padded, all.data(), intptr_t(padded));
  for (uint32_t j = 0; j < count; ++j)
    for (uint32_t i = 0; i < count; ++i) {
      const float h = all[size_t(j) * padded + i];
      samples[size_t(j) * count + i] = h == HeightFieldShapeConstants::cNoCollisionValue ? h : h / scaleY;
    }
  for (uint32_t j = 0; j < written.depth; ++j)
    for (uint32_t i = 0; i < written.width; ++i)
      samples[size_t(written.z + j) * count + written.x + i] = f32(written.values + size_t(j) * written.width + i);
  std::vector<uint8_t> ranks(size_t(count - 1) * (count - 1));
  field.GetMaterials(0, 0, count - 1, count - 1, ranks.data(), intptr_t(count - 1));
  return madeField(samples.data(), count, Vec3(slot.fieldScale), ranks.data(), field.GetMaterialList());
}

/// `written` into the height field `field` of body `id` (slot `slot`): in place where it holds the
/// heights, else made again over them — decided before anything is written, so a field made again
/// reads its own heights untouched. False for a field Jolt refuses.
bool writeField(HeightFieldShape &field, BodyID id, const Slot &slot, const Written &written) {
  const float scaleY = slot.fieldScale.y;
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  if (holds(field, written, scaleY)) {
    const Vec3 centre = field.GetCenterOfMass();
    writeHeights(field, written, scaleY);
    bodies.NotifyShapeChanged(id, centre, false, EActivation::DontActivate);
    return true;
  }
  RefConst<Shape> remade = remadeField(field, slot, written);
  if (!remade) return false;
  bodies.SetShape(id, remade, false, EActivation::DontActivate);
  ++fieldRemakes;
  return true;
}

/// Quad material ranks `written` over the quads of `field`, whose list of materials ends with the
/// hole's: `HEIGHT_FIELD_HOLE` is that one, a rank past the others the last of them; in the
/// world's temporary memory.
bool writeMaterials(HeightFieldShape &field, const Written &written) {
  const uint32_t hole = uint32_t(field.GetMaterialList().size() - 1), count = written.width * written.depth;
  TempAllocator &temp = *world().temp;
  uint8_t *ranks = static_cast<uint8_t *>(temp.Allocate(count));
  for (uint32_t k = 0; k < count; ++k)
    ranks[k] = uint8_t(written.values[k] == HEIGHT_FIELD_HOLE ? hole : std::min(written.values[k], hole - 1));
  const bool set = field.SetMaterials(written.x, written.z, written.width, written.depth, ranks,
                                      intptr_t(written.width), nullptr, temp);
  temp.Free(ranks, count);
  return set;
}

}  // namespace

RefConst<Shape> heightFieldShape(const uint32_t *data, uint32_t words, Vec3 scale) {
  if (words < 2) return nullptr;
  const uint32_t count = data[0], materialCount = data[1];
  if (count < 2 || materialCount == 0 || materialCount > HEIGHT_FIELD_HOLE || words != dataWords(count, materialCount))
    return nullptr;
  // The terrain's materials, then the hole's, last: a quad's rank names one.
  PhysicsMaterialList materials;
  for (uint32_t m = 0; m < materialCount; ++m)
    materials.push_back(new TerrainMaterial(f32(data + 2 + 2 * m), f32(data + 3 + 2 * m), false));
  materials.push_back(new TerrainMaterial(0, 0, true));
  const uint32_t *heights = data + 2 + 2 * materialCount, *quads = heights + count * count;
  std::vector<float> samples(size_t(count) * count);
  for (size_t k = 0; k < samples.size(); ++k) samples[k] = f32(heights + k);
  // A rank past the materials is the last of them, never the hole.
  std::vector<uint8_t> ranks(size_t(count - 1) * (count - 1));
  for (size_t k = 0; k < ranks.size(); ++k)
    ranks[k] = uint8_t(quads[k] == HEIGHT_FIELD_HOLE ? materialCount : std::min(quads[k], materialCount - 1));
  return madeField(samples.data(), count, scale, ranks.data(), materials);
}

bool heightFieldCommand(const uint32_t *w) {
  World &world = trillion::world();
  RMat44 frame;
  HeightFieldShape *field = w[1] < world.slots.size() ? heightFieldOf(world.slots[w[1]], frame) : nullptr;
  if (field == nullptr) return (world.error = BAD_COMMAND, false);
  const Slot &slot = world.slots[w[1]];
  const Written written{w[3], w[4], w[5], w[6], w + HEIGHT_FIELD_WORDS};
  const bool heights = w[2] == HEIGHT_FIELD_HEIGHTS;
  const uint32_t side = heights ? slot.fieldSamples : slot.fieldSamples - 1;
  if (written.width == 0 || written.depth == 0 || written.width > side || written.depth > side ||
      written.x > side - written.width || written.z > side - written.depth)
    return (world.error = BAD_COMMAND, false);
  // The bodies over the ground the write changes, gathered before it: lifted or woken after it.
  const std::vector<Over> &over = overGround(*field, frame, slot, written, heights);
  BodyInterface &bodies = world.system->GetBodyInterfaceNoLock();
  if (heights) {
    if (!writeField(*field, slot.id, slot, written)) return (world.error = BAD_COMMAND, false);
  } else {
    const Vec3 centre = field->GetCenterOfMass();
    if (!writeMaterials(*field, written)) return (world.error = BAD_COMMAND, false);
    bodies.NotifyShapeChanged(slot.id, centre, false, EActivation::DontActivate);
  }
  // The contacts on the old ground are measured again.
  bodies.InvalidateContactCache(slot.id);
  settleOver(frame, over);
  return true;
}

bool isHole(const Body &body, const SubShapeID &id) {
  const TerrainMaterial *material = terrainMaterialOf(body, id);
  return material != nullptr && material->hole;
}

bool holeAt(const BodyID &body, const SubShapeID &id) {
  BodyLockRead lock(world().system->GetBodyLockInterfaceNoLock(), body);
  return lock.Succeeded() && isHole(lock.GetBody(), id);
}

ValidateResult validateTerrain(const Body &a, const SubShapeID &sa, const Body &b, const SubShapeID &sb) {
  const bool fieldA = a.GetShape()->GetSubType() == EShapeSubType::HeightField,
             fieldB = b.GetShape()->GetSubType() == EShapeSubType::HeightField;
  if (!fieldA && !fieldB) return ValidateResult::AcceptAllContactsForThisBodyPair;
  return isHole(a, sa) || isHole(b, sb) ? ValidateResult::RejectContact : ValidateResult::AcceptContact;
}

float frictionAt(const Body &body, const SubShapeID &id) {
  const TerrainMaterial *material = terrainMaterialOf(body, id);
  return material != nullptr && !std::isnan(material->friction) ? material->friction : body.GetFriction();
}

float restitutionAt(const Body &body, const SubShapeID &id) {
  const TerrainMaterial *material = terrainMaterialOf(body, id);
  return material != nullptr && !std::isnan(material->restitution) ? material->restitution
                                                                    : body.GetRestitution();
}

bool castRayPastHoles(const NarrowPhaseQuery &query, const RRayCast &ray, RayCastResult &hit,
                      const ObjectLayerFilter &blocks, const BodyFilter &ignored) {
  // The closest hit that is no hole: a hole's is passed through, as the reference's hole material.
  class PastHoles final : public CastRayCollector {
  public:
    void AddHit(const RayCastResult &result) override {
      if (result.mFraction >= closest.mFraction || holeAt(result.mBodyID, result.mSubShapeID2)) return;
      closest = result;
      found = true;
      UpdateEarlyOutFraction(result.mFraction);
    }
    RayCastResult closest;
    bool found = false;
  } collector;
  collector.closest.mFraction = hit.mFraction;
  // Both faces of a mesh's or a field's triangles, as Jolt's closest-hit ray meets them; a convex
  // shape solid, met where the ray enters it.
  RayCastSettings settings;
  settings.mBackFaceModeTriangles = EBackFaceMode::CollideWithBackFaces;
  query.CastRay(ray, settings, collector, {}, blocks, ignored);
  if (collector.found) hit = collector.closest;
  return collector.found;
}

}  // namespace trillion

extern "C" {

/// Height fields a write made again since the module started: the tests' diagnostic.
uint32_t jolt_field_remakes() { return trillion::fieldRemakes; }

}  // extern "C"
