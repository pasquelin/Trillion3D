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
import {
  emptySurfaceRow,
  rowFlags,
  surfaceRow,
  type SurfaceRow,
} from '../../geometry/rows/surfaceRow.ts'
import { hasLightingLobes } from '../../materials/surface/physicalLobes.ts'
import { FLAG_DISPLACED } from '../types.ts'
import type { GraphSurface } from '../../materials/graph/surfaceProgram.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { countBy } from '../../../../math/src/sequence/counts.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/** What a resolve class reads of a row's geometry (`rowFlags`): the attributes its block holds
 *  — uv, normal, tangent, colour, a UV set past the first —, one bit each. */
const GEOMETRY_ATTRIBUTES = 5
/** Every set of those attributes a row's geometry can hold: two to the power of their count, 32,
 *  so a surface's sets fit the bits of one 32-bit word. */
const GEOMETRIES = 1 << GEOMETRY_ATTRIBUTES

/** The attributes a row's geometry holds, as a resolve class reads them (`rowFlags`). */
type GeometryAttributes = Pick<
  GeometryBlock,
  'hasUv' | 'hasNormal' | 'hasTangent' | 'hasColor' | 'hasExtraUv'
>

/** The set a row's geometry holds; none for a row without a block, which reads none. */
const geometryBits = (geo: GeometryAttributes | undefined) =>
  geo
    ? +geo.hasUv |
      (+geo.hasNormal << 1) |
      (+geo.hasTangent << 2) |
      (+geo.hasColor << 3) |
      (+!!geo.hasExtraUv << 4)
    : 0

/** A block holding the attributes `bits` names, into `block`. */
function blockOf(bits: number, block: GeometryBlock) {
  block.hasUv = (bits & 1) !== 0
  block.hasNormal = (bits & 2) !== 0
  block.hasTangent = (bits & 4) !== 0
  block.hasColor = (bits & 8) !== 0
  block.hasExtraUv = (bits & 16) !== 0
  return block
}

/** What a surface brings to its rows (`SurfaceRow`): read into `into`, or a row of its own
 *  returned — the material table's, which keeps what the rows wear (`tableRows`). */
export type RowOf = (surface: PageSurface, into: SurfaceRow) => SurfaceRow

/** Class keys a row draws under: all of them (`keys`), and those it draws displaced
 *  (`displaced`, `FLAG_DISPLACED`), which the tessellation shades with a pipeline of their own. */
export type ClassKeys = { keys: number[]; displaced: number[] }

/** The classes `row` draws under on each geometry of the set `geometries` (`geometryBits`), into
 *  `into.keys`, and those a displaced row draws under into `into.displaced`, both refilled. */
function keysOn(
  row: SurfaceRow,
  geometries: number,
  textures: MaterialLayers['textures'],
  block: GeometryBlock,
  into: ClassKeys,
) {
  into.keys.length = into.displaced.length = 0
  for (let bits = 0; bits < GEOMETRIES; bits++)
    if (geometries & (1 << bits)) {
      const { flags, classKey } = rowFlags(row, blockOf(bits, block), textures)
      into.keys.push(classKey)
      if (flags & FLAG_DISPLACED) into.displaced.push(classKey)
    }
}

/** Each surface an opaque page wears — transparent pages take no row (`../../geometry/rows/sync.ts`) —, and the
 *  geometries it is worn on, bit `geometryBits` set for each (`worn`): a page's class is a function
 *  of these two and of the atlases alone; and how many records wear it (`wearers`). A record its
 *  source let go for good (`PageRec.left`) wears none. */
type Worn = { worn: Map<PageSurface, number>; wearers: Map<PageSurface, number> }

/** `pages` counted into `into` (`by` 1), or out of it (−1): a surface no record wears any more
 *  leaves; the geometries one still worn is worn on are only added to, until a walk counts them
 *  anew (`walkWorn`). */
function countWorn(
  into: Worn,
  pages: Iterable<PageRec>,
  geometryBlocks: ReadonlyMap<Geometry['attributes'], GeometryBlock>,
  by: 1 | -1,
) {
  const { worn, wearers } = into,
    block = emptyGeometryBlock()
  for (const rec of pages) {
    if (rec.transparent || (by > 0 && rec.left)) continue
    const surface = rec.material
    if (countBy(wearers, surface, by) <= 0) {
      worn.delete(surface)
      continue
    }
    if (by < 0) continue
    const bits = geometryBits(rowGeometry(rec, geometryBlocks, block))
    worn.set(surface, (worn.get(surface) ?? 0) | (1 << bits))
  }
}

/** `into` counted anew over every record of the session. */
function walkWorn(
  into: Worn,
  allPages: readonly PageRec[],
  geometryBlocks: ReadonlyMap<Geometry['attributes'], GeometryBlock>,
) {
  into.worn.clear()
  into.wearers.clear()
  countWorn(into, allPages, geometryBlocks, 1)
}

/** The resolve classes the worn surfaces draw under, sorted into `keys`, which `seen` dedupes, and
 *  those of them a displaced surface draws under, which the tessellation can take, into `displaced`:
 *  from what each brings to the rows it is drawn from (`rowOf`) on each geometry it is worn on
 *  (`keysOn`, `../../geometry/rows/page/pageRowWriter.ts`), one surface at a time. All are refilled
 *  in place, through the census's scratch. */
function classKeys(census: Census, layers: MaterialLayers) {
  const { worn, seen, keys, displaced, scratch } = census
  seen.clear()
  displaced.clear()
  for (const [mat, geometries] of worn) {
    // What the surface brings to its rows, once for every geometry it is worn on.
    keysOn(census.rowOf(mat, scratch.row), geometries, layers.textures, scratch.block, scratch)
    for (const key of scratch.keys) seen.add(key)
    for (const key of scratch.displaced) displaced.add(key)
  }
  keys.length = 0
  for (const key of seen) keys.push(key)
  return keys.sort((a, b) => a - b)
}

/** Whether a worn surface, or one the scene declares (`declared`), passes `test`: can emit or occlude (`surfaceEmitsOrOccludes`), gives light (`surfaceEmitsLight`), carries a lobe (`hasLightingLobes`). */
function someWorn(
  worn: ReadonlyMap<PageSurface, number>,
  test: (surface: PageSurface) => boolean,
  declared?: ReadonlyMap<PageSurface, number>,
) {
  for (const surface of worn.keys()) if (test(surface)) return true
  if (declared) for (const surface of declared.keys()) if (test(surface)) return true
  return false
}

/**
 * What a mesh the scene declares brings before any page of it is cut (#1677): the surface its pages
 * will wear, the attributes they will carry, whether it blends and whether it deforms. A session
 * opens without waiting for its scene's cuts; its preparation reads these to choose its programs as
 * it would read the pages (`createShadeCensus`, `declared`).
 */
export type DeclaredSurface = {
  readonly surface: PageSurface
  readonly geometry: GeometryAttributes
  readonly blended: boolean
  readonly deforms: boolean
}

/** The surfaces of the meshes the scene declares that no page of the session wears yet, read live:
 *  `revision` moves whenever `surfaces` does (`../../session/world/contents.ts`, `declared`). */
export type DeclaredSurfaces = {
  readonly revision: number
  readonly surfaces: readonly DeclaredSurface[]
}

/** Whether a mesh the scene declares deforms (`DeclaredSurface.deforms`): the deformation stage
 *  its pages will join is compiled at prepare (`deformationAhead`). */
export const declaredDeforms = (declared: DeclaredSurfaces | undefined) =>
  !!declared?.surfaces.some((s) => s.deforms)

/** The declared surfaces read into `census` once their revision moved: the opaque ones with the
 *  geometries they will be worn on (`declared`), whether one blends; whether they moved. */
function readDeclared(census: Census) {
  const from = census.from
  if (!from || from.revision === census.declaredAt) return false
  census.declaredAt = from.revision
  census.declared.clear()
  census.blended.length = 0
  for (const { surface, geometry, blended } of from.surfaces) {
    if (blended) census.blended.push(surface)
    else
      census.declared.set(
        surface,
        (census.declared.get(surface) ?? 0) | (1 << geometryBits(geometry)),
      )
  }
  census.ahead.length = 0
  census.aheadDisplaced.length = 0
  census.aheadCounted = false
  return true
}

/** The classes the declared opaque surfaces will draw under, and those of them drawn displaced,
 *  into `census.ahead` and `census.aheadDisplaced`: once a revision. A surface that wears a graph is
 *  left to its join, which first lays the graph's program into the rasters (`graphRastersJoined`). */
function aheadKeys(census: Census, layers: MaterialLayers) {
  if (census.aheadCounted) return
  census.aheadCounted = true
  const { declared, ahead, aheadDisplaced, scratch } = census
  const keys = new Set<number>(),
    displaced = new Set<number>()
  for (const [surface, geometries] of declared) {
    if ((surface as GraphSurface).graph) continue
    keysOn(census.rowOf(surface, scratch.row), geometries, layers.textures, scratch.block, scratch)
    for (const key of scratch.keys) keys.add(key)
    for (const key of scratch.displaced) displaced.add(key)
  }
  appendAll(ahead, keys)
  appendAll(aheadDisplaced, displaced)
}

/**
 * The census of the surfaces a session's opaque pages wear: whether one can emit or occlude, read
 * at preparation before the frame targets (`../../frame/prepare/emissiveAoLayer.ts`), and the resolve
 * classes they draw under, read once the atlases are laid out (`layers`, read live). Both are taken
 * again at the first frame entry after what they read moved (`moved`, `retake`) — a surface's
 * values, the maps' filter rules, the surfaces drawables wear, the records that joined the session
 * or left it for good (`count`) —, so that a class a material changed into is compiled before the
 * image that draws it (`../../frame/loop/framePipelines.ts`), and a class no record wears any more
 * is let go there. The
 * classes are those of what each surface brings to the rows it is drawn from (`rowOf`): the
 * session's census reads the material table's rows, which keep the class a surface wore until the
 * class a value written in place moves it into is compiled (`../../materials/table/materialHold.ts`).
 * A retake reads each worn surface once per geometry it is worn on; the pages are walked again only
 * once drawables wear other surfaces, the records that join or leave counted alone.
 */
export function createShadeCensus(
  allPages: readonly PageRec[],
  geometryBlocks: ReadonlyMap<Geometry['attributes'], GeometryBlock>,
  layers: MaterialLayers,
  rowOf: RowOf = (surface, into) => surfaceRow(surface, layers, into),
  declared?: DeclaredSurfaces,
) {
  const census = censusOf(allPages, geometryBlocks, rowOf, declared)
  readDeclared(census)
  census.emits = someWorn(census.worn, surfaceEmitsOrOccludes, census.declared)
  return joined(
    censusChanges(census, allPages, geometryBlocks, layers),
    {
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
      /** Whether a surface of the last census, or one the scene declares, can emit or occlude. */
      get emits() {
        return census.emits
      },
      /** Whether a surface of the last census gives light: what the bounce lights a world with that has no lamp (`bounceHasLight`),
       *  which a world with a lamp or probes never asks: walked at its first read after a census, where a surface can emit, as one that gives light can. */
      get lights() {
        return (census.lights ??=
          census.emits && someWorn(census.worn, surfaceEmitsLight, census.declared))
      },
      /** Whether a surface of the last census carries an anisotropic, clear-coat or cloth lobe: what the scene's
       *  rows can come to wear, whichever are resident (`startLobedProgram`), walked at its first read after a census. */
      get lobed() {
        return (census.lobed ??= someWorn(census.worn, hasLightingLobes, census.declared))
      },
      /** The surfaces the last census counted as worn: what their graphs' cutouts and offsets are read
       *  from (`graphRastersOf`). */
      get surfaces(): Iterable<GraphSurface> {
        return census.worn.keys()
      },
      /** The classes `row`, read ahead of a surface's rows, draws under, plain and displaced, on each
       *  geometry the last census counted `surface` worn on, into `into` (`keysAsWorn`). */
      keysAs: (surface: object, row: SurfaceRow, into: ClassKeys) =>
        keysAsWorn(census, layers, surface, row, into),
    },
    censusDeclared(census, layers),
  )
}
export type ShadeCensus = ReturnType<typeof createShadeCensus>

/** What `census` reads of the surfaces the scene declares and no page wears yet
 *  (`DeclaredSurfaces`): whether one blends, and the classes the opaque ones will draw under. */
function censusDeclared(census: Census, layers: MaterialLayers) {
  return {
    /** Whether a surface the scene declares and no page wears yet blends: what reads the
     *  translucent light volume ahead of its pages (`wantedAhead`). */
    get blended() {
      return census.blended.length > 0
    },
    /** The surfaces the scene declares that blend and that no page wears yet: the transparent
     *  pass's programs are built over them at prepare as over its items (`blendItemsAtPrepare`). */
    get blendedSurfaces(): readonly PageSurface[] {
      return census.blended
    },
    /** The classes the surfaces the scene declares, which no page wears yet, will draw under
     *  (`DeclaredSurface`): started at prepare, no image holding on them, so the image a mesh joins
     *  finds them made (`startDeclaredClasses`). A graph's are left to its join. */
    get ahead(): readonly number[] {
      aheadKeys(census, layers)
      return census.ahead
    },
    /** The classes of `ahead` drawn displaced, which the tessellation shades with its own. */
    get aheadDisplaced(): readonly number[] {
      aheadKeys(census, layers)
      return census.aheadDisplaced
    },
  }
}

/** What changes `census` (`createShadeCensus`): what it reads moved, records joined or left, the
 *  census taken again. */
function censusChanges(
  census: Census,
  allPages: readonly PageRec[],
  geometryBlocks: ReadonlyMap<Geometry['attributes'], GeometryBlock>,
  layers: MaterialLayers,
) {
  return {
    /** What a class reads moved: a surface's values or a map's filter rule; `wearing`, drawables
     *  now wear other surfaces. */
    moved(wearing = false) {
      census.stale = true
      census.rewear ||= wearing
    },
    /** Records that joined the session (`by` 1, `../../frame/prepare/catalogueGrowth.ts`) or left it
     *  for good (−1, `../../placement/append/classMoveParked.ts`): the surfaces they wear counted in
     *  or out (`countWorn`). While drawables wear other surfaces, the walk to come counts them. */
    count(pages: Iterable<PageRec>, by: 1 | -1) {
      if (!census.rewear) countWorn(census, pages, geometryBlocks, by)
      census.stale = true
    },
    /** Takes the census again when what it reads moved since the last one; whether it did. */
    retake: () => retakeCensus(census, allPages, geometryBlocks, layers),
  }
}

/** What `createShadeCensus` holds, made once and refilled in place by each retake: the surfaces
 *  worn and how many records wear each (`Worn`), whether one can emit or occlude, the classes they
 *  draw under, counted at the first read after a census (`counted`), whether one gives light or
 *  carries a lobe, walked at theirs, whether what the census reads moved since (`stale`, `rewear`),
 *  and how many times it was taken again; what a surface brings to its rows is read by `rowOf`,
 *  each through the one `scratch`. */
function censusOf(
  allPages: readonly PageRec[],
  geometryBlocks: ReadonlyMap<Geometry['attributes'], GeometryBlock>,
  rowOf: RowOf,
  from?: DeclaredSurfaces,
) {
  const seen = new Set<number>(),
    keys: number[] = [],
    displaced = new Set<number>(),
    worn = new Map<PageSurface, number>(),
    wearers = new Map<PageSurface, number>()
  walkWorn({ worn, wearers }, allPages, geometryBlocks)
  return {
    seen,
    keys,
    displaced,
    worn,
    wearers,
    rowOf,
    scratch: {
      row: emptySurfaceRow(),
      block: emptyGeometryBlock(),
      keys: [] as number[],
      displaced: [] as number[],
    },
    emits: false,
    lights: undefined as boolean | undefined,
    lobed: undefined as boolean | undefined,
    counted: false,
    stale: false,
    rewear: false,
    revision: 0,
    /** The surfaces the scene declares (`DeclaredSurfaces`), read at the revision `declaredAt`:
     *  the opaque ones and the geometries they will be worn on, whether one blends, the classes
     *  they will draw under (`aheadKeys`). */
    from,
    declaredAt: NaN,
    declared: new Map<PageSurface, number>(),
    blended: [] as PageSurface[],
    ahead: [] as number[],
    aheadDisplaced: [] as number[],
    aheadCounted: false,
  }
}
type Census = ReturnType<typeof censusOf>

/** The classes `row` — what `surface` brings to its rows, read ahead of them — draws under on each
 *  geometry the last census counted `surface` worn on, into `into.keys`, and those it draws
 *  displaced into `into.displaced`, both refilled in place: none where the census counted it on
 *  none (a blended surface, one no opaque page wears). */
function keysAsWorn(
  census: Census,
  layers: MaterialLayers,
  surface: object,
  row: SurfaceRow,
  into: ClassKeys,
) {
  const geometries = census.worn.get(surface as PageSurface) ?? 0
  keysOn(row, geometries, layers.textures, census.scratch.block, into)
}

/** The classes of the last census, counted at the first read after it. */
function countClasses(census: Census, layers: MaterialLayers) {
  if (!census.counted) classKeys(census, layers)
  census.counted = true
}

/** Takes `census` again when what it reads moved since the last one; whether it did. */
function retakeCensus(
  census: Census,
  allPages: readonly PageRec[],
  geometryBlocks: ReadonlyMap<Geometry['attributes'], GeometryBlock>,
  layers: MaterialLayers,
) {
  // What the scene declares moved — a declared mesh joined, the last one did — counts as a move.
  if (!readDeclared(census) && !census.stale) return false
  if (census.rewear) walkWorn(census, allPages, geometryBlocks)
  census.stale = census.rewear = false
  census.emits = someWorn(census.worn, surfaceEmitsOrOccludes, census.declared)
  census.lights = census.lobed = undefined
  classKeys(census, layers)
  census.counted = true
  census.revision++
  return true
}
