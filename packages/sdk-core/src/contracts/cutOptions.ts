import { clamp, lerp } from '../../../math/src/scalar/reals.ts'
import {
  ANY_NUMBER as ANY,
  atOpen,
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
/** The lowest scale in percent, from 1 to 100. */
const EDGE_SCALE_PERCENT: readonly [number, number] = [1, 100]

/** The angles the field of view's scale of the draw distances is blended between: from 0 to 360
 *  degrees. */
const FIELD_OF_VIEW_ANGLES: readonly [number, number] = [0, 360]

/** The cut's settings by field: two passes, every cull on — the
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
    /** Whether each view's cut tests its cells, nodes and clusters against the previous image's
     *  depth pyramid, draws what it shows, then tests what it hid again against the pyramid of what
     *  it drew: what stays hidden is neither drawn nor streamed. false, or without a previous
     *  pyramid, one pass that occludes nothing. @defaultValue true */
    cutTwoPassOcclusion: flag('cutTwoPassOcclusion', true),
    /** Whether the cut's boxes are tested against the depth pyramid at all; false, nothing is
     *  occluded. @defaultValue true */
    cutOcclusionCulling: flag('cutOcclusionCulling', true),
    /** Whether the cut culls the cells, nodes and clusters outside the view. @defaultValue true */
    cutFrustumCulling: flag('cutFrustumCulling', true),
    /** Whether the cut culls a leaf too coarse for the threshold, its least own error showing even
     *  at its nearest; false, such a leaf is kept and streams its pages. @defaultValue true */
    cutMinLodCulling: flag('cutMinLodCulling', true),
    /** Whether the cut culls an instance of an instanced mesh (drawDistance with perInstance, in
     *  the compile job's object settings) when its bounds' centre lies nearer than the distance's
     *  min or farther than its max from the eye, and a group of 64 placements when none of its
     *  objects can be drawn at its distance; false, every instance is drawn at every distance.
     *  @defaultValue true */
    cutDrawDistanceCulling: flag('cutDrawDistanceCulling', true),
    /** Whether the cut measures an object's draw distance (drawDistance) to the edge of the sphere
     *  of its bounds — it is drawn while any part of the sphere lies within its distances — or,
     *  false, to the centre of its bounds; an object that names perInstance is always measured to
     *  its centre. @defaultValue true */
    cutDistanceCullToSphereEdge: flag('cutDistanceCullToSphereEdge', true),
    /** Scale every object's draw distance, min and max, is multiplied by: 2 doubles the distances,
     *  0 culls every object that names one; objects that name none are not affected. Takes a finite
     *  number of at least 0. @defaultValue 1 */
    cutViewDistanceScale: nonNegative('cutViewDistanceScale', 1),
    /** Whether the secondary view distance scale (cutViewDistanceSecondaryScale) multiplies the
     *  draw distances beside cutViewDistanceScale; false by default. @defaultValue false */
    cutViewDistanceApplySecondaryScale: flag('cutViewDistanceApplySecondaryScale', false),
    /** A second scale of the objects' draw distances, a finite number of at least 0 (default 1): an
     *  optional scale for a feature or a game mode that opts in. Takes a finite number of at least
     *  0. @defaultValue 1 */
    cutViewDistanceSecondaryScale: nonNegative('cutViewDistanceSecondaryScale', 1),
    /** The horizontal field of view, in degrees from 0 to 360 (default 45), at and under which the
     *  draw distances of the objects of their own are scaled by cutViewDistanceFovMinAngleScale; an
     *  orthographic view counts as 0. Takes a number from 0 to 360. @defaultValue 45 */
    cutViewDistanceFovMinAngle: number('cutViewDistanceFovMinAngle', 45, FIELD_OF_VIEW_ANGLES),
    /** Scale, a finite number of at least 0 (default 1), the draw distances of the objects of their
     *  own are multiplied by at the field of view cutViewDistanceFovMinAngle and under, beside
     *  cutViewDistanceScale; instances of an instanced mesh and the HLOD are not affected. Takes a
     *  finite number of at least 0. @defaultValue 1 */
    cutViewDistanceFovMinAngleScale: nonNegative('cutViewDistanceFovMinAngleScale', 1),
    /** The horizontal field of view, in degrees from 0 to 360 (default 90), at and over which the
     *  draw distances of the objects of their own are scaled by cutViewDistanceFovMaxAngleScale.
     *  Takes a number from 0 to 360. @defaultValue 90 */
    cutViewDistanceFovMaxAngle: number('cutViewDistanceFovMaxAngle', 90, FIELD_OF_VIEW_ANGLES),
    /** Scale, a finite number of at least 0 (default 1), the draw distances of the objects of their
     *  own are multiplied by at the field of view cutViewDistanceFovMaxAngle and over, beside
     *  cutViewDistanceScale; the one scale at every field of view where it equals
     *  cutViewDistanceFovMinAngleScale. Takes a finite number of at least 0. @defaultValue 1 */
    cutViewDistanceFovMaxAngleScale: nonNegative('cutViewDistanceFovMaxAngleScale', 1),
    // The one setting decided when the world opens: the project switch that picks the programs'
    // text (`../../../sdk-browser/src/gpu/core/clipDistances.ts`, `clippingFor`).
    /** The project switch of the clip plane, decided when the world opens (a write after it is
     *  refused by name, the value left as it was): a camera's clipPlane — a point of the plane and
     *  the normal toward the side that is drawn — clips what its view draws: the cut leaves out what
     *  lies wholly behind it, every pass that draws the scene's geometry cuts what straddles it, and
     *  the fog starts at it; off, a camera's clipPlane is read by nothing, its view drawn whole — a
     *  planar mirror's own view cuts at its plane in every world. @defaultValue false */
    cutClipPlane: atOpen(flag('cutClipPlane', false)),
    /** Whether the cut culls an object, a node or a cluster that lies wholly behind a view's clip
     *  plane, and flags the ones that straddle it for the raster's cut, where the view clips
     *  (cutClipPlane on); false, the cut tests nothing against the plane. A planar mirror's own view
     *  culls by its plane and flags what straddles it whatever this says. @defaultValue true */
    cutClipPlaneCulling: flag('cutClipPlaneCulling', true),
    /** Whether a view's lists apply: the objects a camera hides (hidden) are not drawn by its view,
     *  with everything under them, and, when it names showOnly, only the objects that list names,
     *  with what is under them, are — an empty list draws none; false, every view draws every
     *  object. @defaultValue true */
    cutViewFiltering: flag('cutViewFiltering', true),
    /** Whether an orthographic view works out its near and far plane itself from its box, its angle
     *  to the ground, its distance to the point it frames and the size of its picture (true, the
     *  default), and carries that point (the camera's viewTarget) into the shadows' clipmaps and
     *  the correction below; false, the view keeps the camera's near and far, and no target.
     *  @defaultValue true */
    cutViewOrthoAutoPlanes: flag('cutViewOrthoAutoPlanes', true),
    /** Whether the far plane of a view whose planes are worked out scales with the size of a pixel
     *  in the world, from the half float's largest depth, so a pass that downsizes depth in half
     *  floats keeps it (true, the default); false, the far plane follows the view's angle alone,
     *  the flatter the farther. @defaultValue true */
    cutViewOrthoAutoPlanesHalfFloat: flag('cutViewOrthoAutoPlanesHalfFloat', true),
    /** Whether that scale follows the logarithm of the pixel's size, which lets the far plane grow
     *  with the picture's reach up to the largest world (true, the default). @defaultValue true */
    cutViewOrthoAutoPlanesScaleUnits: flag('cutViewOrthoAutoPlanesScaleUnits', true),
    /** The depth, in metres, the half-float scale starts from where above 0, no more than the half
     *  float's largest (655.04 m); at 0 or under, the default, the half float's largest.
     *  @defaultValue -1 */
    cutViewOrthoAutoPlanesDepthScale: number('cutViewOrthoAutoPlanesDepthScale', -1, ANY),
    /** How far, in metres, a view whose planes are worked out has both shifted along the view:
     *  positive away from the origin, negative toward it, the range keeping its length (0, the
     *  default). @defaultValue 0 */
    cutViewOrthoAutoPlanesShift: number('cutViewOrthoAutoPlanesShift', 0, ANY),
    /** Whether an orthographic view moves its origin onto its near plane, so the origin is no
     *  farther from what is drawn than the range needs and the light resolved at the origin (the
     *  shadows' clipmaps) is resolved where the picture begins (true, the default). @defaultValue
     *  true */
    cutViewOrthoNearPlaneCorrection: flag('cutViewOrthoNearPlaneCorrection', true),
    /** Whether an orthographic view that frames no target moves its origin farther along the view
     *  by its own height above the ground (the lesser of that height and the box's half width), as
     *  the target it lacks (true, the default), the more the view looks straight down.
     *  @defaultValue true */
    cutViewOrthoCameraHeightAsViewTarget: flag('cutViewOrthoCameraHeightAsViewTarget', true),
    /** The near plane, in metres, an orthographic view's range starts at once its origin has moved
     *  (0, the default); the range keeps its length. @defaultValue 0 */
    cutViewOrthoNearPlane: number('cutViewOrthoNearPlane', 0, ANY),
    /** How many images an image captured aside (capture.surface, capture.buffer) draws of its view
     *  before it reads the last (4, the default; less than 1 reads as 1), the first being the one
     *  that finds its cut whole, so the effects that need images to converge have them. Takes a
     *  whole number from -2147483648 to 2147483647. @defaultValue 4 */
    cutViewCaptureDelay: integer('cutViewCaptureDelay', 4, INT32_RANGE),
    /** Whether an image the temporal pass reconstructs to a wider display is cut at the display's
     *  level of detail: its threshold divided by the width ratio; false, at the size it is drawn
     *  at. @defaultValue true */
    cutLodBiasFollowsUpscale: flag('cutLodBiasFollowsUpscale', true),
    /** Levels of detail an upscaled image's threshold is shifted by: multiplied by 2^offset past
     *  the width ratio. @defaultValue 0 */
    cutLodBiasOffset: number('cutLodBiasOffset', 0, ANY),
    /** Finest shift an upscaled image takes, in levels of detail: its threshold divided by 2^-min
     *  at most. @defaultValue -2 */
    cutLodBiasMin: number('cutLodBiasMin', -2, ANY),
    /** GPU time, in milliseconds, the cut and the raster of the main view — the passes that build
     *  the visibility buffer: selection, partition, Hi-Z and raster — are given (default 0, none; 0
     *  or less is none). @defaultValue 0 */
    cutEdgeScaleBudgetMs: number('cutEdgeScaleBudgetMs', DEFAULT_CUT_EDGE_SCALE_BUDGET_MS, ANY),
    /** The lowest scale, in percent from 1 to 100 (default 30), the budget cutEdgeScaleBudgetMs
     *  takes the screen error of the cut to: its threshold is divided by the scale, so 30 allows up
     *  to 3.33 times the pixels per edge. Takes a number from 1 to 100. @defaultValue 30 */
    cutEdgeScaleMinPercent: number(
      'cutEdgeScaleMinPercent',
      DEFAULT_CUT_EDGE_SCALE_MIN_PERCENT,
      EDGE_SCALE_PERCENT,
    ),
    /** Most hierarchy nodes one pass of the cut opens, rounded down to a multiple of 16: past it,
     *  the nodes left and their subtrees are dropped, what fits is drawn and an overflow warning
     *  names its high-water mark. Takes a whole number from 1 to 2147483647. @defaultValue
     *  2097152 */
    cutMaxNodes: integer('cutMaxNodes', 2 * 1048576, LIST_ENTRIES),
    /** Most candidate clusters one cut lists, both passes' and those the previous image's pyramid
     *  hid, rounded down to a multiple of 64: past it, the clusters left are neither tested nor
     *  drawn, and an overflow warning names its high-water mark. Takes a whole number from 1 to
     *  2147483647. @defaultValue 16777216 */
    cutMaxCandidateClusters: integer('cutMaxCandidateClusters', 16 * 1048576, LIST_ENTRIES),
    /** Most clusters one cut draws, both passes: past it, the clusters left are not drawn, and an
     *  overflow warning names its high-water mark. Takes a whole number from 1 to 2147483647.
     *  @defaultValue 4194304 */
    cutMaxVisibleClusters: integer('cutMaxVisibleClusters', 4 * 1048576, LIST_ENTRIES),
  }))()
/** What each quality level below the top writes of `cutViewDistanceScale`: 0.4 at `smooth`, 0.6 at
 *  `balanced`, 0.8 at `fine`; `max` writes nothing, the scale 1 (`../runtime/qualityLevels.ts`). */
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

/** How near two scales are to be one scale. */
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
