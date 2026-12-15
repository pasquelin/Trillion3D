import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { VisRasterSet } from '../backend/state/vis.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import { releasePipelines } from '../../gpu/core/pipelineCache.ts'
import { RetryRow } from '../../lighting/deferred/fullscreen.ts'

/** The refusals in a row of each session's set made apart (`clippedRaster.ts`, `askClipped`), its waits growing. */
const rows = new WeakMap<object, RetryRow>()

/** The row of refusals of `vis`'s sets made apart, made with its first. */
export function refusalRow(vis: object) {
  let row = rows.get(vis)
  if (!row) rows.set(vis, (row = new RetryRow()))
  return row
}

/** A set made apart for `vis` landed — asked (`askClipped`) or swapped in (`clippedAside`) —, or let go for good: the
 *  next refusal starts a row, its wait the shortest again. */
export const clippedLanded = (vis: object) => void rows.delete(vis)

/** The set `vis` holds, made apart, let go, its pipelines released (`releasePipelines`), the row of its refusals kept:
 *  the set asked again in its place (`askClipped`), whose refusal goes on that row. */
export function letClippedGo(vis: Pick<WebgpuPagesRuntime['vis'], 'clipped'>) {
  const made = vis.clipped?.made
  if (made?.raster) releasePipelines(made.raster)
  vis.clipped = undefined
}

/** The set of raster pipelines a mirror's view drew with, made apart (`clippedRaster.ts`), let go for good, its
 *  pipelines released; none held after, and the row of its refusals ended (`clippedLanded`). */
export function releaseClipped(vis: Pick<WebgpuPagesRuntime['vis'], 'clipped'>) {
  letClippedGo(vis)
  clippedLanded(vis)
}

/** The mirror's set cut at its plane made again over the graph outputs `next`, beside the session's
 *  (`../prepare/lateGraphs.ts`, `rastersOver`), by `build`, where one is held: `swap` puts it in the place of the one
 *  held, that one let go — or lets it go where the mirror came to cut another way meanwhile, or let its set go —, `drop`
 *  lets it go. Swapped in with the session's, the mirror never draws with outputs its set was not made over. A refusal
 *  refuses no graph, none made: the mirror asks its own again (`clippedRasterReady`). Never rejects. */
export async function clippedAside(
  vis: WebgpuPagesRuntime['vis'],
  next: WebgpuPagesRuntime['vis']['rasters'],
  build: (clipping: Clipping) => Promise<VisRasterSet & { raster: object }>,
) {
  const clipping = vis.clipped?.clipping
  const made = clipping ? await build(clipping).catch(() => undefined) : undefined
  return {
    drop: () => void (made && releasePipelines(made.raster)),
    swap() {
      if (!made) return
      if (vis.clipped?.clipping !== clipping) return releasePipelines(made.raster)
      releaseClipped(vis)
      vis.clipped = { clipping: clipping!, rasters: next, made }
    },
  }
}
