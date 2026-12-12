import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { ClippedRaster, VisRasterSet } from '../backend/state/vis.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import { releasePipelines } from '../../gpu/core/pipelineCache.ts'
import { releaseClipped } from './clippedRelease.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { RetryRow, refusedFinal } from '../../lighting/deferred/fullscreen.ts'
import { visRasterOver } from '../prepare/lateGraphs.ts'
import { viewClipping } from './viewClip.ts'

/**
 * THE RASTER'S PIPELINES THE DRAWN VIEW DRAWS WITH: the session's (`WebgpuVisState`), made with its project switch
 * (`cutClipPlane`), for every view that cuts at its plane as the session does; for a view that cuts while the session's
 * do not — a planar mirror's (`viewClipping`) —, a set made apart for it (`WebgpuVisState.clipped`), asked by its first
 * image, compiled behind the images, made again with the session's when the graph outputs change and swapped in with it
 * (`../prepare/lateGraphs.ts`, `rastersOver`), asked by the mirror's frame (`clippedRasterReady`) when the way to cut
 * changes or that making refused it. A read alone, asked nothing: until one lands a mirror's view draws nothing, and its
 * landing draws the views again (`CAUSE.reflectionPrograms`). A scene with no mirror never asks one: its programs are
 * the session's alone.
 */
export function drawnRaster(
  rt: Pick<WebgpuPagesRuntime, 'setup' | 'views' | 'gpu' | 'vis'>,
): VisRasterSet {
  return viewClipping(rt) === rt.setup.clipping ? rt.vis : (rt.vis.clipped?.made ?? rt.vis)
}

/** Whether a view that cuts at its plane as `clipping` says draws with a set cut so: the session's where it cuts
 *  so (none asked: any), else the set made apart over the graph outputs in place once it landed — asked here where
 *  none is held for them. A planar mirror's view draws nothing until it is (`drawMirrored`): nothing rather than
 *  an image of what lies under its plane. */
export function clippedRasterReady(
  rt: Pick<WebgpuPagesRuntime, 'setup' | 'gpu' | 'vis' | 'run' | 'diag'>,
  clipping: Clipping | undefined,
  build: typeof visRasterOver = visRasterOver,
) {
  if (!clipping || clipping === rt.setup.clipping) return true
  const held = rt.vis.clipped
  if (held?.clipping !== clipping || held.rasters !== rt.vis.rasters)
    askClipped(rt, clipping, build)
  return !!rt.vis.clipped?.made
}

/** The refusals in a row of each session's set made apart (`askClipped`), its waits growing (`RetryRow`). */
const rows = new WeakMap<object, RetryRow>()

/** The set made apart for `clipping` over the session's graph outputs, asked of `build`: the one it replaces let go,
 *  a set that lands once another was asked let go too, a refusal said once in a row as the mirror's — one that may
 *  pass asked again once its wait is over (`RetryRow`, its landing drawing the views again), one for good held as it
 *  is, asked again only over other graph outputs. */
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
      rows.get(rt.vis)?.landed()
      held.made = made
      rt.run.gate.resourcesChanged(CAUSE.reflectionPrograms)
    },
    (error: unknown) => {
      if (rt.vis.clipped !== held) return
      // One for good stays held: asked again only over other graph outputs (`clippedRasterReady`).
      if (refusedFinal(error, device))
        return rt.diag.diagnosticFailure('planar-reflection-failed', error)
      // Let go, the next draw asks it again; the wait over, the views are drawn again to ask it.
      const retry = () => {
        if (rt.vis.clipped !== held) return
        rt.vis.clipped = undefined
        rt.run.gate.resourcesChanged(CAUSE.reflectionPrograms)
      }
      held.retry = retry
      if (rowOf(rt.vis).refused(retry, () => {})) rt.diag.diagnosticFailure('planar-reflection-failed', error)
    },
  )
}

/** The row of refusals of `vis`'s sets made apart, made with its first. */
function rowOf(vis: object) {
  let row = rows.get(vis)
  if (!row) rows.set(vis, (row = new RetryRow()))
  return row
}
