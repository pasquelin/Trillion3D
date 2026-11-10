import type { PageRec } from '../../geometry/selection/types.ts'
import { createShadeCensus } from '../../visibility/passes/shadeCensus.ts'
import type { ShadeClasses } from '../../visibility/passes/shadePipelines.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { followGraphRasters } from '../../frame/prepare/lateGraphs.ts'

/**
 * @internal THE ENTRY OF AN OBJECT INTO THE GPU SCENE WAITS FOR ITS RESOLVE CLASSES, as a render proxy is
 * not created while the pipeline states it will draw with still precache. A source joining the
 * session (`joinCatalogued`) has no placement, no caster and no card — it is in no table of the
 * visibility, the shadow maps or the surface cache — until the pipelines of the classes its pages
 * are shaded by are compiled, the image's and the cards' (`compiledClasses`); then it enters, by
 * the usual way in, and the view is drawn with it. The frames are not held meanwhile: the object
 * does not exist for them, and a mesh that wore something else draws as it did until its new row
 * draws (`../../session/world/seats.ts`, `handOver`).
 *
 * The classes of its graphs are among them. A graph's class is a program over the session's
 * rasters — the cutouts and vertex offsets of the programs its surfaces wear —: a graph whose
 * outputs they do not hold joins them first, its modules made again as a graph the session's
 * surfaces came to wear is (`followGraphRasters`), and its classes are made over them. A class a
 * material changed into after the object joined is asked by the frames, which are held on it.
 *
 * A class the device refuses to compile does not keep the object out for ever: it enters, its
 * surfaces unshaded (`dispatchClasses` skips a class that is not compiled), the refusal said
 * once by the frames (`takeRefusals`).
 */
export async function compiledClasses(
  classes: Pick<ShadeClasses, 'of' | 'cards'> | undefined,
  keys: readonly number[],
  withCards: boolean,
) {
  if (!classes) return
  const cards = withCards ? classes.cards() : undefined
  await Promise.allSettled(
    keys.flatMap((key) => [classes.of(key).prepare(), ...(cards ? [cards.of(key).prepare()] : [])]),
  )
}

/** The classes of the opaque `pages` of a source about to join, compiled before it does: its
 *  graphs' over the session's rasters once those hold their cutouts and offsets. */
export async function objectClassesCompiled(rt: WebgpuPagesRuntime, pages: readonly PageRec[]) {
  const { vis, gpu } = rt
  if (!vis.shadeClasses || !gpu.device) return
  const joining = createShadeCensus(pages, vis.geometryBlocks, vis)
  followGraphRasters(rt, gpu.device, joining)
  await vis.rasterRebuild
  return compiledClasses(vis.shadeClasses, joining.keys, !!rt.surfaceCache)
}
