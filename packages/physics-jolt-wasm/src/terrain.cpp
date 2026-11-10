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

/// Metres a sample may stand from the page's height (before the body's scale), whatever its
/// block's span: a centimetre's tenth.
constexpr float HEIGHT_ERROR = 0.001f;

/// Words of an ADD's height field data for `count` samples a side and `materials` materials.
uint32_t dataWords(uint32_t count, uint32_t materials) {
  return 2 + 2 * materials + count * count + (count - 1) * (count - 1);
}

/// A height field of `count` samples a side (`samples`, the page's metres before `scale`), each
/// quad of `materials[ranks[q]]`: Jolt quantizes its heights over their own range, each block's
/// bits enough for `HEIGHT_ERROR`; null for a field Jolt refuses.
RefConst<Shape> madeField(const float *samples, uint32_t count, Vec3 scale, const uint8_t *ranks,
                          const PhysicsMaterialList &materials) {
  HeightFieldShapeSettings settings(samples, Vec3::sZero(), scale, count, ranks, materials);
  settings.mBitsPerSample = settings.CalculateBitsPerSampleForError(HEIGHT_ERROR);
  ShapeSettings::ShapeResult result = settings.Create();
  return result.HasError() ? nullptr : result.Get();
}

/// The height field of the module's slot `index`, held mutable: each body's shape is its own.
HeightFieldShape *heightFieldOf(uint32_t index, BodyID &id) {
  World &w = world();
  if (index >= w.slots.size() || !w.slots[index].used || w.slots[index].fieldSamples < 2) return nullptr;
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

/// A region's place in a field and the page's heights written there, `width` × `depth` row by row
/// along x, before the body's scale (`HEIGHT_FIELD_WRITE`).
struct Written {
  uint32_t x, z, width, depth;
  const uint32_t *values;
  /// The height written at `(i, j)` of the region, taken by `scaleY` (Jolt's heights are in the
  /// shape's frame, its scale applied); no collision stays none.
  float at(uint32_t i, uint32_t j, float scaleY) const {
    float h = f32(values + size_t(j) * width + i);
    return h == HeightFieldShapeConstants::cNoCollisionValue ? h : h * scaleY;
  }
};

/// `written` over the samples of `field`, in place: the whole blocks around it read first, so what
/// lies outside is kept, then read back. Whether each sample holds its height within the field's
/// error — its 16-bit range reaches it and its block's bits resolve it —: Jolt clamps a height
/// past the range the field was made over and quantizes to the bits its first heights asked.
bool writeHeights(HeightFieldShape &field, const Written &written, float scaleY) {
  const uint32_t block = field.GetBlockSize(), count = field.GetSampleCount();
  uint32_t bx, bz, bw, bd;
  widen(block, count, written.x, written.width, bx, bw);
  widen(block, count, written.z, written.depth, bz, bd);
  std::vector<float> heights(size_t(bw) * bd);
  field.GetHeights(bx, bz, bw, bd, heights.data(), intptr_t(bw));
  auto own = [&](uint32_t i, uint32_t j) -> float & {
    return heights[size_t(written.z + j - bz) * bw + (written.x + i - bx)];
  };
  for (uint32_t j = 0; j < written.depth; ++j)
    for (uint32_t i = 0; i < written.width; ++i) own(i, j) = written.at(i, j, scaleY);
  field.SetHeights(bx, bz, bw, bd, heights.data(), intptr_t(bw), *world().temp);
  field.GetHeights(bx, bz, bw, bd, heights.data(), intptr_t(bw));
  const float step = (field.GetMaxHeightValue() - field.GetMinHeightValue()) / HeightFieldShapeConstants::cMaxHeightValue16;
  const float error = HEIGHT_ERROR * scaleY + step;
  for (uint32_t j = 0; j < written.depth; ++j)
    for (uint32_t i = 0; i < written.width; ++i) {
      const float want = written.at(i, j, scaleY), got = own(i, j);
      const bool none = want == HeightFieldShapeConstants::cNoCollisionValue;
      if (none != (got == HeightFieldShapeConstants::cNoCollisionValue) || (!none && std::abs(got - want) > error))
        return false;
    }
  return true;
}

/// `field` (of slot `slot`) made again from its samples now, `written` over them: its range and
/// its blocks' bits those of its heights now, its frame and quads' materials kept.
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

/// `written` into the height field `field` of body `id` (slot `slot`): in place where the field
/// holds the heights, else made again over them; the bodies the raised ground would bury lifted
/// onto it (`liftBuried`). False for a field Jolt refuses.
bool writeField(HeightFieldShape &field, BodyID id, const Slot &slot, const Written &written) {
  const float scaleY = slot.fieldScale.y;
  float top = -FLT_MAX;
  for (uint32_t j = 0; j < written.depth; ++j)
    for (uint32_t i = 0; i < written.width; ++i) {
      const float h = written.at(i, j, scaleY);
      if (h != HeightFieldShapeConstants::cNoCollisionValue) top = std::max(top, h);
    }
  const std::vector<Buried> over =
      top > -FLT_MAX ? overGround(slot, written.x, written.z, written.width, written.depth, top) : std::vector<Buried>();
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  const Vec3 centre = field.GetCenterOfMass();
  if (writeHeights(field, written, scaleY)) {
    bodies.NotifyShapeChanged(id, centre, false, EActivation::DontActivate);
  } else {
    // Past what the field holds: made again over its heights now, as an ADD of them would be.
    RefConst<Shape> remade = remadeField(field, slot, written);
    if (!remade) return false;
    bodies.SetShape(id, remade, false, EActivation::DontActivate);
  }
  liftBuried(slot, over);
  return true;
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
  return madeField(samples.data(), count, scale, ranks.data(), materials);
}

bool heightFieldCommand(const uint32_t *w) {
  BodyID id;
  HeightFieldShape *field = heightFieldOf(w[1], id);
  const Written written{w[3], w[4], w[5], w[6], w + HEIGHT_FIELD_WORDS};
  if (field == nullptr || written.width == 0 || written.depth == 0) return (world().error = BAD_COMMAND, false);
  const Slot &slot = world().slots[w[1]];
  const uint32_t what = w[2], quads = what == HEIGHT_FIELD_HEIGHTS ? slot.fieldSamples : slot.fieldSamples - 1;
  if (written.x + written.width > quads || written.z + written.depth > quads) return (world().error = BAD_COMMAND, false);
  BodyInterface &bodies = world().system->GetBodyInterfaceNoLock();
  if (what == HEIGHT_FIELD_HEIGHTS) {
    if (!writeField(*field, id, slot, written)) return (world().error = BAD_COMMAND, false);
  } else {
    const Vec3 centre = field->GetCenterOfMass();
    if (!writeMaterials(*field, written.x, written.z, written.width, written.depth, written.values))
      return (world().error = BAD_COMMAND, false);
    bodies.NotifyShapeChanged(id, centre, false, EActivation::DontActivate);
  }
  // The contacts on the old ground are measured again, and the bodies resting on it wake.
  bodies.InvalidateContactCache(id);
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
  // Both faces of a mesh's or a field's triangles, as Jolt's closest-hit ray meets them; a convex
  // shape solid, met where the ray enters it.
  RayCastSettings settings;
  settings.mBackFaceModeTriangles = EBackFaceMode::CollideWithBackFaces;
  query.CastRay(ray, settings, collector, {}, blocks, ignored);
  if (collector.found) hit = collector.closest;
  return collector.found;
}

}  // namespace trillion
