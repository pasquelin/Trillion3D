import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import {
  surfaceEmitsLight,
  surfaceEmitsOrOccludes,
} from '../../materials/surface/surfaceEmission.ts'
import {
  emptyGeometryBlock,
  rowGeometry,
  type GeometryBlock,
  type MaterialLayers,
} from '../../geometry/rows/page/pageRowMaterial.ts'
import { emptySurfaceRow, rowFlags, surfaceRow } from '../../geometry/rows/surfaceRow.ts'
import { hasLightingLobes } from '../../materials/surface/physicalLobes.ts'
import { FLAG_DISPLACED } from '../types.ts'
import type { GraphSurface } from '../../materials/graph/surfaceProgram.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'

/** What a resolve class reads of a row's geometry (`rowFlags`): the attributes its block holds
 *  — uv, normal, tangent, colour —, one bit each. */
const GEOMETRY_ATTRIBUTES = 4
/** Every set of those attributes a row's geometry can hold: two to the power of their count. */
const GEOMETRIES = 1 << GEOMETRY_ATTRIBUTES

/** The set a row's geometry holds; none for a row without a block, which reads none. */
const geometryBits = (geo: GeometryBlock | undefined) =>
  geo ? +geo.hasUv | (+geo.hasNormal << 1) | (+geo.hasTangent << 2) | (+geo.hasColor << 3) : 0

/** A block holding the attributes `bits` names, into `block`. */
function blockOf(bits: number, block: GeometryBlock) {
  block.hasUv = (bits & 1) !== 0
  block.hasNormal = (bits & 2) !== 0
  block.hasTangent = (bits & 4) !== 0
  block.hasColor = (bits & 8) !== 0
  return block
}

/** Each surface an opaque page wears — transparent pages take no row (`../../geometry/rows/sync.ts`) —, and the
 *  geometries it is worn on, bit `geometryBits` set for each: a page's class is a function of these
 *  two and of the atlases alone. */
function wornSurfaces(
  allPages: readonly PageRec[],
  geometryBlocks: ReadonlyMap<Geometry['attributes'], GeometryBlock>,
) {
  const worn = new Map<PageSurface, number>(),
    block = emptyGeometryBlock()
  for (const rec of allPages)
    if (!rec.transparent) {
      const bits = geometryBits(rowGeometry(rec, geometryBlocks, block))
      worn.set(rec.material, (worn.get(rec.material) ?? 0) | (1 << bits))
    }
  return worn
}

/** The resolve classes the worn surfaces draw under, sorted into `keys`, which `seen` dedupes, and
 *  those of them a displaced surface draws under, which the tessellation can take, into `displaced`:
 *  from the same material fields, geometry and atlas slots the rows will carry
 *  (`../../geometry/rows/page/pageRowWriter.ts`), one surface and geometry at a time. All are refilled in place. */
function classKeys(
  worn: ReadonlyMap<PageSurface, number>,
  layers: MaterialLayers,
  seen: Set<number>,
  keys: number[],
  displaced: Set<number>,
) {
  const block = emptyGeometryBlock(),
    row = emptySurfaceRow()
  seen.clear()
  displaced.clear()
  keys.length = 0
  for (const [mat, geometries] of worn) {
    // What the surface brings to its rows, once for every geometry it is worn on.
    surfaceRow(mat, layers, row)
    for (let bits = 0; bits < GEOMETRIES; bits++)
      if (geometries & (1 << bits)) {
        const { flags, classKey } = rowFlags(row, blockOf(bits, block), layers.textures)
        seen.add(classKey)
        if (flags & FLAG_DISPLACED) displaced.add(classKey)
      }
  }
  for (const key of seen) keys.push(key)
  return keys.sort((a, b) => a - b)
}

/** Whether a worn surface passes `test`: can emit or occlude (`surfaceEmitsOrOccludes`), gives light (`surfaceEmitsLight`), carries a lobe (`hasLightingLobes`). */
function someWorn(worn: ReadonlyMap<PageSurface, number>, test: (surface: PageSurface) => boolean) {
  for (const surface of worn.keys()) if (test(surface)) return true
  return false
}

/**
 * The census of the surfaces a session's opaque pages wear: whether one can emit or occlude, read
 * at preparation before the frame targets (`../../frame/prepare/emissiveAoLayer.ts`), and the resolve
 * classes they draw under, read once the atlases are laid out (`layers`, read live). Both are taken
 * again at the first frame entry after what they read moved (`moved`, `retake`) — a surface's
 * values, the maps' filter rules, the surfaces drawables wear —, so that a class a material changed
 * into is compiled before the image that draws it (`../../frame/loop/framePipelines.ts`). A retake reads
 * each worn surface once per geometry it is worn on; the pages are walked again only once
 * drawables wear other surfaces.
 */
export function createShadeCensus(
  allPages: readonly PageRec[],
  geometryBlocks: ReadonlyMap<Geometry['attributes'], GeometryBlock>,
  layers: MaterialLayers,
) {
  const census = censusOf(allPages, geometryBlocks)
  return joined({
    /** How many times the census was taken again: what a reader of its surfaces keeps its answer for. */
    get revision() {
      return census.revision
    },
    /** The classes of the last census, sorted. */
    get keys(): readonly number[] {
      countClasses(census, layers)
      return census.keys
    },
    /** The classes of the last census a displaced surface draws under (`FLAG_DISPLACED`): those the
     *  tessellation can take, whichever rows are resident (`startDisplacedClasses`). */
    get displaced(): ReadonlySet<number> {
      countClasses(census, layers)
      return census.displaced
    },
    /** Whether a surface of the last census can emit or occlude. */
    get emits() {
      return census.emits
    },
    /** Whether a surface of the last census gives light: what the bounce lights a world with that has no lamp (`bounceHasLight`),
     *  which a world with a lamp or probes never asks: walked at its first read after a census, where a surface can emit, as one that gives light can. */
    get lights() {
      return (census.lights ??= census.emits && someWorn(census.worn, surfaceEmitsLight))
    },
    /** Whether a surface of the last census carries an anisotropic, clear-coat or cloth lobe: what the scene's
     *  rows can come to wear, whichever are resident (`startLobedProgram`), walked at its first read after a census. */
    get lobed() {
      return (census.lobed ??= someWorn(census.worn, hasLightingLobes))
    },
    /** The surfaces the last census counted as worn: what their graphs' cutouts and offsets are read
     *  from (`graphRastersOf`). */
    get surfaces(): Iterable<GraphSurface> {
      return census.worn.keys()
    },
    /** What a class reads moved: a surface's values or a map's filter rule; `wearing`, drawables
     *  now wear other surfaces. */
    moved(wearing = false) {
      census.stale = true
      census.rewear ||= wearing
    },
    /** Takes the census again when what it reads moved since the last one; whether it did. */
    retake: () => retakeCensus(census, allPages, geometryBlocks, layers),
  })
}
export type ShadeCensus = ReturnType<typeof createShadeCensus>

/** What `createShadeCensus` holds, made once and refilled in place by each retake: the surfaces
 *  worn, whether one can emit or occlude, the classes they draw under, counted at the first read
 *  after a census (`counted`), whether one gives light or carries a lobe, walked at theirs, whether
 *  what the census reads moved since (`stale`, `rewear`), and how many times it was taken again. */
function censusOf(
  allPages: readonly PageRec[],
  geometryBlocks: ReadonlyMap<Geometry['attributes'], GeometryBlock>,
) {
  const seen = new Set<number>(),
    keys: number[] = [],
    displaced = new Set<number>(),
    worn = wornSurfaces(allPages, geometryBlocks)
  return {
    seen,
    keys,
    displaced,
    worn,
    emits: someWorn(worn, surfaceEmitsOrOccludes),
    lights: undefined as boolean | undefined,
    lobed: undefined as boolean | undefined,
    counted: false,
    stale: false,
    rewear: false,
    revision: 0,
  }
}
type Census = ReturnType<typeof censusOf>

/** The classes of the last census, counted at the first read after it. */
function countClasses(census: Census, layers: MaterialLayers) {
  if (!census.counted) classKeys(census.worn, layers, census.seen, census.keys, census.displaced)
  census.counted = true
}

/** Takes `census` again when what it reads moved since the last one; whether it did. */
function retakeCensus(
  census: Census,
  allPages: readonly PageRec[],
  geometryBlocks: ReadonlyMap<Geometry['attributes'], GeometryBlock>,
  layers: MaterialLayers,
) {
  if (!census.stale) return false
  if (census.rewear) census.worn = wornSurfaces(allPages, geometryBlocks)
  census.stale = census.rewear = false
  census.emits = someWorn(census.worn, surfaceEmitsOrOccludes)
  census.lights = census.lobed = undefined
  classKeys(census.worn, layers, census.seen, census.keys, census.displaced)
  census.counted = true
  census.revision++
  return true
}
