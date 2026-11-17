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
 * The outputs of the programs `surfaces` wear (compiling them where not yet), and of `kept` —
 * programs rows wear though no surface's graph compiles to them (`MaterialTable.keptPrograms`) —,
 * besides those `held` already holds: the same object when nothing joined.
 */
export function graphRastersOf(
  surfaces: Iterable<GraphSurface>,
  held: GraphRasters = NO_RASTERS,
  closures = held.closures,
  kept: readonly SurfaceProgram[] = [],
): GraphRasters {
  const programs = [...kept]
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
 * The outputs the device refused to make modules of, by key — the pixel programs' (`pixels`) and the
 * offsets' (`offsets`) —, each for its own text (`../../frame/prepare/lateGraphs.ts`): true where it
 * was refused alone, in a set of its own, for good; false where it passed so but was refused joined
 * to the set in place and to programs that passed before it, until a set swapped in brings an output
 * the rest swapped in then lacked (`forgetTogether`). No set holds one meanwhile; the rest of the
 * programs a set holds are made.
 */
export type RefusedRasters = {
  readonly pixels: Map<number, boolean>
  readonly offsets: Map<number, boolean>
  /** The keys of the rest swapped in when outputs were last refused together (`refuseVerdict`),
   *  while one is: a set swapped in that holds only outputs it held lifts none. The marks together
   *  before were lifted where that rest brought an output their set lacked, else that rest holds
   *  none their set lacked: kept alone, it lifts the earlier marks no later than their own set
   *  would. Its keys, never the set: a set keys the modules made of it (`rastersOwner`), which it
   *  would keep alive. */
  together: RastersKeys | undefined
}

/** The keys of a set's outputs (`keysOf`), its pixel programs' and its offsets', each a set: what
 *  a swap is weighed against (`bringsOver`) is one lookup a key. */
export type RastersKeys = {
  readonly pixels: ReadonlySet<number>
  readonly offsets: ReadonlySet<number>
}

/** The keys of `set`'s outputs: a copy, holding nothing of the set. */
const keysOf = (set: GraphRasters): RastersKeys => ({
  pixels: new Set(set.pixelPrograms.map(({ key }) => key)),
  offsets: new Set(set.offsets.map(({ key }) => key)),
})

/** Whether `set` holds an output whose key `keys` lacks. */
const bringsOver = (set: GraphRasters, keys: RastersKeys) =>
  set.pixelPrograms.some(({ key }) => !keys.pixels.has(key)) ||
  set.offsets.some(({ key }) => !keys.offsets.has(key))

/** No output refused. */
export const noRefusals = (): RefusedRasters => ({
  pixels: new Map(),
  offsets: new Map(),
  together: undefined,
})

/** What an output's key is asked (`someOutput`): `held` and `refused` as its caller hands them,
 *  `pixel` whether the key is a pixel program's, else an offset's. */
type OutputTest = (
  held: GraphRasters,
  refused: RefusedRasters | undefined,
  key: number,
  pixel: boolean,
) => boolean

/** Whether an output of a program `surfaces` wear passes `test` — its pixel program's key, then its
 *  offset's, read as a vertex stage reads it where `textures` says it may read the atlas
 *  (compiling them where not yet) —: one walk from a surface to its keys, read without making a
 *  list. */
function someOutput(
  surfaces: Iterable<GraphSurface>,
  closures: number | undefined,
  textures: boolean,
  held: GraphRasters,
  refused: RefusedRasters | undefined,
  test: OutputTest,
) {
  for (const surface of surfaces) {
    const program = surface.graph && programOf(surface, undefined, closures)
    if (!isProgram(program)) continue
    const pixel = pixelKeyOf(program)
    if (pixel !== undefined && test(held, refused, pixel, true)) return true
    const offset = wpoOf(program, textures)
    if (offset && test(held, refused, offset.key, false)) return true
  }
  return false
}

/** Whether `key` is neither held by `held` nor named by `refused`. */
const unheld: OutputTest = (held, refused, key, pixel) =>
  pixel
    ? !holdsKey(held.pixelPrograms, key) && !refused?.pixels.has(key)
    : !holdsKey(held.offsets, key) && !refused?.offsets.has(key)

/** Whether `refused` names `key`. */
const named: OutputTest = (_held, refused, key, pixel) =>
  !!(pixel ? refused?.pixels : refused?.offsets)?.has(key)

/**
 * Whether `held` holds the outputs of every program `surfaces` wear (compiling them where not yet),
 * one `refused` names left aside: `graphRastersOf(surfaces, held, closures) === held`, read without
 * making a list — what a reader that asks at each frame while a set is made aside reads
 * (`../../frame/prepare/lateGraphs.ts`).
 */
export function holdsPrograms(
  held: GraphRasters,
  surfaces: Iterable<GraphSurface>,
  closures = held.closures,
  refused?: RefusedRasters,
) {
  return !someOutput(surfaces, closures, held.textures, held, refused, unheld)
}

/** Whether a program `surfaces` wear has an output `refused` names (`RefusedRasters`), its offset
 *  read as a vertex stage reads it where `textures` says it may read the atlas; read without making
 *  a list. */
export const wearsRefused = (
  refused: RefusedRasters,
  surfaces: Iterable<GraphSurface>,
  closures: number | undefined,
  textures: boolean,
) =>
  (refused.pixels.size > 0 || refused.offsets.size > 0) &&
  someOutput(surfaces, closures, textures, NO_RASTERS, refused, named)

/** `programs` without those `refused` names: the same list where it holds none. */
const keptOf = <P extends RasterProgram>(
  programs: readonly P[],
  refused: ReadonlyMap<number, boolean>,
) =>
  refused.size && programs.some(({ key }) => refused.has(key))
    ? programs.filter(({ key }) => !refused.has(key))
    : programs

/** `set` without the outputs `refused` names: `set` itself where it holds none. */
export function withoutRefused(set: GraphRasters, refused: RefusedRasters): GraphRasters {
  const pixelPrograms = keptOf(set.pixelPrograms, refused.pixels),
    offsets = keptOf(set.offsets, refused.offsets)
  return pixelPrograms === set.pixelPrograms && offsets === set.offsets
    ? set
    : { ...set, pixelPrograms, offsets }
}

/** The outputs `set` holds that `held` lacks, each alone in a set of its own — of `set`'s
 *  textures and closures —, pixel programs first. */
export function rastersAdded(set: GraphRasters, held: GraphRasters): GraphRasters[] {
  const { textures, closures } = set,
    added: GraphRasters[] = []
  for (const program of set.pixelPrograms)
    if (!holdsKey(held.pixelPrograms, program.key))
      added.push({ pixelPrograms: [program], offsets: [], textures, closures })
  for (const program of set.offsets)
    if (!holdsKey(held.offsets, program.key))
      added.push({ pixelPrograms: [], offsets: [program], textures, closures })
  return added
}

/** `set` and the outputs of `added` joined, each once, by key — of `added`'s textures and
 *  closures. */
export const joinedRasters = (set: GraphRasters, added: GraphRasters): GraphRasters => ({
  pixelPrograms: joined(set.pixelPrograms, added.pixelPrograms),
  offsets: joined(set.offsets, added.offsets),
  textures: added.textures,
  closures: added.closures,
})

/** Every output `set` holds named in `refused`, for good where `forGood`, else together; one
 *  refused for good stays so. */
function mark(refused: RefusedRasters, set: GraphRasters, forGood: boolean) {
  for (const { key } of set.pixelPrograms)
    refused.pixels.set(key, forGood || refused.pixels.get(key) === true)
  for (const { key } of set.offsets)
    refused.offsets.set(key, forGood || refused.offsets.get(key) === true)
}

/** Every output `set` holds named in `refused` for good. */
export const refuseRasters = (refused: RefusedRasters, set: GraphRasters) =>
  mark(refused, set, true)

/**
 * The verdict of a round refused for good (`../../frame/prepare/lateGraphs.ts`) named in
 * `refused` — each of `forGood` for good, each of `together` together —, and `aside`, the set the
 * rebuild was to swap in, returned without every output `refused` then names: the rest swapped in
 * next (`rest`). Those of `together` are weighed over that rest (`RefusedRasters.together`): its
 * swap lifts none of them. Marks together before them are lifted first where the rest brings an
 * output their set lacked — its swap would have lifted them —, so that one set's keys weigh every
 * mark together (`lifted`).
 */
export function refuseVerdict(
  refused: RefusedRasters,
  forGood: readonly GraphRasters[],
  together: readonly GraphRasters[],
  aside: GraphRasters,
) {
  const marked = noRefusals()
  for (const one of forGood) mark(marked, one, true)
  for (const one of together) mark(marked, one, false)
  const rest = withoutRefused(withoutRefused(aside, refused), marked)
  const lifted = together.length > 0 && forgetTogether(refused, rest)
  for (const one of forGood) mark(refused, one, true)
  for (const one of together) mark(refused, one, false)
  if (together.length) refused.together = keysOf(rest)
  return { rest, lifted }
}

/** The outputs `refused` names together forgotten (`refuseVerdict`) where `swapped`, the set swapped
 *  in, brings one the set in place when they were refused lacked (`bringsOver`) — another graph
 *  joined —, over which they are tried again; those refused for good stay. A set that only holds
 *  outputs that set held lifts none: the same programs would be made together and refused again.
 *  Whether it lifted them. */
export function forgetTogether(refused: RefusedRasters, swapped: GraphRasters) {
  if (!refused.together || !bringsOver(swapped, refused.together)) return false
  refused.together = undefined
  for (const named of [refused.pixels, refused.offsets])
    for (const [key, forGood] of named) if (!forGood) named.delete(key)
  return true
}

/** Whether two lists hold the programs of the same keys, in order. */
const sameKeys = (held: readonly RasterProgram[], live: readonly RasterProgram[]) =>
  held.length === live.length && held.every((program, at) => program.key === live[at].key)

/**
 * The outputs of the programs `surfaces` wear, and of those rows keep worn (`kept`,
 * `graphRastersOf`), and of no other (compiling them where not yet): those `held` holds that no
 * surface wears any more — a graph edited away, a source let go — left out, `held` itself, or each
 * of its lists, kept where they hold the same programs. What a rebuild of the modules that happens
 * anyway takes (`../../frame/prepare/lateGraphs.ts`): a program that leaves makes no module again.
 */
export function liveGraphRasters(
  surfaces: Iterable<GraphSurface>,
  held: GraphRasters,
  closures = held.closures,
  kept: readonly SurfaceProgram[] = [],
): GraphRasters {
  const live = graphRastersOf(surfaces, { ...NO_RASTERS, textures: held.textures }, closures, kept)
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
