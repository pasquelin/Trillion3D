// The thin water's door: what the renderer reads of it while its code may be absent — its
// row of the pass slots (`WATER_SLOT`); the predicates the frame, the lights and the shadows decide
// by (whether an image draws water, its depth ahead of the marking and that depth marked, the sun
// kept apart, its reflection's trace and front layer); where the camera stands against it
// (`waterViewOf`), which orders the sky, the fog and the layers about it; the bytes its targets
// cost and their release at a session's close; its exclusion volumes and their table, which the
// front layer and the object shadows bind; and what other owners' programs are built with — the
// blend program's water pipelines (its stage has a door of its own, `./stage/engine.ts`), the
// body's lane, the group and format the clouds and the front pass bind. Its code — the passes,
// their own programs, their groups and the view's uniform — is the `water` family's
// (`./passes/waterCode.ts`), fetched by the first image that may draw water; the surface its
// passes shaded is handed back on the pass frame (`PassFrame.water`).
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { notDrawn } from '../../placement/hidden.ts'
import type { DeclaredSurface } from '../../visibility/passes/shadeCensus.ts'
import { waterRuns } from './waterRuns.ts'
import { waterWanted } from './waterTargets.ts'

export { causticsStandIn } from './caustics/causticsStandIn.ts'
export { causticsReadWgsl, type CausticReadBindings } from './caustics/causticsReadWgsl.ts'
export {
  ripplesFit,
  frontRipplesGroup,
  frontRipplesLayout,
  waterRipplesOn,
} from './ripples/ripplesLent.ts'
export { RIPPLE_GROUP } from './ripples/layout.ts'
export { RIPPLE_FRONT_WGSL } from './ripples/ripplesWgsl.ts'
export { waterBytes } from './waterBytes.ts'
export { programAsks, withWaterBody } from './waterBodyLane.ts'
export {
  WATER_EXCLUSION_WGSL,
  waterTableLayout,
  type WaterSessionTable,
} from './waterExclusionTable.ts'
export {
  waterExclusionRevision,
  waterExclusionVolumes,
  waterTableGroup,
} from './waterExclusions.ts'
export { WATER_GROUP, WATER_SPECULAR_FORMAT } from './waterLayout.ts'
export { createWaterPipelines, type WaterPipelines } from './waterPipelines.ts'
export { waterFrontOf, waterTraces } from './waterReflection.ts'
export {
  disposeWaterTargets,
  waterDepthMarked,
  waterDepthPrepassWanted,
  waterFieldAsked,
  waterKeepsSun,
  waterWanted,
  type WaterTargets,
} from './waterTargets.ts'
export { onlyWater, onlyWaterFar, onlyWaterUnseen, waterShown } from './waterShown.ts'
export { waterViewOf } from './waterView.ts'

/** Whether a mesh the scene declares, not cut yet, is water. */
const isWater = ({ surface }: DeclaredSurface) => surface.water === true
const declaresWater = (rt: WebgpuPagesRuntime) =>
  !!rt.context.declared?.surfaces.some(isWater) && waterRuns(rt)

/** The water's row of the pass slots: its depth among the layers the sun's page marking reads where
 *  the marking reads it (`markedLayers`), its passes within the transparents, before the layers
 *  drawn over it (`inTransparents`), and, before the lit passes (`litPass`), the map of the caustics
 *  its sun's pass reads (`DirectLightResources.waterCaustics`), its to fill; wanted where the image may draw water under the module's word
 *  and the settings (`waterWanted`: the plan holds a water item, the module runs and
 *  `thinWater` is on, `waterRuns`); a SUPERSET of what
 *  its code draws, writes or asks — it opens no frame of water elsewhere (`openWaterFrame`), its
 *  depth, its velocity, its sun's masks and the surface the clouds read are all written inside that
 *  frame, and it asks its programs under the same word. No history nor metric: while
 *  its code is absent the image is drawn as one whose water's programs still compile — no water
 *  shaded, its depth not marked, what was held back for it laid without its flag. Its code is asked
 *  as the preparation starts where the scene holds water or declares some not cut yet (`early`),
 *  which the preparation waits for in the first case alone; the first image waits for it, a bounded
 *  time, where water stands in its view (`shows`, `../../frame/loop/firstImageWaits.ts`, #1745). */
export const WATER_SLOT: PassSlot = {
  family: 'water',
  points: ['markedLayers', 'inTransparents', 'litPass'],
  fills: ['waterCaustics'],
  term: 'waterRipples',
  early: (rt) => waterWanted(rt) || declaresWater(rt),
  shows: ({ blendState }, holds) =>
    blendState.waterItems.some(
      (item) => !notDrawn(item) && (!holds || !item.bounds || holds(item.bounds)),
    ),
  wanted: waterWanted,
}
