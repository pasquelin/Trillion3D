import { CommandWriter } from '../../../sdk-core/src/physics/commands.ts'
import type {
  HeightFieldRegion,
  HeightFieldWritten,
} from '../../../sdk-core/src/physics/heightFieldRegion.ts'
import { ASLEEP_BIT, BODY_INDEX, MOTION, POSE_WORDS } from '../../../sdk-core/src/physics/layout.ts'
import { PHYSICS_STEP, type PhysicsHeightField } from '../../../sdk-core/src/physics/options.ts'
import { resolveShape, type ResolvedShape } from '../../../sdk-core/src/physics/shape.ts'
import { Geometry } from '../../../sdk-core/src/world/geometry/geometry.ts'
import { hitCoordinate, startModule } from './module.fixture.ts'
import { body, id } from './records.fixture.ts'

/** A height field of `count` samples a side, 1 m apart, each of `height(i, j)`; each quad of the
 *  body's own material, or of the rank `rank(i, j)` names: 0 that material, `HEIGHT_FIELD_HOLE` a
 *  hole. */
export function fieldOf(
  count: number,
  height: (i: number, j: number) => number,
  rank?: (i: number, j: number) => number,
): PhysicsHeightField {
  const heights = new Float32Array(count * count),
    quads = count - 1
  for (let j = 0; j < count; j++)
    for (let i = 0; i < count; i++) heights[j * count + i] = height(i, j)
  const quadMaterials = rank
    ? Uint8Array.from({ length: quads * quads }, (_, q) => rank(q % quads, Math.floor(q / quads)))
    : undefined
  return { type: 'heightField', sampleCount: count, quad: 1, heights, quadMaterials }
}

/** Sets `field`'s heights over `region` to `height(i, j)` of each sample, `i, j` in the field. */
export function shape(
  field: PhysicsHeightField,
  region: HeightFieldRegion,
  height: (i: number, j: number) => number,
) {
  const heights = field.heights as Float32Array
  for (let j = region.z; j < region.z + region.depth; j++)
    for (let i = region.x; i < region.x + region.width; i++)
      heights[j * field.sampleCount + i] = height(i, j)
}

/**
 * The committed module, gravity on, whose slot 0 is a static height field body of `field` (its
 * ADD's data words `data`) with its sample `(0, 0)` at `corner`: dynamic cubes added by slot, the
 * field's arrays written by region as a session sends them, each body's last pose kept.
 */
export async function fieldModule(
  field: PhysicsHeightField,
  corner: readonly number[] = [0, 0, 0],
  data: ResolvedShape = resolveShape(new Geometry(), { x: 1, y: 1, z: 1 }, 'static', field),
) {
  const jolt = await startModule()
  const writer = new CommandWriter()
  writer.gravity([0, -9.81, 0])
  writer.add({
    ...body(id(0), MOTION.static, 0, 0),
    position: [...corner],
    shape: data.shape,
    size: data.size,
    indices: data.indices,
  })
  const poses = new Map<number, number[]>()
  return {
    jolt,
    writer,
    /** A dynamic cube `size` metres a side in slot `slot`, its centre at `at`. */
    cube(slot: number, at: readonly number[], size = 1) {
      writer.add({ ...body(id(slot), MOTION.dynamic, at[1], size / 2), position: [...at] })
    },
    /** Steps `steps` fixed steps, each sending what was written since the last. */
    run(steps: number) {
      for (let s = 0; s < steps; s++) {
        const count = jolt.step(writer.length ? writer.take() : null, PHYSICS_STEP)
        const words = jolt.poses(count),
          floats = new Float32Array(words.buffer, words.byteOffset, words.length)
        for (let r = 0; r < count; r++) {
          const at = r * POSE_WORDS
          poses.set(words[at] & ~ASLEEP_BIT & BODY_INDEX, [...floats.subarray(at + 1, at + 4)])
        }
      }
    },
    /** Slot `slot`'s centre after the last step that sent its pose. */
    at: (slot: number) => poses.get(slot)!,
    /** Sends `region` of the field's heights or quad ranks again, as they hold now. */
    write(what: HeightFieldWritten, region: HeightFieldRegion) {
      const heights = what === 'heights'
      const source = heights ? field.heights : field.quadMaterials,
        side = heights ? field.sampleCount : field.sampleCount - 1
      writer.heightFieldWrite(0, what, region, source, side)
    },
    /** The height of the ground a ray straight down meets at `x, z`; NaN for none. */
    down: (x: number, z: number) => hitCoordinate(jolt, [x, 500, z], [0, -1000, 0]),
  }
}
