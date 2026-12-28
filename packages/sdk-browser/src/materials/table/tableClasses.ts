/**
 * THE CLASSES A SURFACE'S ROWS CARRY, AS THE MATERIAL TABLE HOLDS THEM: what a census of the
 * session's surfaces reads (`tableRows`), and what tells the table the classes a value written in
 * place moves a surface's rows into, and whether they landed (`sessionClasses`) — the classes worn
 * drawn with the record worn until then, no frame held on their compile (`materialHold.ts`).
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { ClassKeys, RowOf } from '../../visibility/passes/shadeCensus.ts'
import type { ShadeClasses } from '../../visibility/passes/shadePipelines.ts'
import { classLanded, classesLanded } from '../../lighting/deferred/fullscreen.ts'
import { surfaceEmitsOrOccludes } from '../surface/surfaceEmission.ts'
import { litNeedsOf, litNeedsPending } from '../../frame/prepare/surfacePrograms.ts'
import { displacedKeys } from '../../visibility/tessellation/prismFrame.ts'
import { displacementOn } from '../../modules/displacement/engine.ts'
import type { TableClasses } from './materialHold.ts'
import type { MaterialSurface } from './materialRecord.ts'

/** What each surface brings to its rows as the material table holds it (`SurfaceSeen.row`): what
 *  the rows wear, the values a write in place holds them from not among it until the classes they
 *  move into landed. What a census reads the classes the rows carry by (`RowOf`). */
export const tableRows =
  (vis: WebgpuPagesRuntime['vis']): RowOf =>
  (surface) =>
    vis.materialTable.surface(surface, vis).row

/** The classes a surface's rows draw under, worn and read ahead, refilled in place by each ask. */
const WORN: ClassKeys = { keys: [], displaced: [] },
  AHEAD: ClassKeys = { keys: [], displaced: [] }

/** `key` pushed onto `into` where neither `worn` nor `into` holds it already. */
function addOnce(into: number[], worn: readonly number[], key: number) {
  if (!worn.includes(key) && !into.includes(key)) into.push(key)
}

/** What the table asks the rasters the frames draw with of the graphs `surfaces` wear
 *  (`../../frame/prepare/lateGraphs.ts`): whether they hold their programs, the set holding them
 *  made aside where not (`graphRastersHeld`), and whether the device refused one of them, which no
 *  set will hold (`graphsRefused`). */
export type TableRasters = {
  held(surfaces: readonly MaterialSurface[]): boolean
  refused(surfaces: readonly MaterialSurface[]): boolean
}

/** Whether the classes that write the emission-and-occlusion layer landed, where `waited` on,
 *  those of its displaced surfaces with them: the set the frames switch to at the entry that finds
 *  it whole (`askShadeClasses`, `classSetLanded`), where the image writes none. */
function layerLanded(rt: WebgpuPagesRuntime, classes: ShadeClasses, waited: boolean) {
  const keys = !waited || rt.vis.writesEmissiveAo ? undefined : rt.vis.shadeCensus?.keys
  if (!keys) return true
  const layered = classes.withEmissiveAo(),
    { device } = rt.gpu,
    { gate } = rt.run
  let landed = classesLanded(layered, keys, undefined, device, gate)
  for (const key of displacedKeys(rt))
    landed = classLanded(layered.displaced(key), device, gate) && landed
  return landed
}

/**
 * The session's classes as the material table asks them (`TableClasses`): the classes a surface's
 * rows draw under once they carry a row read ahead and not carrying the row worn, on each geometry
 * the census counts the surface worn on (`ShadeCensus.keysAs`); whether they landed, each started
 * off the thread in the set the frames draw with — the imprints' twins where a cache stands, the
 * displaced pipelines where the session tessellates (`displacementOn`: its module runs and its
 * setting is on), as the frame entry asks them for the rows it
 * finds (`../../frame/loop/framePipelines.ts`) —, never asked: no frame waits on them. Before them,
 * the rasters must hold the programs of the moving surfaces' graphs (`TableRasters.held`): a class
 * of a graph is made over them, and a row that carried a program they lack would be drawn without
 * its cutout; none is started until they do, and the set found holding them is not read again while
 * it stands (`RastersFound`). Where the device refused one, the hold ends on the program worn
 * (`refused`). Asked at a write and at each `follow` while a record is held.
 */
export const sessionClasses = (rt: WebgpuPagesRuntime, rasters: TableRasters): TableClasses => ({
  added(mat, worn, ahead, waits) {
    const census = rt.vis.shadeCensus
    if (!census) return
    census.keysAs(mat, worn, WORN)
    census.keysAs(mat, ahead, AHEAD)
    // Opaque rows alone: a transparent page is lit by its blend program.
    if (AHEAD.keys.length || AHEAD.displaced.length) {
      waits.lit |= litNeedsOf(rt, mat)
      waits.layer ||= !rt.vis.writesEmissiveAo && surfaceEmitsOrOccludes(mat)
    }
    for (const key of AHEAD.keys) addOnce(waits.keys, WORN.keys, key)
    for (const key of AHEAD.displaced) addOnce(waits.displaced, WORN.displaced, key)
  },
  landed(waits) {
    const classes = rt.vis.shadeClasses
    if (!classes) return true
    const { surfaces } = waits,
      inPlace = rt.vis.rasters
    if (surfaces.length && waits.rastersFound !== inPlace) {
      if (!rasters.held(surfaces)) return false
      waits.rastersFound = inPlace
    }
    // On the ledger as programs swapped in: a page's read waits for them, the image it takes holding
    // the values written.
    const { device } = rt.gpu,
      gate = rt.run.gate,
      { displaced } = waits
    let landed = classesLanded(
      classes,
      waits.keys,
      rt.surfaceAtlas ? classes.imprints() : undefined,
      device,
      gate,
    )
    if (displaced.length && displacementOn(rt))
      for (let at = 0; at < displaced.length; at++)
        if (!classLanded(classes.displaced(displaced[at]), device, gate)) landed = false
    if (!layerLanded(rt, classes, waits.layer)) landed = false
    return !litNeedsPending(rt, waits.lit) && landed
  },
  refused: ({ surfaces }) => surfaces.length > 0 && rasters.refused(surfaces),
})
