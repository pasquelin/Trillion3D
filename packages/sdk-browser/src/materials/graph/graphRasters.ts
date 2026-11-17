import { pixelKeyOf, pixelOf, type PixelProgram } from './pixelProgram.ts'
import type { RasterProgram } from './outputProgram.ts'
import { isProgram, programOf, type GraphSurface, type SurfaceProgram } from './surfaceProgram.ts'
import { wpoOf } from './wpoProgram.ts'
import { timeReadOf } from './clocks.ts'

/**
 * THE GRAPH OUTPUTS THE RASTERS OF A SESSION EVALUATE: the programs they evaluate at a pixel — the
 * cutouts (`maskProgram.ts`) and the depth offsets (`pdoProgram.ts`), `pixelPrograms` —, and the vertex offsets
 * (`wpoProgram.ts`) of the programs its surfaces wear, held by the session (`WebgpuVisState.rasters`)
 * from its open, so that every module it makes holds the same ones — a cutout that was not the same on
 * both sides would make a shadow that does not match the silhouette, a vertex moved in one pass and
 * not in another a surface that does not meet its own shadow. Only the programs its surfaces wear:
 * the programs an earlier session compiled are not in it, nor, once the modules are made again,
 * those of an earlier text of an edited graph or of a source let go (`liveGraphRasters`).
 * Sorted by key, so that two sessions of the same surfaces build the same modules. `textures` is the
 * device's answer to whether a vertex stage may read the colour atlas (`grantsVertexTextures`): an
 * offset that reads a texture is held only where it does.
 */
export interface GraphRasters {
  readonly pixelPrograms: readonly PixelProgram[]
  readonly offsets: readonly RasterProgram[]
  readonly textures: boolean
  /** The closures per pixel the programs were compiled for (`limitOf`); the setting's default unsaid. */
  readonly closures?: number
}

/** No graph output, on a device that lets a vertex stage read the atlas. */
export const NO_RASTERS: GraphRasters = { pixelPrograms: [], offsets: [], textures: true }

/** What the modules a session's graph outputs are written into are held by: those outputs, which
 *  the session names from image to image and an edit replaces; for none, the device (`'none'`),
 *  every session of no output sharing them. */
export const rastersOwner = (rasters: GraphRasters): GraphRasters | 'none' =>
  rasters.pixelPrograms.length || rasters.offsets.length ? rasters : 'none'

/** `held` and the programs of `surfaces` joined, each once, by key. */
const joined = <P extends RasterProgram>(held: readonly P[], added: Iterable<P | undefined>) => {
  const byKey = new Map(held.map((program) => [program.key, program]))
  for (const program of added) if (program) byKey.set(program.key, program)
  return byKey.size === held.length ? held : [...byKey.values()].sort((a, b) => a.key - b.key)
}

/**
 * The outputs of the programs `surfaces` wear (compiling them where not yet), besides those `held`
 * already holds: the same object when nothing joined.
 */
export function graphRastersOf(
  surfaces: Iterable<GraphSurface>,
  held: GraphRasters = NO_RASTERS,
  closures = held.closures,
): GraphRasters {
  const programs = []
  for (const surface of surfaces) {
    const program = surface.graph && programOf(surface, undefined, closures)
    if (isProgram(program)) programs.push(program)
  }
  const pixelPrograms = joined(
    held.pixelPrograms,
    programs.map((program) => pixelOf(program)),
  )
  const offsets = joined(
    held.offsets,
    programs.map((program) => wpoOf(program, held.textures)),
  )
  return pixelPrograms === held.pixelPrograms && offsets === held.offsets
    ? held
    : { pixelPrograms, offsets, textures: held.textures, closures }
}

/** Whether `programs` holds one of key `key`. */
function holdsKey(programs: readonly RasterProgram[], key: number) {
  for (let at = 0; at < programs.length; at++) if (programs[at].key === key) return true
  return false
}

/**
 * Whether `held` holds the outputs of every program `surfaces` wear (compiling them where not yet):
 * `graphRastersOf(surfaces, held, closures) === held`, read without making a list — what a reader
 * that asks at each frame while a set is made aside reads (`../../frame/prepare/lateGraphs.ts`).
 */
export function holdsPrograms(
  held: GraphRasters,
  surfaces: Iterable<GraphSurface>,
  closures = held.closures,
) {
  for (const surface of surfaces) {
    const program = surface.graph && programOf(surface, undefined, closures)
    if (!isProgram(program)) continue
    const pixel = pixelKeyOf(program),
      offset = wpoOf(program, held.textures)
    if (pixel !== undefined && !holdsKey(held.pixelPrograms, pixel)) return false
    if (offset && !holdsKey(held.offsets, offset.key)) return false
  }
  return true
}

/** Whether two lists hold the programs of the same keys, in order. */
const sameKeys = (held: readonly RasterProgram[], live: readonly RasterProgram[]) =>
  held.length === live.length && held.every((program, at) => program.key === live[at].key)

/**
 * The outputs of the programs `surfaces` wear and of no other (compiling them where not yet): those
 * `held` holds that no surface wears any more — a graph edited away, a source let go — left out,
 * `held` itself, or each of its lists, kept where they hold the same programs. What a rebuild of the
 * modules that happens anyway takes (`../../frame/prepare/lateGraphs.ts`): a program that leaves
 * makes no module again.
 */
export function liveGraphRasters(
  surfaces: Iterable<GraphSurface>,
  held: GraphRasters,
  closures = held.closures,
): GraphRasters {
  const live = graphRastersOf(surfaces, { ...NO_RASTERS, textures: held.textures }, closures)
  const pixelPrograms = sameKeys(held.pixelPrograms, live.pixelPrograms)
      ? held.pixelPrograms
      : live.pixelPrograms,
    offsets = sameKeys(held.offsets, live.offsets) ? held.offsets : live.offsets
  return pixelPrograms === held.pixelPrograms && offsets === held.offsets
    ? held
    : { pixelPrograms, offsets, textures: held.textures, closures }
}

/** The clocks each program's raster outputs read (`rasterClocksOf`), taken once a program. */
const rasterClocks = new WeakMap<SurfaceProgram, number>()

/** The clocks (`timeReadOf`) the raster outputs of `program` read — its cutout, depth offset and
 *  height (`pixelOf`), its vertex offset (`wpoOf`, as a device that lets a vertex stage read the
 *  atlas evaluates it) —, each by what that output alone reads: what moves the shadow of a surface
 *  that wears it, never what its colour reads; 0 for none, or no program. */
export function rasterClocksOf(program: SurfaceProgram | undefined) {
  if (!program) return 0
  let read = rasterClocks.get(program)
  if (read === undefined) {
    read = timeReadOf(pixelOf(program)?.uses) | timeReadOf(wpoOf(program)?.uses)
    rasterClocks.set(program, read)
  }
  return read
}
