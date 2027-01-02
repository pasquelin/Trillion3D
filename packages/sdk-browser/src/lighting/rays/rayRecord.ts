import { fieldLayout } from '../../gpu/core/fieldLayout.ts'
import { packDoubles } from '../../../../math/src/float/splitDouble.ts'

/**
 * THE RAY QUERY'S WORDS, one table each that the writer, the kernel (`rayQueryWgsl.ts`) and the
 * reader index (`fieldLayout`).
 *
 * A ray holds its origin as three doubles — a world position kept exact, as a placement's
 * translation is (`../../geometry/dag/worlds/worldOrigins.ts`), the eye every placement it meets is taken to
 * (`TRANSLATION_AT_EYE_WGSL`) —, the placements it may meet (`filterFirst`, the first of a sorted
 * list of ranks in the query's buffer, and `filterWord`, their count with `FILTER_INCLUDE`), its
 * unit direction, its reach, and how near a line it passes to meet it (`lineReach`, world units,
 * and `lineSlope` more per unit of its way: the cone a pointer's pixels open), and the view its
 * sprites face (`facing`: the view-projection of the camera it is cast through, taken to its
 * origin; zeros for none, and no sprite is met), in 128 bytes as WGSL aligns the struct. A hit is
 * 32 bytes: its flags, the placement, the page and the triangle met, the world normal of that triangle and the distance along the ray.
 */
export const RAY_RECORD = fieldLayout('RayRecord', [
  ['eyeXY', 'vec4u'],
  ['eyeZ', 'vec2u'],
  ['filterFirst', 'u32'],
  ['filterWord', 'u32'],
  ['direction', 'vec3f'],
  ['reach', 'f32'],
  ['lineReach', 'f32'],
  ['lineSlope', 'f32'],
  ['facing', 'mat4x4f'],
] as const)
export const RAY_HIT = fieldLayout('RayHit', [
  ['flags', 'u32'],
  ['placement', 'u32'],
  ['page', 'u32'],
  ['triangle', 'u32'],
  ['normal', 'vec3f'],
  ['distance', 'f32'],
] as const)

/** A hit's flags: a triangle or a line was met; the walk was cut short by its bounds — a stack or a
 *  step count spent —, so a nearer triangle may have been left untested. */
export const HIT_FOUND = 1,
  HIT_CUT = 2
/** The filter word's top bit: set, the listed placements alone are met; clear, they are passed by. */
export const FILTER_INCLUDE = 0x80000000

/**
 * The farthest a ray reaches, in world units: under 2²⁴, where `reach + 1` still rounds above
 * `reach` in single precision — the traversal's bound on a span it does not keep
 * (`./wideTraversalWgsl.ts`).
 */
export const RAY_REACH_MAX = 2 ** 23

/** One ray as a caller asks it: its origin and unit direction in doubles, its reach, how near a
 *  line it passes to meet it, and the sorted placements it may meet (`include`) or must pass by, at
 *  `filterFirst` of the batch's list. */
type RayAsk = {
  origin: readonly [number, number, number]
  direction: readonly [number, number, number]
  reach: number
  lineReach: number
  lineSlope: number
  /** The view-projection, column-major in world doubles, of the camera the ray's sprites face:
   *  the view the ray is cast through. None, no sprite is met. */
  facing?: ArrayLike<number>
  filterFirst: number
  filterCount: number
  include: boolean
}

/** Writes `ray` as its record at word `at` of `words` (`floats`, the same buffer). */
export function writeRay(words: Uint32Array, floats: Float32Array, at: number, ray: RayAsk) {
  // The eye's three doubles, x and y in `eyeXY`, z in `eyeZ` right behind it.
  packDoubles(words, at + RAY_RECORD.at.eyeXY, ray.origin)
  words[at + RAY_RECORD.at.filterFirst] = ray.filterFirst
  words[at + RAY_RECORD.at.filterWord] =
    (ray.filterCount | (ray.include ? FILTER_INCLUDE : 0)) >>> 0
  floats.set(ray.direction, at + RAY_RECORD.at.direction)
  floats[at + RAY_RECORD.at.reach] = ray.reach
  floats[at + RAY_RECORD.at.lineReach] = ray.lineReach
  floats[at + RAY_RECORD.at.lineSlope] = ray.lineSlope
  writeFacing(floats, at + RAY_RECORD.at.facing, ray.facing, ray.origin)
}

/** Writes `facing` taken to `origin` — the trace's space is the ray's origin at zero, as each
 *  placement's world is taken to it (`worldsWorldAtEye`) —, in doubles before its single rounding:
 *  its last column the view of the origin itself. Zeros where there is none. */
function writeFacing(
  floats: Float32Array,
  at: number,
  facing: ArrayLike<number> | undefined,
  origin: readonly [number, number, number],
) {
  if (!facing) return void floats.fill(0, at, at + 16)
  for (let i = 0; i < 12; i++) floats[at + i] = facing[i]!
  for (let r = 0; r < 4; r++)
    floats[at + 12 + r] =
      facing[r]! * origin[0] +
      facing[4 + r]! * origin[1] +
      facing[8 + r]! * origin[2] +
      facing[12 + r]!
}

/** What a hit record at word `at` says: none, or the placement, page, triangle, distance and world
 *  normal it met, and whether its walk was cut short. */
export function readHit(words: Uint32Array, floats: Float32Array, at: number) {
  const flags = words[at + RAY_HIT.at.flags]
  if (!(flags & HIT_FOUND)) return null
  const normal = at + RAY_HIT.at.normal
  return {
    placement: words[at + RAY_HIT.at.placement],
    page: words[at + RAY_HIT.at.page],
    triangle: words[at + RAY_HIT.at.triangle],
    distance: floats[at + RAY_HIT.at.distance],
    normal: [floats[normal], floats[normal + 1], floats[normal + 2]] as const,
    cut: (flags & HIT_CUT) !== 0,
  }
}
