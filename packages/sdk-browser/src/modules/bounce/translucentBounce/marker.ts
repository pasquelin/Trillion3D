import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import { namedEntries } from '../../../gpu/core/computeBindings.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { NO_MARKERS, type PoolMarker } from '../../../lighting/bounce/pool/marks.ts'
import type { TranslucentBounceState } from './gpu.ts'
import { reflectionGroupOf } from './image.ts'
import { translucentBounceKernels } from './kernels.ts'
import { TRANSLUCENT_BOUNCE_GROUP } from '../../../lighting/translucentBounce/layout.ts'
import {
  translucencyCacheLight,
  translucentBounceSettings,
} from '../../../lighting/translucentBounce/settings.ts'
import { MARK_GI_BINDING } from './markWgsl.ts'
import { cellsRead, volumeRests } from './rest.ts'

/**
 * The marks a pool runs for the cells' probes (`MarkSurface.markers`): the cells' mark while the volume is made and reads the probe
 * cache (never at rest, `volumeRests`), of the pool that holds it: the world's (`'shared'`) or the volume's own (`'own'`), else none.
 *
 * WHEN IT RUNS. In the pool's pass (`encodePass`, `encodeDirectLights`), ahead of the update that consumes the marks, and AFTER the visibility passes of
 * this very image (`encodeVis.ts`: `encodeWebgpuVisibilityPasses` — the opaque depth in level 0 and the culling layer's farthest built from the whole
 * depth, `passes.ts` — then `encodeSurfaceLighting`): the cells are marked against this image's opaque depth. The mark reads the opaque depth and the
 * culling layer alone (`giVisible`, `hizOpaqueDepth`, `hizCellCullFarthest`), which the transparents' front pass and the combined pyramid's full build
 * (`encodeDepthPyramid`) leave as they are: nothing waits for them.
 *
 * WHAT IS THIS IMAGE'S, AND WHAT LAGS. The image has ONE submit (`submitColorCopy`), and every uniform is written with `queue.writeBuffer`,
 * which the queue runs before that submit's commands whatever the order the CPU wrote it in: the mark pass reads this image's frame of the
 * volume (`writeGiFrame`, written after the pool's pass is encoded), view of the lighting (`deferred.update`) and view of the reflections
 * (`writeFrame`). What the pool reads at ENCODE time is the volume's state as the image before left it: `marks` (a volume that starts or
 * stops marking does so one image later), its buffers (`held.resources`, replaced past a resize after the mark was
 * encoded: that image marks with the old frame buffer, retired after the submit — `retireDisposable` — and the old grid) and `published.grid`,
 * the extent of the dispatch, cut to the cells this image makes (`cellsRead`: the window the frame is written with; a grid that grew is marked whole from the next image; a grid that shrank is cut by `gi.grid` in the pass).
 */
export function translucentBounceMarkers(
  rt: WebgpuPagesRuntime,
  pool: 'shared' | 'own',
): readonly PoolMarker[] {
  const held = rt.gpu.translucentBounce
  return held?.marks === pool && held.resources && !volumeRests(rt, translucentBounceSettings(rt))
    ? held.markers
    : NO_MARKERS
}

/** The mark of the cells' probes (`PoolMarker`), its bind group made again only when the pool's buffers moved. */
export function markerOf(rt: WebgpuPagesRuntime, held: TranslucentBounceState): PoolMarker {
  const bound = createWebgpuBindIdentity(),
    window = new Uint32Array(4)
  let group: GPUBindGroup | undefined
  return {
    mark(pass, grid, marks) {
      const device = rt.gpu.device
      const kernels =
        device &&
        held.resources &&
        translucentBounceKernels(
          device,
          held.resources.coneFormat,
          translucencyCacheLight(rt, device, translucentBounceSettings(rt)),
        )
      const reflection = reflectionGroupOf(rt)
      if (!device || !kernels || !reflection || !held.resources) return
      const { frame } = held.resources
      bound.next[0] = frame
      bound.next[1] = grid
      bound.next[2] = marks
      bound.next[3] = kernels.mark.layout
      if (!group || bound.moved())
        group = device.createBindGroup({
          layout: kernels.mark.layout,
          entries: namedEntries(MARK_GI_BINDING, {
            frame: { buffer: frame },
            grid: { buffer: grid },
            marks: { buffer: marks },
          }),
        })
      const { grid: cells, shift } = held.published,
        [x, y, z] = cells
      cellsRead(window, rt, { x: x!, y: y!, shift })
      pass.setPipeline(kernels.mark.pipelines.markCells)
      pass.setBindGroup(0, group)
      pass.setBindGroup(1, reflection)
      pass.dispatchWorkgroups(
        ceilDiv(window[2]! - window[0]!, TRANSLUCENT_BOUNCE_GROUP),
        ceilDiv(window[3]! - window[1]!, TRANSLUCENT_BOUNCE_GROUP),
        Math.max(z!, 1),
      )
    },
  }
}
