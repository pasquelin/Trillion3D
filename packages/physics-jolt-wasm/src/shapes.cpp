// The shapes an ADD command builds: primitives (a cylinder may taper), shared by their
// dimensions, the hulls and triangle meshes its data carries, the cooked shapes it names
// (`restore.cpp`) and compounds of primitives (a hull-and-deck boat). Word layouts: `packages/sdk-core/src/physics/layout.ts`.
#include "binding.h"
#include "mesh.h"
#include "restore.h"
#include "terrain.h"
#include "words.h"

#include <Jolt/Physics/Collision/Shape/BoxShape.h>
#include <Jolt/Physics/Collision/Shape/CapsuleShape.h>
#include <Jolt/Physics/Collision/Shape/ConvexHullShape.h>
#include <Jolt/Physics/Collision/Shape/CylinderShape.h>
#include <Jolt/Physics/Collision/Shape/OffsetCenterOfMassShape.h>
#include <Jolt/Physics/Collision/Shape/SphereShape.h>
#include <Jolt/Physics/Collision/Shape/StaticCompoundShape.h>
#include <Jolt/Physics/Collision/Shape/TaperedCylinderShape.h>
#include <Jolt/Physics/PhysicsSettings.h>

#include <cmath>

using namespace JPH;

namespace trillion {

RefConst<Shape> capsuleShape(float half, float radius) {
  // Jolt takes a capsule's side for its contact face (`CapsuleShape::GetSupportingFace`) wherever
  // its two ends lie within `cCapsuleProjectionSlop` of each other along the contact normal: at an
  // angle θ off its axis, where 2·half·|cos θ| < slop. That face is its cylinder's line on the side
  // the contact comes from, which stands short of the capsule's true contact by radius·(1 − sin θ)
  // along the normal; once it touches, the contact is put there alone, and the capsule sinks as
  // deep, toppling over it towards its axis. Over the angles the face is taken, that error reaches
  // radius·(1 − √(1 − (slop / (2·half))²)) — the whole radius once 2·half ≤ slop. The sphere of its
  // radius about its centre, which Jolt meets at its true point, falls short of the capsule by
  // `half` at its ends alone: where the face errs by more, the capsule is that sphere — in every
  // respect: a body of it weighs its matter's density times that sphere's volume and displaces that
  // sphere's water (`roundVolume.cpp`), so it floats as it.
  half = std::max(half, 0.0f);
  const float share = half > 0 ? cCapsuleProjectionSlop / (2 * half) : 1.0f;
  if (radius * (1 - std::sqrt(std::max(0.0f, 1 - share * share))) <= half) return new CapsuleShape(half, radius);
  return new SphereShape(radius);
}

RefConst<Shape> primitiveOfKind(uint32_t kind, const uint32_t *extents) {
  // The shape is shared by its dimensions' bits.
  uint64_t key = 0;
  for (uint32_t v : {kind, extents[0], extents[1], extents[2]}) key = key * 0x100000001B3ull ^ v;
  auto &cache = world().primitives;
  if (auto found = cache.find(key); found != cache.end()) return found->second;
  const float a = f32(extents), b = f32(extents + 1), c = f32(extents + 2);
  RefConst<Shape> shape;
  if (kind == BOX) {
    float smallest = std::min(a, std::min(b, c));
    shape = new BoxShape(Vec3(a, b, c), std::min(cDefaultConvexRadius, smallest * 0.5f));
  } else if (kind == SPHERE) shape = new SphereShape(a);
  else if (kind == CAPSULE) shape = capsuleShape(a, b);
  // A cylinder whose bottom radius `c` is given and differs from its top's `b` tapers.
  else if (c > 0 && c != b) {
    float convex = std::min(cDefaultConvexRadius, std::min(a, std::min(b, c)) * 0.5f);
    ShapeSettings::ShapeResult result = TaperedCylinderShapeSettings(a, b, c, convex).Create();
    if (result.HasError()) return nullptr;
    shape = result.Get();
  }
  else shape = new CylinderShape(a, b, std::min(cDefaultConvexRadius, std::min(a, b) * 0.5f));
  cache.emplace(key, shape);
  return shape;
}

RefConst<Shape> queryPrimitive(uint32_t kind, const uint32_t *extents) {
  return primitiveOfKind(kind == 1 ? SPHERE : kind == 2 ? BOX : CAPSULE, extents);
}

void prunePrimitives() {
  auto &cache = world().primitives;
  for (auto at = cache.begin(); at != cache.end();)
    at = at->second->GetRefCount() == 1 ? cache.erase(at) : std::next(at);
}

namespace {

RefConst<Shape> meshShape(uint32_t kind, const uint32_t *data, uint32_t vertices, uint32_t indices) {
  if (kind == HULL) {
    Array<Vec3> points;
    points.reserve(vertices);
    for (uint32_t i = 0; i < vertices; ++i) points.push_back(vec3(data + i * 3));
    ShapeSettings::ShapeResult result = ConvexHullShapeSettings(points).Create();
    return result.HasError() ? nullptr : result.Get();
  }
  VertexList list;
  list.reserve(vertices);
  for (uint32_t i = 0; i < vertices; ++i) list.push_back(Float3(f32(data + i * 3), f32(data + i * 3 + 1), f32(data + i * 3 + 2)));
  const uint32_t *index = data + vertices * 3;
  IndexedTriangleList triangles;
  triangles.reserve(indices / 3);
  for (uint32_t i = 0; i + 2 < indices; i += 3) triangles.push_back(IndexedTriangle(index[i], index[i + 1], index[i + 2]));
  ShapeSettings::ShapeResult result = trillion::wholeMesh(list, triangles);
  return result.HasError() ? nullptr : result.Get();
}

/** A compound of primitive parts, `words` words of them; null when a part is not a primitive. */
RefConst<Shape> compoundShape(const uint32_t *data, uint32_t words) {
  StaticCompoundShapeSettings settings;
  for (const uint32_t *part = data; part + PART_WORDS <= data + words; part += PART_WORDS) {
    RefConst<Shape> shape = part[0] > CYLINDER ? nullptr : primitiveOfKind(part[0], part + 1);
    if (!shape) return nullptr;
    settings.AddShape(vec3(part + 4), quat(part + 7), shape);
  }
  ShapeSettings::ShapeResult result = settings.Create();
  return result.HasError() ? nullptr : result.Get();
}

}  // namespace

RefConst<Shape> shapeOf(const uint32_t *w) {
  uint32_t motion = w[2], kind = w[4], words = 0;
  if (kind <= CYLINDER || kind == COOKED) {
    // A cooked shape: its handle is its first data word, `a, b, c` its scale.
    const uint32_t *frame = massFrame(w, words);
    if (words == 0 && w[24] != (kind == COOKED)) return nullptr;
    RefConst<Shape> shape = kind == COOKED ? cookedShape(w[ADD_WORDS], vec3(w + 13))
                                           : primitiveOfKind(kind, w + 13);
    // Its mass frame names the centre of mass it turns about.
    if (!shape || !frame) return shape;
    return new OffsetCenterOfMassShape(shape, vec3(frame) - shape->GetCenterOfMass());
  }
  // A terrain's height field, static alone: its data words its samples and materials (`terrain.cpp`).
  if (kind == HEIGHT_FIELD) return motion == 0 ? heightFieldShape(w + ADD_WORDS, w[24], vec3(w + 13)) : nullptr;
  // A mesh has no volume: only a body that never moves by force may be one (the page refuses it).
  if (kind == TRIANGLES && motion == 2) return nullptr;
  // A compound's parts are its data words (indexCount counts them, vertexCount is 0).
  if (kind == COMPOUND) return compoundShape(w + ADD_WORDS, w[24]);
  return meshShape(kind, w + ADD_WORDS, w[23], w[24]);
}

const uint32_t *massFrame(const uint32_t *w, uint32_t &words) {
  uint32_t kind = w[4], cooked = kind == COOKED;
  words = (kind <= CYLINDER || cooked) && w[24] >= cooked ? w[24] - cooked : 0;
  if (words != 3 && words != 12) words = 0;
  return words ? w + ADD_WORDS + cooked : nullptr;
}

}  // namespace trillion
