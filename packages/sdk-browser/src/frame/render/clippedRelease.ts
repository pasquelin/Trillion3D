import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { VisRasterSet } from '../backend/state/vis.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import { releasePipelines } from '../../gpu/core/pipelineCache.ts'

/** The set of raster pipelines a mirror's view drew with, made apart (`clippedRaster.ts`), let go, its pipelines released (`releasePipelines`); none held after. */
export function releaseClipped(vis: Pick<WebgpuPagesRuntime['vis'], 'clipped'>) {
  const made = vis.clipped?.made
  if (made?.raster) releasePipelines(made.raster)
  vis.clipped = undefined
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
