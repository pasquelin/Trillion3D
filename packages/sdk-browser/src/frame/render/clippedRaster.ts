import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { ClippedRaster, VisRasterSet } from '../backend/state/vis.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import { releasePipelines } from '../../gpu/core/pipelineCache.ts'
import { releaseClipped } from './clippedRelease.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { visRasterOver } from '../prepare/lateGraphs.ts'
import { viewClipping } from './viewClip.ts'

/**
 * THE RASTER'S PIPELINES THE DRAWN VIEW DRAWS WITH: the session's (`WebgpuVisState`), made with its project switch
 * (`cutClipPlane`), for every view that cuts at its plane as the session does; for a view that cuts while the session's
 * do not — a planar mirror's (`viewClipping`) —, a set made apart for it (`WebgpuVisState.clipped`), asked by its first
 * image, compiled behind the images, made again with the session's when the graph outputs change and swapped in with it
 * (`../prepare/lateGraphs.ts`, `rastersOver`), asked again here when the way to cut changes or that making refused it.
 * Until one lands the view draws with the session's, uncut, and its landing draws the views again
 * (`CAUSE.reflectionPrograms`). A scene with no mirror never asks one: its programs are the session's alone.
 */
export function drawnRaster(
  rt: Pick<WebgpuPagesRuntime, 'setup' | 'views' | 'gpu' | 'vis' | 'run' | 'diag'>,
  build: typeof visRasterOver = visRasterOver,
): VisRasterSet {
  const clipping = viewClipping(rt)
  if (clipping === rt.setup.clipping) return rt.vis
  const held = rt.vis.clipped
  if (clipping && (held?.clipping !== clipping || held.rasters !== rt.vis.rasters))
    askClipped(rt, clipping, build)
  return rt.vis.clipped?.made ?? rt.vis
}

/** The set made apart for `clipping` over the session's graph outputs, asked of `build`: the one it replaces let go,
 *  a set that lands once another was asked let go too, a refusal said once as the mirror's. */
function askClipped(
  rt: Pick<WebgpuPagesRuntime, 'gpu' | 'vis' | 'run' | 'diag'>,
  clipping: Clipping,
  build: typeof visRasterOver,
) {
  const device = rt.gpu.device
  if (!device) return
  releaseClipped(rt.vis)
  const held: ClippedRaster = { clipping, rasters: rt.vis.rasters }
  rt.vis.clipped = held
  build(rt as WebgpuPagesRuntime, device, held.rasters, clipping).then(
    (made) => {
      if (rt.vis.clipped !== held) return releasePipelines(made.raster)
      held.made = made
      rt.run.gate.resourcesChanged(CAUSE.reflectionPrograms)
    },
    (error: unknown) => {
      if (rt.vis.clipped === held) rt.diag.diagnosticFailure('planar-reflection-failed', error)
    },
  )
}
