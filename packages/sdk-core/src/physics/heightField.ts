import { ceilDiv } from '../../../math/src/scalar/integers.ts'
import { EngineError } from '../contracts/cache.ts'
import type { XYZLike } from '../world/math/likes.ts'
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

/** `field` checked: static, a whole sample count of 2 and up, arrays of its sizes, at most 255
 *  materials, a positive scale (`s`) and quad. */
function check(field: PhysicsHeightField, s: XYZLike, type: PhysicsType, name: string) {
  const count = field.sampleCount,
    materials = field.materials?.length ?? 1
  if (type !== 'static') throw refusal(name, 'is static: it never moves', { type })
  if (!(Number.isInteger(count) && count >= 2))
    throw refusal(name, 'has a whole sample count of 2 and up', { sampleCount: count })
  if (field.heights.length !== count * count)
    throw refusal(name, 'has sampleCount² heights', { heights: field.heights.length })
  if (field.quadMaterials && field.quadMaterials.length !== (count - 1) ** 2)
    throw refusal(name, 'has (sampleCount − 1)² quad materials', {
      quadMaterials: field.quadMaterials.length,
    })
  if (!(materials >= 1 && materials < HEIGHT_FIELD_HOLE))
    throw refusal(name, `has 1 to ${HEIGHT_FIELD_HOLE - 1} materials`, { materials })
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
