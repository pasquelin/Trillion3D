import { clamp, lerp } from '../../../math/src/scalar/reals.ts'
import {
  ANY_NUMBER as ANY,
  contextReader,
  flagSetting as flag,
  INT32_MAX,
  INT32_RANGE,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/**
 * The run-time settings of the GPU cluster cut (`packages/sdk-browser/src/geometry/dag/`): its
 * occlusion in two passes, the culls it makes, how a temporally upscaled image's level of
 * detail follows the display, and how a GPU time budget coarsens its threshold. Run-time settings,
 * as `./settingRules.ts` says. The cut's threshold itself, the pixels per edge, is `pixelError`
 * (`../lod/policy.ts`).
 */

/** What a list's cap takes: a whole number of entries the cut's 32-bit counters and word
 *  addresses still name, two words an entry and every list behind the queues in one table. */
const LIST_ENTRIES: readonly [number, number] = [1, INT32_MAX]

/** The budget's default, 0: none — a budget of 0 or less turns the edge scale off. */
export const DEFAULT_CUT_EDGE_SCALE_BUDGET_MS = 0
/** The lowest scale's default, 30 % of the screen error's scale. */
export const DEFAULT_CUT_EDGE_SCALE_MIN_PERCENT = 30
/** The lowest scale in percent, from 1 to 100: the reference's own bounds. */
const EDGE_SCALE_PERCENT: readonly [number, number] = [1, 100]

/** The angles the field of view's scale of the draw distances is blended between: from 0 to 360
 *  degrees, the reference's own bounds. */
const FIELD_OF_VIEW_ANGLES: readonly [number, number] = [0, 360]

/** The cut's settings by field, each with the reference's default: two passes, every cull on — the
 *  draw distance's one (`cutDrawDistanceCulling`) culls an instance of an instanced mesh that names
 *  a distance, an object of its own is always culled by its distance (`./objectAbi.ts`,
 *  `DRAW_DISTANCE_SETTING`) —, distances at their own size (a secondary scale,
 *  `cutViewDistanceSecondaryScale`, 1, multiplies them only once `cutViewDistanceApplySecondaryScale`
 *  is on, which it is not; the distances of an object of its own also follow the view's field of
 *  view, from 45 to 90 degrees, at a scale of 1 at both ends), an upscaled image
 *  cut as its display with no shift, four times finer at most, no GPU time budget for the cut and
 *  its raster (`cutEdgeScaleBudgetMs`), which coarsens the screen error no further than to 30 % of
 *  its scale (`cutEdgeScaleMinPercent`), lists of 2 Mi nodes, 16 Mi candidate clusters and
 *  4 Mi visible clusters, and an orthographic view whose near and far plane are worked out from its
 *  box and angle (`cutViewOrthoAutoPlanes`, scaled by the size of a pixel for half-float depth
 *  and by its logarithm, from the half float's largest value, shifted by nothing), its origin then
 *  moving onto its near plane (`cutViewOrthoNearPlaneCorrection`), by its height above the ground
 *  where it frames no target (`cutViewOrthoCameraHeightAsViewTarget`), its range then starting at 0
 *  (`cutViewOrthoNearPlane`), and an image captured aside drawn four times over
 *  (`cutViewCaptureDelay`), its temporal pass accumulating them. */
export const CUT_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    cutTwoPassOcclusion: flag('cutTwoPassOcclusion', true),
    cutOcclusionCulling: flag('cutOcclusionCulling', true),
    cutFrustumCulling: flag('cutFrustumCulling', true),
    cutMinLodCulling: flag('cutMinLodCulling', true),
    cutDrawDistanceCulling: flag('cutDrawDistanceCulling', true),
    cutDistanceCullToSphereEdge: flag('cutDistanceCullToSphereEdge', true),
    cutViewDistanceScale: nonNegative('cutViewDistanceScale', 1),
    cutViewDistanceApplySecondaryScale: flag('cutViewDistanceApplySecondaryScale', false),
    cutViewDistanceSecondaryScale: nonNegative('cutViewDistanceSecondaryScale', 1),
    cutViewDistanceFovMinAngle: number('cutViewDistanceFovMinAngle', 45, FIELD_OF_VIEW_ANGLES),
    cutViewDistanceFovMinAngleScale: nonNegative('cutViewDistanceFovMinAngleScale', 1),
    cutViewDistanceFovMaxAngle: number('cutViewDistanceFovMaxAngle', 90, FIELD_OF_VIEW_ANGLES),
    cutViewDistanceFovMaxAngleScale: nonNegative('cutViewDistanceFovMaxAngleScale', 1),
    // The one setting read once, when the session opens: the project switch that picks the programs'
    // text (`../../../sdk-browser/src/gpu/core/clipDistances.ts`, `clippingFor`).
    cutClipPlane: flag('cutClipPlane', false),
    cutClipPlaneCulling: flag('cutClipPlaneCulling', true),
    cutViewFiltering: flag('cutViewFiltering', true),
    cutViewOrthoAutoPlanes: flag('cutViewOrthoAutoPlanes', true),
    cutViewOrthoAutoPlanesHalfFloat: flag('cutViewOrthoAutoPlanesHalfFloat', true),
    cutViewOrthoAutoPlanesScaleUnits: flag('cutViewOrthoAutoPlanesScaleUnits', true),
    cutViewOrthoAutoPlanesDepthScale: number('cutViewOrthoAutoPlanesDepthScale', -1, ANY),
    cutViewOrthoAutoPlanesShift: number('cutViewOrthoAutoPlanesShift', 0, ANY),
    cutViewOrthoNearPlaneCorrection: flag('cutViewOrthoNearPlaneCorrection', true),
    cutViewOrthoCameraHeightAsViewTarget: flag('cutViewOrthoCameraHeightAsViewTarget', true),
    cutViewOrthoNearPlane: number('cutViewOrthoNearPlane', 0, ANY),
    cutViewCaptureDelay: integer('cutViewCaptureDelay', 4, INT32_RANGE),
    cutLodBiasFollowsUpscale: flag('cutLodBiasFollowsUpscale', true),
    cutLodBiasOffset: number('cutLodBiasOffset', 0, ANY),
    cutLodBiasMin: number('cutLodBiasMin', -2, ANY),
    cutEdgeScaleBudgetMs: number('cutEdgeScaleBudgetMs', DEFAULT_CUT_EDGE_SCALE_BUDGET_MS, ANY),
    cutEdgeScaleMinPercent: number(
      'cutEdgeScaleMinPercent',
      DEFAULT_CUT_EDGE_SCALE_MIN_PERCENT,
      EDGE_SCALE_PERCENT,
    ),
    cutMaxNodes: integer('cutMaxNodes', 2 * 1048576, LIST_ENTRIES),
    cutMaxCandidateClusters: integer('cutMaxCandidateClusters', 16 * 1048576, LIST_ENTRIES),
    cutMaxVisibleClusters: integer('cutMaxVisibleClusters', 4 * 1048576, LIST_ENTRIES),
  }))()
/** What each quality level below the top writes of `cutViewDistanceScale`, the reference's own
 *  scalability levels: 0.4 at `smooth`, 0.6 at `balanced`, 0.8 at `fine`; `max` writes nothing, the
 *  scale 1 (`../runtime/qualityLevels.ts`). */
export const VIEW_DISTANCE_SCALE_LEVELS = { smooth: 0.4, balanced: 0.6, fine: 0.8 } as const
/** The field of one setting of the cut. */
export type CutField = keyof typeof CUT_RULES
/** The cut's settings as a host writes them, by their fields: each its value, or nothing for its
 *  default. */
export type CutOptions = SettingOptions<typeof CUT_RULES>
/** A cut setting a runtime's context holds, by its field and its one resolver. */
export const readCutSetting = /* @__PURE__ */ contextReader(CUT_RULES)
/** The factor every draw distance of a view is scaled by: `cutViewDistanceScale`, times
 *  `cutViewDistanceSecondaryScale` while `cutViewDistanceApplySecondaryScale` is on — the one
 *  product the cut, the rays' scene and the shadow casters read. */
export const viewDistanceFactor = (runtime: { readonly context: CutOptions }) =>
  readCutSetting(runtime, 'cutViewDistanceScale') *
  (readCutSetting(runtime, 'cutViewDistanceApplySecondaryScale')
    ? readCutSetting(runtime, 'cutViewDistanceSecondaryScale')
    : 1)

/** How near two scales are to be one scale (the reference's own tolerance, 10⁻⁸). */
const NEARLY_EQUAL = 1e-8

/** The scale the field of view `fov` (degrees, horizontal; 0 for an orthographic view) gives the
 *  draw distances of an object of its own: `minScale` at `minAngle` and below, `maxScale` at
 *  `maxAngle` and over, blended between; the one `maxScale` while the two scales are nearly the
 *  same. Equal angles with different scales make a step at that angle, where there is nothing to
 *  blend. */
function fieldOfViewDistanceScale(
  fov: number,
  { minAngle, minScale, maxAngle, maxScale }: FieldOfViewDistanceScale,
) {
  if (Math.abs(minScale - maxScale) <= NEARLY_EQUAL) return maxScale
  const t =
    maxAngle > minAngle
      ? (clamp(fov, minAngle, maxAngle) - minAngle) / (maxAngle - minAngle)
      : fov >= maxAngle
        ? 1
        : 0
  return lerp(minScale, maxScale, t)
}

/** The four settings the field of view's scale takes. */
type FieldOfViewDistanceScale = {
  minAngle: number
  minScale: number
  maxAngle: number
  maxScale: number
}

/** The factor the draw distances of an object of its own are scaled by in a view whose field of
 *  view is `fov`: `viewDistanceFactor`, times the field of view's scale
 *  (`cutViewDistanceFov…`) — what the rays' scene and the shadow casters read beside the cut. */
export const primitiveDistanceFactor = (runtime: { readonly context: CutOptions }, fov: number) =>
  viewDistanceFactor(runtime) *
  fieldOfViewDistanceScale(fov, {
    minAngle: readCutSetting(runtime, 'cutViewDistanceFovMinAngle'),
    minScale: readCutSetting(runtime, 'cutViewDistanceFovMinAngleScale'),
    maxAngle: readCutSetting(runtime, 'cutViewDistanceFovMaxAngle'),
    maxScale: readCutSetting(runtime, 'cutViewDistanceFovMaxAngleScale'),
  })
