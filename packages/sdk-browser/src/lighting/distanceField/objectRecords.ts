import { writeSplitDouble } from '../../../../math/src/float/splitDouble.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { normalMatrix3 } from '../../../../math/src/matrix/matrix3.ts'
import { BOX_VALUES, boxTransform } from '../../../../math/src/geometry/box.ts'
import { DISTANCE_FIELD_UNITS_PER_METRE as CM } from '../../../../sdk-core/src/contracts/distanceFieldAbi.ts'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { OBJECT_BOUNDS_STRIDE, OBJECT_DATA_STRIDE, UNIQUE_BRICK, surfaceShareOf } from './layout.ts'
import { halfExtent } from './objectBoxes.ts'
import { rowFadeGroup, type PlacementOf } from '../../placement/rows/rows.ts'

/**
 * A PLACEMENT OF A MESH THAT HAS A DISTANCE FIELD, as the GPU's two records of it: its bounds — its
 * centre as a pair of floats, the radius of its sphere, the half-extent of its box and its flags —
 * and its data — the transform to and from the volume of its mesh, the volume's extent, the scale
 * from the volume to the world on each axis, its draw distances, its row and its mesh's asset
 * (`layout.ts`, read by `meshFieldWgsl.ts`).
 *
 * The scene is in the field's unit, the centimetre; a placement's world matrix is in metres, 16
 * numbers by column. The volume of a mesh is its box about its centre, scaled so that its largest
 * half-extent is 1. The transforms are written relative to the high part of the placement's
 * centre (the centre of its world box), so that a float holds them whatever the placement's
 * distance from the origin; the low part completes the centre.
 */

/** The 32-bit words of a record buffer, as floats and as unsigned integers. */
export interface RecordWords {
  readonly f32: Float32Array
  readonly u32: Uint32Array
}

/** A record buffer's two views of one memory. */
export function recordWords(buffer: ArrayBuffer): RecordWords {
  return { f32: new Float32Array(buffer), u32: new Uint32Array(buffer) }
}

/** What a placement's records are made of. */
export interface ObjectSource {
  /** The world matrix of the placement, metres, by column. */
  readonly world: ArrayLike<number>
  readonly field: MeshField
  /** The mesh's asset, in the scene's table. */
  readonly asset: number
  /** The placement's rank among the roots of the cut, for the passes that name a placement. */
  readonly instance: number
  readonly flags: number
  /** The nearest and the farthest distance it is drawn at, metres, and whether it is one instance of
   *  an instanced mesh (`perInstance`); none draws it everywhere. */
  readonly drawDistance?: {
    readonly min: number
    readonly max: number
    readonly perInstance?: boolean
  }
  /** The view distance's scale those distances are taken at (`viewDistanceFactor`), as the cut takes
   * them; 1 where none. */
  readonly drawScale?: number
  /** Whether an instance's distances cull it (`cutDrawDistanceCulling`), as the cut, the scene trace's
   *  cull and the casters read the switch; an object of its own is culled by its own whatever it
   *  says. On where none. */
  readonly instanceDrawDistances?: boolean
  /** The point a copy of a model's instances that fades is culled at by its draw distance — its whole
   *  copy's centre, in the world, metres — as the cut culls it (`copyCullWgsl.ts`); none for any
   *  other placement. Its bounds are centred there and grown to hold its mesh's, so that the passes
   *  that list the meshes for a view by their distance (`objectCullWgsl.ts`'s `dfCullDrawn`) take
   *  every mesh of the copy at one point, and their other tests stay conservative. */
  readonly cullCentre?: ArrayLike<number>
}

const columnLength = (m: ArrayLike<number>, column: number) =>
  length3(m[column * 4], m[column * 4 + 1], m[column * 4 + 2])

/** The smallest scale of a world matrix's axes: a placement under 0.0001 is left out. */
export const minimumAxisScale = (m: ArrayLike<number>) =>
  Math.min(columnLength(m, 0), columnLength(m, 1), columnLength(m, 2))

// What one record is worked out in: a frame writes one for each placement that moved. Each is filled
// and read within one call, and nothing below calls back into this file.
const fieldBox = new Float64Array(BOX_VALUES)
const worldBox = new Float64Array(BOX_VALUES)
/** The world's linear part in centimetres, by columns of four as `normalMatrix3` reads it. */
const linear = new Float64Array(12)
/** The transpose of its inverse, as `normalMatrix3` writes it: the inverse's rows, one after the other. */
const inverseRows = new Float64Array(9)
/** The placement's origin relative to `high`. */
const relative = new Float64Array(3)
/** The centre of the mesh's box. */
const volumeCentre = new Float64Array(3)
/** The half-extent of the mesh's box. */
const half = new Float64Array(3)
/** The half-extent of its volume. */
const extent = new Float64Array(3)

/** The world box of the placement in centimetres, six numbers (`min` then `max`) written into
 *  `out`: its mesh's box carried by its world. */
export function objectWorldBox(out: Float64Array, world: ArrayLike<number>, field: MeshField) {
  const { min, max } = field
  for (let k = 0; k < 3; k++) {
    fieldBox[k] = min[k]
    fieldBox[3 + k] = max[k]
  }
  boxTransform(out, 0, fieldBox, 0, world)
  for (let k = 0; k < 6; k++) out[k] *= CM
  return out
}

/** `box` (centimetres) made the box of centre `centre` (metres) that holds it: each axis grown to the
 *  farther of its two ends from that centre. */
function centreOn(box: Float64Array, centre: ArrayLike<number>) {
  for (let k = 0; k < 3; k++) {
    const at = centre[k] * CM,
      reach = Math.max(at - box[k], box[3 + k] - at)
    box[k] = at - reach
    box[3 + k] = at + reach
  }
}

/** The radius the bounds hold for a placement of world box `box`, as the GPU reads it, or more: a copy that fades, whose bounds
 *  are grown about another centre (`ObjectSource.cullCentre`), is taken as larger than any. */
export const placedRadius = (box: Float64Array, placement: PlacementOf | undefined) =>
  rowFadeGroup(placement)
    ? Infinity
    : Math.fround(length3(halfExtent(box, 0), halfExtent(box, 1), halfExtent(box, 2)))

/** Its bounds at word `b`: the centre of its world box as a pair of floats, the high part first, the
 *  radius of its sphere, the half-extent of its box, its flags; for a copy that fades, centred on
 *  the point it is culled at, the box grown about it to hold the world box (`ObjectSource.cullCentre`). */
function writeBounds(bounds: RecordWords, b: number, source: ObjectSource) {
  const { f32 } = bounds
  const box = objectWorldBox(worldBox, source.world, source.field)
  if (source.cullCentre) centreOn(box, source.cullCentre)
  for (let k = 0; k < 3; k++) {
    writeSplitDouble(f32, b + k, b + 4 + k, 0.5 * (box[k] + box[3 + k]))
  }
  const x = halfExtent(box, 0)
  const y = halfExtent(box, 1)
  const z = halfExtent(box, 2)
  f32[b + 7] = length3(x, y, z)
  f32[b + 8] = x
  f32[b + 9] = y
  f32[b + 10] = z
  bounds.u32[b + 11] = source.flags
}

/** `linear`, `relative` and `inverseRows` of the world `world`, the transforms being relative to the
 *  high part `high` holds from word `at`. */
function takeWorld(world: ArrayLike<number>, high: Float32Array, at: number) {
  for (let c = 0; c < 3; c++) {
    for (let r = 0; r < 3; r++) linear[c * 4 + r] = world[c * 4 + r] * CM
    relative[c] = world[12 + c] * CM - high[at + c]
  }
  normalMatrix3(inverseRows, linear)
}

/** The transforms from word `d`: the world to the volume at `d + 4` and the volume to the world at
 *  `d + 24`, three rows of four each, then the scale on each volume axis. `extent` is left holding
 *  the volume's extent. */
function writeTransforms(f32: Float32Array, d: number, { min, max }: MeshField) {
  for (let k = 0; k < 3; k++) {
    volumeCentre[k] = 0.5 * (min[k] + max[k])
    half[k] = 0.5 * (max[k] - min[k])
  }
  const toVolume = 1 / Math.max(half[0], half[1], half[2])
  const minus = -toVolume
  for (let k = 0; k < 3; k++) extent[k] = half[k] * toVolume
  const rx = relative[0]
  const ry = relative[1]
  const rz = relative[2]
  const cx = volumeCentre[0]
  const cy = volumeCentre[1]
  const cz = volumeCentre[2]
  for (let row = 0; row < 3; row++) {
    const x = inverseRows[row * 3]
    const y = inverseRows[row * 3 + 1]
    const z = inverseRows[row * 3 + 2]
    const shift = x * rx + y * ry + z * rz
    const to = d + 4 + row * 4
    f32[to] = toVolume * x
    f32[to + 1] = toVolume * y
    f32[to + 2] = toVolume * z
    f32[to + 3] = minus * (shift + volumeCentre[row])
    const a = linear[row]
    const b = linear[4 + row]
    const c = linear[8 + row]
    const from = d + 24 + row * 4
    f32[from] = a / toVolume
    f32[from + 1] = b / toVolume
    f32[from + 2] = c / toVolume
    f32[from + 3] = a * cx + b * cy + c * cz + relative[row]
    f32[d + 36 + row] = columnLength(linear, row) / toVolume
  }
}

/** The volume's extent at word `at`, then how far a surface is expanded when a distance is taken: a
 *  share of the finest mip's voxel. */
function writeExtent(f32: Float32Array, at: number, field: MeshField, expand: number) {
  const bricks = field.mips[0].indirectionSize
  const share = surfaceShareOf(expand)
  const size = length3(
    (share * extent[0]) / (bricks[0] * UNIQUE_BRICK),
    (share * extent[1]) / (bricks[1] * UNIQUE_BRICK),
    (share * extent[2]) / (bricks[2] * UNIQUE_BRICK),
  )
  for (let k = 0; k < 3; k++) f32[at + k] = extent[k]
  f32[at + 3] = field.mostlyTwoSided ? -size : size
}

/**
 * Writes placement `index`'s records: its bounds into `bounds`, its data into `data`.
 * `surfaceBiasExpand` is the share of a voxel the surface is expanded by.
 */
export function writeObjectRecord(
  bounds: RecordWords,
  data: RecordWords,
  index: number,
  source: ObjectSource,
  surfaceBiasExpand: number,
) {
  const { field } = source
  const { f32 } = data
  const d = index * OBJECT_DATA_STRIDE * 4
  const b = index * OBJECT_BOUNDS_STRIDE * 4
  writeBounds(bounds, b, source)
  takeWorld(source.world, bounds.f32, b)
  writeTransforms(f32, d, field)
  for (let k = 0; k < 3; k++) f32[d + k] = bounds.f32[b + k]
  writeExtent(f32, d + 16, field, surfaceBiasExpand)
  // An instance's distances cull it only while the host keeps their cull on, as the cut's.
  const draw =
    source.drawDistance?.perInstance && source.instanceDrawDistances === false
      ? undefined
      : source.drawDistance
  // At the view distance's scale, as the cut takes them.
  const scale = CM * (source.drawScale ?? 1)
  f32[d + 20] = draw ? (draw.min * scale) ** 2 : 0
  // A distance with no farthest end (`max` 0: the nearest alone) culls nothing far.
  f32[d + 21] = draw && draw.max > 0 ? (draw.max * scale) ** 2 : Infinity
  f32[d + 22] = 0
  data.u32[d + 23] = source.instance
  data.u32[d + 39] = source.asset
}
