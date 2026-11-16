/**
 * THE NUMBERED DEBUG VIEWS OF THE SAMPLED LIGHTING and how a view picks one: a setting (`sampledLightsVisualize`) or a diagnostic mode. Pure choices, no GPU.
 */
import type { DiagnosticMode } from '../../../../../sdk-core/src/diagnostic/views.ts'
import type { SampledLightsSettings } from '../../../lighting/lightSampling/parameters.ts'

/** The numbered views, as the shader reads them. */
export const VISUALIZE = {
  overview: 1,
  shadowCasters: 2,
  shadowCasterQuality: 3,
  denoiserOverview: 4,
  denoiserOverview2: 5,
  shadingConfidence: 6,
  framesAccumulated: 7,
  upsampleMask: 8,
  diffuseDemodulate: 9,
  specularDemodulate: 10,
  diffuseStdDev: 11,
  specularStdDev: 12,
  diffuseHistorySpatialStdDev: 13,
  specularHistorySpatialStdDev: 14,
  diffuseHistoryClamp: 15,
  specularHistoryClamp: 16,
} as const

const MODE_VIEW: Partial<Record<DiagnosticMode, number>> = {
  'sampled-lights-overview': VISUALIZE.overview,
  'sampled-lights-shadow-casters': VISUALIZE.shadowCasters,
  'sampled-lights-shadow-caster-quality': VISUALIZE.shadowCasterQuality,
}

/** The inputs of the light complexity view, as `sampledLightsVisualizeLightComplexity` numbers them. */
export const COMPLEXITY = {
  opaque: 1,
  hairStrands: 2,
  frontLayer: 3,
  volume: 4,
  translucentLightVolume: 5,
} as const

const MODE_COMPLEXITY: Partial<Record<DiagnosticMode, number>> = {
  'sampled-lights-complexity-opaque': COMPLEXITY.opaque,
  'sampled-lights-complexity-hair-strands': COMPLEXITY.hairStrands,
  'sampled-lights-complexity-front-layer': COMPLEXITY.frontLayer,
  'sampled-lights-complexity-volume': COMPLEXITY.volume,
  'sampled-lights-complexity-translucent-light-volume': COMPLEXITY.translucentLightVolume,
}

/** The input the light complexity view shows: the one the diagnostic mode names, else the setting's; 0 for none, and while the lighting is off. */
export const complexityTargetOf = (
  settings: Pick<SampledLightsSettings, 'sampledLights' | 'sampledLightsVisualizeLightComplexity'>,
  mode: DiagnosticMode,
) =>
  !settings.sampledLights
    ? 0
    : (MODE_COMPLEXITY[mode] ?? settings.sampledLightsVisualizeLightComplexity)

/** Whether the light complexity view draws `target`: the inputs whose weighing it replays, the surfaces and the nearest translucent layer. */
export const complexityDrawn = (target: number) =>
  target === COMPLEXITY.opaque || target === COMPLEXITY.frontLayer

/** The numbered view to show: the setting when it names one, else the one the diagnostic mode names; 0 for none. */
export const visualizeViewOf = (
  settings: Pick<SampledLightsSettings, 'sampledLights' | 'sampledLightsVisualize'>,
  mode: DiagnosticMode,
) =>
  !settings.sampledLights
    ? 0
    : settings.sampledLightsVisualize > 0
      ? settings.sampledLightsVisualize
      : (MODE_VIEW[mode] ?? 0)

/** Whether the view is one of the overviews: the tiles of other views over the image. */
export const isOverview = (view: number) =>
  view === VISUALIZE.overview ||
  view === VISUALIZE.denoiserOverview ||
  view === VISUALIZE.denoiserOverview2

/** Whether the view reads what the spatial filter's debug output holds: every numbered view paints the surface from it. */
export const readsSpatialDebug = (view: number) => view > 0

/** The layouts asked, by view: each made once (`overviewLayout`). */
const layouts = new Map<number, { tiles: readonly number[]; perRow: number }>()

/** The tiles of an overview in reading order (-1 an empty one) and the tiles of a row; one tile filling the image for a view that is no overview. Made once a view, read at each image. */
export function overviewLayout(view: number): { tiles: readonly number[]; perRow: number } {
  let layout = layouts.get(view)
  if (!layout) layouts.set(view, (layout = layoutOf(view)))
  return layout
}

function layoutOf(view: number): { tiles: readonly number[]; perRow: number } {
  const V = VISUALIZE
  if (view === V.overview) return { tiles: [V.shadowCasters, V.shadowCasterQuality], perRow: 3 }
  if (!isOverview(view)) return { tiles: [view], perRow: 1 }
  const tiles = [
    V.upsampleMask,
    V.diffuseDemodulate,
    V.specularDemodulate,
    V.diffuseHistoryClamp,
    V.shadingConfidence,
    -1,
    -1,
    V.specularHistoryClamp,
    V.framesAccumulated,
    -1,
    -1,
    V.diffuseStdDev,
    -1,
    -1,
    -1,
    V.specularStdDev,
  ]
  if (view === V.denoiserOverview2) {
    tiles[1] = V.diffuseHistorySpatialStdDev
    tiles[2] = V.specularHistorySpatialStdDev
  }
  return { tiles, perRow: 4 }
}

/** The margin, in pixels, around the tiles of an overview. */
const OVERVIEW_MARGIN = 4

/** The rectangle (x, y, width, height) of tile `index` of a layout of `perRow` tiles a row over an image of `size`, written into `into` (the
 *  caller's, kept from image to image); the whole image for a lone view. */
export function tileRect(
  size: readonly [number, number],
  index: number,
  perRow: number,
  single: boolean,
  into: [number, number, number, number] = [0, 0, 0, 0],
): readonly [number, number, number, number] {
  if (single) {
    into[0] = into[1] = 0
    into[2] = size[0]
    into[3] = size[1]
    return into
  }
  const w = Math.floor((size[0] - OVERVIEW_MARGIN * (perRow + 1)) / perRow)
  const h = Math.floor((size[1] - OVERVIEW_MARGIN * (perRow + 1)) / perRow)
  const cx = index % perRow
  const cy = Math.floor(index / perRow)
  into[0] = w * cx + OVERVIEW_MARGIN * (cx + 1)
  into[1] = h * cy + OVERVIEW_MARGIN * (cy + 1)
  into[2] = w
  into[3] = h
  return into
}

/** The shadow casters' label by whether their rays evaluated the masks (2) and were marched through the strands' voxels (1): written once. */
const CASTERS_LABELS = [0, 1, 2, 3].map(
  (k) => `Shadow Casters, Materials:${k >> 1}, FarField:0, HairVoxels:${k & 1}`,
)

/** The words written at the foot of a view; none for a view with no label. `materials` says the rays of the shadow casters evaluated the surfaces' masks and `hair` that they were also marched through the strands' voxels; the far field is never marched (0). */
export function visualizeLabel(view: number, materials = false, hair = false): string {
  const V = VISUALIZE
  switch (view) {
    case V.shadowCasters:
      return CASTERS_LABELS[(materials ? 2 : 0) + (hair ? 1 : 0)]!
    case V.shadowCasterQuality:
      return 'Shadow Caster Quality, Red - missing shadow caster, Blue - mismatching shadow caster'
    case V.shadingConfidence:
      return 'Shading Confidence'
    case V.framesAccumulated:
      return 'Num Frames Accumulated, Red - invalid history, Yellow - first frame'
    case V.upsampleMask:
      return 'Upsample Mask, Yellow - invalid pixels'
    case V.diffuseDemodulate:
      return 'Diffuse Demodulate'
    case V.specularDemodulate:
      return 'Specular Demodulate'
    case V.diffuseStdDev:
      return 'Diffuse Std Dev, Red - disocclusion, Blue - spatial filtering'
    case V.specularStdDev:
      return 'Specular Std Dev, Red - disocclusion, Blue - spatial filtering'
    case V.diffuseHistorySpatialStdDev:
      return 'Diffuse History Var, Blue - spatial filtering'
    case V.specularHistorySpatialStdDev:
      return 'Specular History Var, Blue - spatial filtering'
    case V.diffuseHistoryClamp:
      return 'Diffuse History Clamp'
    case V.specularHistoryClamp:
      return 'Specular History Clamp'
    default:
      return ''
  }
}
