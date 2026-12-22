import type { MaterialLayers } from '../../geometry/rows/page/pageRowMaterial.ts'
import { emptySurfaceRow, rowFeatures, surfaceRow } from '../../geometry/rows/surfaceRow.ts'
import { neverCulled } from '../../visibility/shader/spriteWgsl.ts'
import { FLAG_DISPLACED } from '../../visibility/types.ts'
import { surfaceEmitsLight, surfaceEmitsOrOccludes } from '../surface/surfaceEmission.ts'
import { hasPhysicalLobes } from '../surface/physicalLobes.ts'
import { writesSubsurfaceTarget } from '../surface/subsurface.ts'
import { sameProgram, type WornProgram } from '../graph/surfaceProgram.ts'
import type { MaterialSurface } from './materialRecord.ts'
import type { SurfaceSeen } from './materialState.ts'

/** The facts a frame derives from its rows' surfaces beside their flags, a bit each: the vertex
 *  colours a row reads where its geometry has some, a sprite no cut culls (`neverCulled`), the
 *  emission-and-occlusion layer (`surfaceEmitsOrOccludes`), the light it gives the bounce (`surfaceEmitsLight`, the census's `lights`), the thin transmission target (a sheet's
 *  colour or a pixel model's data, `writesSubsurfaceTarget`), the lobes target (`hasPhysicalLobes`),
 *  the back and the face drawn as two plan entries (`twoSidedPasses`: the transparent plan's room). */
const FACT = {
  vertexColors: 1,
  neverCulled: 2,
  emits: 4,
  sheet: 8,
  lobed: 16,
  twoPasses: 32,
  lights: 64,
}

/** `mat`'s facts (`FACT`). */
function factsOf(mat: MaterialSurface) {
  let facts = 0
  if (mat.vertexColors) facts |= FACT.vertexColors
  if (neverCulled(mat)) facts |= FACT.neverCulled
  if (surfaceEmitsOrOccludes(mat)) facts |= FACT.emits
  if (surfaceEmitsLight(mat)) facts |= FACT.lights
  if (writesSubsurfaceTarget(mat)) facts |= FACT.sheet
  if (hasPhysicalLobes(mat)) facts |= FACT.lobed
  if (mat.twoSidedPasses === true) facts |= FACT.twoPasses
  return facts
}

/** Whether a surface is drawn blended or transmits: its items' lobes and sampled flag, its
 *  volume read its values themselves, so any of them moving takes the
 *  whole path a summary's does (`../../blend/sceneRefresh.ts`). */
const blendedSurface = (mat: MaterialSurface) =>
  mat.transparent || mat.transmission > 0 || mat.water === true

/** What a surface brings to its rows, read ahead of them (`readAhead`): its row — the one row
 *  ahead, which `summarize` hands the surface, taking its former row for the next read, so no row
 *  is copied —, and its flags and the features of its resolve class as a row without geometry has
 *  them (`rowFeatures`), no class of its graph made — none of its rows is without geometry. One object
 *  a table (`MaterialRecords.ahead`), refilled by each read: valid until the next. The table's own,
 *  not the module's: its row names the program of the last surface read (`SurfaceRow.graph`), its
 *  world's graph and textures with it, which a closed session lets go. */
export const aheadRecord = () => ({
  row: emptySurfaceRow(),
  flags: 0,
  features: 0,
  /** Whether it needs the emission-and-occlusion layer (`surfaceEmitsOrOccludes`). */
  emits: false,
})
export type Ahead = ReturnType<typeof aheadRecord>

/** What `mat` brings to its rows now, read ahead of them into the table's one row ahead
 *  (`ahead`) — wearing `worn`'s program in place of its graph's where its record keeps one
 *  (`MaterialEntry.keepsProgram`) —: what the table compares with what its rows wear before it
 *  lets them take it (`materialHold.ts`). */
export function readAhead(
  ahead: Ahead,
  mat: MaterialSurface,
  layers: MaterialLayers,
  worn?: WornProgram,
): Ahead {
  const row = surfaceRow(mat, layers, ahead.row, worn),
    { flags, features } = rowFeatures(row, undefined, layers.textures)
  ahead.flags = flags
  ahead.features = features
  ahead.emits = surfaceEmitsOrOccludes(mat)
  return ahead
}

/** Whether what a surface brings to its rows, read ahead (`ahead`), may draw them under another
 *  resolve class than `seen`'s, or displaced where they were not: the features of the class
 *  without geometry moved, what a geometry adds to it — the vertex colours, a second UV set —, the
 *  program of its graph (`sameProgram`: a graph built again to the same text moves none), its
 *  displacement (`FLAG_DISPLACED`, no class feature), or another shading model, whose class is the
 *  same and whose lit program is not (`litNeedsOf`), or an emission or an occlusion where it had
 *  none: the image's classes may not write that layer yet (`withEmissiveAo`). A colour or a factor
 *  moves none of these. */
export function classMayMove(seen: SurfaceSeen, ahead: Readonly<Ahead>) {
  const worn = seen.row,
    { row } = ahead
  return (
    ahead.features !== seen.features ||
    ((ahead.flags ^ seen.flags) & FLAG_DISPLACED) !== 0 ||
    row.vertexColors !== worn.vertexColors ||
    row.readsExtraUv !== worn.readsExtraUv ||
    row.shadingCode !== worn.shadingCode ||
    (ahead.emits && (seen.facts & FACT.emits) === 0) ||
    !sameProgram(row.graph, worn.graph)
  )
}

/**
 * What the rows and items of `mat` read of it beside its record, into `seen`: what it brings to
 * each row (`surfaceRow`), its flags' surface bits and its resolve class's features, as a row
 * without geometry has them (`rowFeatures`), and the program of its graph, whether its vertices are moved (`SurfaceRow.wpo`), and its facts. True when a former summary of it moved — a row of
 * it must be written again —, or when a blended or transmitting surface's record did (`changed`):
 * never on its `first`. `ahead` is what `mat` brings to its rows, `readAhead`'s answer and the
 * last read made — the table reads a written surface once —: the row ahead becomes the surface's
 * own, and the row the surface wore the one the next read fills.
 */
export function summarize(
  seen: SurfaceSeen,
  mat: MaterialSurface,
  ahead: Ahead,
  changed: boolean,
  first: boolean,
) {
  const offsetBefore = seen.row.wpo,
    { row, flags, features } = ahead,
    facts = factsOf(mat)
  const worn = seen.row
  seen.row = row
  ahead.row = worn
  const moved =
    !first &&
    (flags !== seen.flags ||
      features !== seen.features ||
      !sameProgram(row.graph, worn.graph) ||
      facts !== seen.facts ||
      seen.row.wpo !== offsetBefore ||
      (changed && blendedSurface(mat)))
  seen.flags = flags
  seen.features = features
  seen.facts = facts
  return moved
}
