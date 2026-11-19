import { ceilDiv } from '../../../math/src/scalar/integers.ts'
import { isShare } from '../../../math/src/scalar/reals.ts'
import { EngineError } from '../contracts/cache.ts'
import type { XYZLike } from '../world/math/likes.ts'
import { isFieldHeight, isQuadRank, quadMaterialCount } from './heightFieldRegion.ts'
import { HEIGHT_FIELD_HOLE, SHAPE } from './layout.ts'
import { TRIANGLE_BYTES, type PhysicsHeightField, type PhysicsType } from './options.ts'
import type { ResolvedShape } from './shape.ts'

/** Bytes Jolt's compressed field holds at most for a sample — its height, its share of its block's
 *  range — and for a quad — its material and its edges. */
const SAMPLE_BYTES = 4,
  QUAD_BYTES = 1

/** Words of a height field's ADD data for `count` samples a side and `materials` materials
 *  (`SHAPE.heightField`; `terrain.cpp`'s `dataWords`). */
const heightFieldWords = (count: number, materials: number) =>
  2 + 2 * materials + count * count + (count - 1) * (count - 1)

/** The refusal of the height field of mesh `name`, which `wanted` says what it should be. */
function refusal(name: string, wanted: string, details: Record<string, unknown>) {
  return new EngineError('PHYSICS_FAILED', `The height field of "${name}" ${wanted}.`, {
    name,
    ...details,
  })
}

/** The first index of `values` that `fails`; -1 for none. */
function firstFailing(values: ArrayLike<number>, fails: (value: number) => boolean) {
  for (let k = 0; k < values.length; k++) if (fails(values[k])) return k
  return -1
}

/** `field`'s samples checked: a whole count of 3 and up a side (Jolt's two blocks of 2 at least),
 *  sampleCount² heights, each finite. */
function checkSamples(field: PhysicsHeightField, name: string) {
  const count = field.sampleCount
  if (!(Number.isInteger(count) && count >= 3))
    throw refusal(name, 'has a whole sample count of 3 and up', { sampleCount: count })
  if (field.heights.length !== count * count)
    throw refusal(name, 'has sampleCount² heights', { heights: field.heights.length })
  const height = firstFailing(field.heights, (h) => !isFieldHeight(h))
  if (height >= 0)
    throw refusal(name, 'has finite heights', { at: height, height: field.heights[height] })
}

/** `field`'s materials checked: (sampleCount − 1)² quad ranks when given, at most 254 materials,
 *  each one's rubber and print given within 0 to 1, each quad's rank one of them or the hole. */
function checkMaterials(field: PhysicsHeightField, name: string) {
  const materials = quadMaterialCount(field),
    ranks = field.quadMaterials
  if (ranks && ranks.length !== (field.sampleCount - 1) ** 2)
    throw refusal(name, 'has (sampleCount − 1)² quad materials', { quadMaterials: ranks.length })
  if (!(materials >= 1 && materials < HEIGHT_FIELD_HOLE))
    throw refusal(name, `has 1 to ${HEIGHT_FIELD_HOLE - 1} materials`, { materials })
  const shares = field.materials ?? []
  const unshared = shares.findIndex(
    ({ rubber, print }) =>
      (rubber !== undefined && !isShare(rubber)) || (print !== undefined && !isShare(print)),
  )
  if (unshared >= 0)
    throw refusal(name, 'has the rubber and the print of each material within 0 to 1', {
      at: unshared,
      material: shares[unshared],
    })
  const rank = firstFailing(ranks ?? [], (r) => !isQuadRank(r, materials))
  if (rank >= 0)
    throw refusal(name, `has quad ranks of its ${materials} materials or the hole`, {
      at: rank,
      rank: ranks?.[rank],
    })
}

/** `field` checked: static, its samples (`checkSamples`) and materials (`checkMaterials`), a
 *  positive scale (`s`) and quad. */
function check(field: PhysicsHeightField, s: XYZLike, type: PhysicsType, name: string) {
  if (type !== 'static') throw refusal(name, 'is static: it never moves', { type })
  checkSamples(field, name)
  checkMaterials(field, name)
  if (!(field.quad > 0 && s.x > 0 && s.y > 0 && s.z > 0))
    throw refusal(name, 'has a positive quad and scale', { quad: field.quad, scale: s })
}

/**
 * A height field ready for the ADD command (`SHAPE.heightField`): its scale the quad's along x and
 * z, the object's along y; its data words its sample count, its materials (a friction and a
 * restitution each, NaN for the body's own) and its heights' and quad ranks' words. It counts
 * against the static collision (`TRIANGLE_BYTES` a triangle) what Jolt's compressed field holds at
 * most (`SAMPLE_BYTES`, `QUAD_BYTES`). Refuses a body that moves, and sizes that disagree.
 */
export function heightFieldShape(
  field: PhysicsHeightField,
  s: XYZLike,
  type: PhysicsType,
  name: string,
): ResolvedShape {
  check(field, s, type, name)
  const count = field.sampleCount,
    materials = field.materials ?? [{}],
    quads = (count - 1) ** 2
  const data = new Uint32Array(heightFieldWords(count, materials.length))
  const floats = new Float32Array(data.buffer)
  data[0] = count
  data[1] = materials.length
  for (let m = 0; m < materials.length; m++) {
    floats[2 + 2 * m] = materials[m].friction ?? NaN
    floats[3 + 2 * m] = materials[m].restitution ?? NaN
  }
  const heightsAt = 2 + 2 * materials.length,
    ranksAt = heightsAt + count * count
  for (let k = 0; k < count * count; k++) floats[heightsAt + k] = field.heights[k]
  const ranks = field.quadMaterials
  if (ranks) for (let k = 0; k < quads; k++) data[ranksAt + k] = ranks[k]
  return {
    shape: SHAPE.heightField,
    size: [field.quad * s.x, s.y, field.quad * s.z],
    indices: data,
    triangles: ceilDiv(SAMPLE_BYTES * count * count + QUAD_BYTES * quads, TRIANGLE_BYTES),
  }
}
