// A terrain's static height field bodies: a Jolt `HeightFieldShape` per component, its quads of
// the materials its layers give them, a hole quad of a material no contact nor ray meets (the
// reference's `LandscapeHolePhysicalMaterial`), written again by region in place. Word layouts:
// `packages/sdk-core/src/physics/layout.ts` (`SHAPE.heightField`, `HEIGHT_FIELD_WORDS`).
#include "terrain.h"

#include "binding.h"
#include "layout.h"
#include "words.h"

#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Collision/CastResult.h>
#include <Jolt/Physics/Collision/CollisionCollectorImpl.h>
#include <Jolt/Physics/Collision/PhysicsMaterial.h>
#include <Jolt/Physics/Collision/Shape/HeightFieldShape.h>
#include <Jolt/Physics/Collision/TransformedShape.h>
#include <Jolt/Physics/PhysicsSystem.h>

#include <algorithm>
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

/// Words of an ADD's height field data for `count` samples a side and `materials` materials.
uint32_t dataWords(uint32_t count, uint32_t materials) {
  return 2 + 2 * materials + count * count + (count - 1) * (count - 1);
}

/// The height field of the module's slot `index`, held mutable: each body's shape is its own.
HeightFieldShape *heightFieldOf(uint32_t index, BodyID &id) {
  World &w = world();
  if (index >= w.slots.size() || !w.slots[index].used || w.slots[index].soft) return nullptr;
  id = w.slots[index].id;
  BodyLockRead lock(w.system->GetBodyLockInterfaceNoLock(), id);
  if (!lock.Succeeded()) return nullptr;
  const Shape *shape = lock.GetBody().GetShape();
  if (shape->GetSubType() != EShapeSubType::HeightField) return nullptr;
  return const_cast<HeightFieldShape *>(static_cast<const HeightFieldShape *>(shape));
}

/// The blocks around `[from, from + size)` of a field of `count` samples (`block` a side), widened
/// to whole blocks within it.
void widen(uint32_t block, uint32_t count, uint32_t from, uint32_t size, uint32_t &at, uint32_t &span) {
  at = from / block * block;
  span = std::min((from + size + block - 1) / block * block, count) - at;
}

/// Heights `values` (`width` × `depth`, row by row along x) written over the samples from
/// `(x, z)` of `field`: the whole blocks around them read first, so what lies outside is kept.
void writeHeights(HeightFieldShape &field, uint32_t x, uint32_t z, uint32_t width, uint32_t depth,
                  const uint32_t *values) {
  uint32_t bx, bz, bw, bd, block = field.GetBlockSize(), count = field.GetSampleCount();
  widen(block, count, x, width, bx, bw);
  widen(block, count, z, depth, bz, bd);
  std::vector<float> heights(size_t(bw) * bd);
  field.GetHeights(bx, bz, bw, bd, heights.data(), intptr_t(bw));
  for (uint32_t j = 0; j < depth; ++j)
    for (uint32_t i = 0; i < width; ++i)
      heights[size_t(z + j - bz) * bw + (x + i - bx)] = f32(values + size_t(j) * width + i);
  field.SetHeights(bx, bz, bw, bd, heights.data(), intptr_t(bw), *world().temp);
}

/// Quad material ranks `values` written over the quads from `(x, z)` of `field`, whose list of
/// materials ends with the hole's: `HEIGHT_FIELD_HOLE` is that last one.
bool writeMaterials(HeightFieldShape &field, uint32_t x, uint32_t z, uint32_t width, uint32_t depth,
                    const uint32_t *values) {
  const PhysicsMaterialList &materials = field.GetMaterialList();
  if (materials.empty()) return false;
  const uint32_t last = uint32_t(materials.size() - 1);
  std::vector<uint8_t> ranks(size_t(width) * depth);
  for (size_t k = 0; k < ranks.size(); ++k)
    ranks[k] = uint8_t(values[k] == HEIGHT_FIELD_HOLE ? last : std::min(values[k], last));
  return field.SetMaterials(x, z, width, depth, ranks.data(), intptr_t(width), nullptr, *world().temp);
}

}  // namespace

RefConst<Shape> heightFieldShape(const uint32_t *data, uint32_t words, Vec3 scale) {
  if (words < 2) return nullptr;
  const uint32_t count = data[0], materialCount = data[1];
  if (count < 2 || materialCount > HEIGHT_FIELD_HOLE || words != dataWords(count, materialCount))
    return nullptr;
  // The terrain's materials, then the hole's, last: a quad's rank names one.
  PhysicsMaterialList materials;
  for (uint32_t m = 0; m < materialCount; ++m)
    materials.push_back(new TerrainMaterial(f32(data + 2 + 2 * m), f32(data + 3 + 2 * m), false));
  materials.push_back(new TerrainMaterial(0, 0, true));
  const uint32_t *heights = data + 2 + 2 * materialCount, *quads = heights + count * count;
  std::vector<float> samples(size_t(count) * count);
  for (size_t k = 0; k < samples.size(); ++k) samples[k] = f32(heights + k);
  std::vector<uint8_t> ranks(size_t(count - 1) * (count - 1));
  for (size_t k = 0; k < ranks.size(); ++k)
    ranks[k] = uint8_t(quads[k] == HEIGHT_FIELD_HOLE ? materialCount : std::min(quads[k], materialCount));
  HeightFieldShapeSettings settings(samples.data(), Vec3::sZero(), scale, count, ranks.data(), materials);
  // A centimetre's tenth at most from the page's heights, whatever the block's span.
  settings.mBitsPerSample = settings.CalculateBitsPerSampleForError(0.001f);
  ShapeSettings::ShapeResult result = settings.Create();
  return result.HasError() ? nullptr : result.Get();
}

bool heightFieldCommand(const uint32_t *w) {
  BodyID id;
  HeightFieldShape *field = heightFieldOf(w[1], id);
  const uint32_t what = w[2], x = w[3], z = w[4], width = w[5], depth = w[6];
  const uint32_t *values = w + HEIGHT_FIELD_WORDS;
  if (field == nullptr || width == 0 || depth == 0) return (world().error = BAD_COMMAND, false);
  const uint32_t count = field->GetSampleCount(), quads = what == HEIGHT_FIELD_HEIGHTS ? count : count - 1;
  if (x + width > quads || z + depth > quads) return (world().error = BAD_COMMAND, false);
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  const Vec3 centre = field->GetCenterOfMass();
  if (what == HEIGHT_FIELD_HEIGHTS) writeHeights(*field, x, z, width, depth, values);
  else if (!writeMaterials(*field, x, z, width, depth, values)) return (world().error = BAD_COMMAND, false);
  bodies.NotifyShapeChanged(id, centre, false, EActivation::DontActivate);
  // The bodies resting on the field wake: the ground they sleep on may have moved.
  AABox box = bodies.GetTransformedShape(id).GetWorldSpaceBounds();
  box.ExpandBy(Vec3::sReplicate(1.0f));
  bodies.ActivateBodiesInAABox(box, {}, {});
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
  query.CastRay(ray, RayCastSettings(), collector, {}, blocks, ignored);
  if (collector.found) hit = collector.closest;
  return collector.found;
}

}  // namespace trillion
