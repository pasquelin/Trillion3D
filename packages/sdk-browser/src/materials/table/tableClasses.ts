/**
 * THE CLASSES A SURFACE'S ROWS CARRY, AS THE MATERIAL TABLE HOLDS THEM: what a census of the
 * session's surfaces reads (`tableRows`), and what tells the table the classes a value written in
 * place moves a surface's rows into, and whether they landed (`sessionClasses`) — the classes worn
 * drawn with the record worn until then, no frame held on their compile (`materialHold.ts`).
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { ClassKeys, RowOf } from '../../visibility/passes/shadeCensus.ts'
import { classesLanded } from '../../lighting/deferred/fullscreen.ts'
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

/** Whether the rasters the frames draw with hold the programs of the graphs `surfaces` wear, the
 *  set holding them made aside where not (`../../frame/prepare/lateGraphs.ts`, `graphRastersHeld`). */
export type RastersHeld = (surfaces: readonly MaterialSurface[]) => boolean

/**
 * The session's classes as the material table asks them (`TableClasses`): the classes a surface's
 * rows draw under once they carry a row read ahead and not carrying the row worn, on each geometry
 * the census counts the surface worn on (`ShadeCensus.keysAs`); whether they landed, each started
 * off the thread in the set the frames draw with — the imprints' twins where a cache stands, the
 * displaced pipelines where the session tessellates (`displacementOn`: its module runs and its
 * setting is on), as the frame entry asks them for the rows it
 * finds (`../../frame/loop/framePipelines.ts`) —, never asked: no frame waits on them. Before them,
 * the rasters must hold the programs of the moving surfaces' graphs (`rastersHeld`): a class of a
 * graph is made over them, and a row that carried a program they lack would be drawn without its
 * cutout; none is started until they do, and the set found holding them is not read again while it
 * stands (`RastersFound`). Asked at a write and at each `follow` while a record is held.
 */
export const sessionClasses = (rt: WebgpuPagesRuntime, rastersHeld: RastersHeld): TableClasses => ({
  added(mat, worn, ahead, waits) {
    const census = rt.vis.shadeCensus
    if (!census) return
    census.keysAs(mat, worn, WORN)
    census.keysAs(mat, ahead, AHEAD)
    for (const key of AHEAD.keys) addOnce(waits.keys, WORN.keys, key)
    for (const key of AHEAD.displaced) addOnce(waits.displaced, WORN.displaced, key)
  },
  landed(waits) {
    const classes = rt.vis.shadeClasses
    if (!classes) return true
    const { surfaces } = waits,
      { rasters } = rt.vis
    if (surfaces?.length && waits.rastersFound !== rasters) {
      if (!rastersHeld(surfaces)) return false
      waits.rastersFound = rasters
    }
    let landed = classesLanded(
      classes,
      waits.keys,
      rt.surfaceAtlas ? classes.imprints() : undefined,
    )
    const { displaced } = waits
    if (displaced.length && displacementOn(rt))
      for (let at = 0; at < displaced.length; at++)
        if (classes.displaced(displaced[at]).start().pending) landed = false
    return landed
  },
})
