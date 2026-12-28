// THE TRACED REFLECTIONS' CODE, the `reflections` family (`session/host/families.ts`): the trace of
// an image's reflections — the tiles' classification, the screen and scene stages and their hardware
// twin, the meshes' fields stage, the hit shading's own passes, the probe cache's stage, the
// accumulation and the last filter — and the see-through surfaces drawn by rays, their kernels and
// their following of the surface atlas's light format — called where the renderer called them before
// they moved, through the door's reading of the family (`./engine.ts`, `reflectionsCode`, none while
// the module is off): the trace over the view the image staged (`traceReflections`), the grids'
// keeping windows folded at the end of every image (`keepReflectionGrids`), the traced translucency
// among the transparents (`encodeTracedTranslucency`) and the kernels following the light format
// (`followReflectionLight`) —; the kernels' ask (`askReflectionKernels`) and the stop's release
// (`releaseReflections`), as the pass slots call them once the family arrived
// (`frame/slots/run.ts`). What the frame reads of a view's reflection whatever the trace does — the
// view, its target, its lit image, the depth pyramid, the front layer, the trace's records — is the
// lighting's (`lighting/reflections/`): while this is absent the view is staged and traced by none.
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { closureFlagsLanded } from '../../lighting/reflections/closureFlags.ts'
import { closureClassifyLanded } from './trace/closureClassify.ts'
import { askReflectionKernels } from './reflectionStages.ts'
import { releaseReflections } from './release.ts'

export { followReflectionLight } from './reflectionStages.ts'
export { keepReflectionGrids, traceReflections } from './traceFrame.ts'
export { encodeTracedTranslucency } from './translucency/stage.ts'

export const passSlot: PassSlotCode = {
  // The trace's kernels, at each frame's entry after the preparation and once at its end, once the
  // programs the first image binds landed (`startSlotsAhead`): no image waits for them, the first
  // one included — it draws untraced until they landed (#1677).
  ask: askReflectionKernels,
  // What the trace runs for the closures past the first (`closuresTraced`): none until its own
  // kernels landed, nor for an image that traces none.
  closuresLanded({ vis, run }, device) {
    const stages = vis.reflectionPipelines
    if (!stages) return true
    const flagged = closureFlagsLanded(device, run.gate)
    return closureClassifyLanded(device, stages.group, run.gate) && flagged
  },
  // The module's stop and the session's close: every view's grids and traced translucency given
  // back, retired.
  release: releaseReflections,
}
