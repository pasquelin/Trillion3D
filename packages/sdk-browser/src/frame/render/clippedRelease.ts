import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { releasePipelines } from '../../gpu/core/pipelineCache.ts'

/** The set of raster pipelines a mirror's view drew with, made apart (`clippedRaster.ts`), let go, its pipelines released (`releasePipelines`); none held after. */
export function releaseClipped(vis: Pick<WebgpuPagesRuntime['vis'], 'clipped'>) {
  const made = vis.clipped?.made
  if (made?.raster) releasePipelines(made.raster)
  vis.clipped = undefined
}
