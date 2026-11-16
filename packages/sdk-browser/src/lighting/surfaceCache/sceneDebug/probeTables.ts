import type { ScreenProbeValues } from '../../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import type { DiagnosticMode } from '../../../../../sdk-core/src/diagnostic/views.ts'
import {
  VISUALIZE_HISTORY_MODES,
  VISUALIZE_MODE,
  VISUALIZE_SCENE_ALIASES,
} from '../visualizeModes.ts'
import type { PoolStats } from '../../bounce/pool/marks.ts'
import {
  INTEGRATE_TILE_COUNTS_AT,
  INTEGRATE_TILE_MODE_COUNT,
} from '../../bounce/screen/screenProbeLayout.ts'

/**
 * THE PROBES' DEBUG TABLES over the display image, and how a view picks one: a setting (`screenProbeRadianceCacheStats`, `screenProbeGatherDebug`, `screenProbeTileDebugMode`) or a
 * diagnostic mode. The words of the tables from the counters the passes already keep (the pool's statistics, the placement's count of adaptive probes, the integration's counts of tiles),
 * no GPU.
 */

/** The settings a probe debug view reads, by name: what the debug views' row reads of the
 *  context where the session holds no store of them (`../../../modules/instruments/wanted.ts`). */
export const PROBE_DEBUG_FIELDS = [
  'screenProbeRadianceCacheStats',
  'screenProbeGatherDebug',
  'screenProbeTileDebugMode',
  'screenProbeGatherDebugProbePlacement',
  'screenProbeGatherVisualizeTraces',
  'screenProbeGatherVisualizeTracesFreeze',
  'visualizeUseShaderPrintForTraces',
  'visualizeToneMap',
  'visualizeMode',
  'visualizeSurfaceCacheFeedback',
  'reflectionVisualizeTraces',
  'radianceCacheVisualize',
  'radianceCacheVisualizeRadiusScale',
  'radianceCacheVisualizeClipmapIndex',
  'visualizeSceneTraceRadianceCache',
  'visualizeHiResSurface',
  'visualizeMinTraceDistance',
  'visualizeMaxTraceDistance',
  'visualizeHardwareRayTracing',
  'visualizeCullingMode',
  'debugCursorX',
  'debugCursorY',
] as const

/** The settings a probe debug view reads. */
export type ProbeDebugValues = Pick<ScreenProbeValues, (typeof PROBE_DEBUG_FIELDS)[number]>

/** What the image shows of the probes: the world's probes update statistics, the count of screen probes, the tiles of the integration by mode, where the screen probes stand (0 nowhere, 1 all, 2 the adaptive ones, 3 their points and normals). */
export interface ProbeDebug {
  radianceCacheStats: boolean
  gatherCounters: boolean
  tileStats: boolean
  placement: 0 | 1 | 2 | 3
  /** The rays of the probe nearest to the cursor, whether they stay as they were at the last image that updated them, whether the opaque depth hides them, and whether their colour is the light seen through the composition's table. */
  traces: boolean
  tracesFrozen: boolean
  tracesDepthTested: boolean
  tracesTonemapped: boolean
  /** The reflection ray of the pixel under the cursor. */
  reflectionTraces: boolean
  /** The table of the material of the pixel under the cursor (the mode alone shows it). */
  materialProperties: boolean
  /** The spheres at the world's probes: what they show (0 none, 1 the light, 2 the share of rays that left the scene), their size as a multiple of 5% of the cell, and the one level drawn (negative: all). */
  radianceProbes: 0 | 1 | 2
  radianceProbeRadius: number
  radianceProbeLevel: number
  /** The scene traced from the camera over the image (the mode alone shows it): whether the probes cover the near trace's end, whether the finest pages are read, and the trace's first and last distances in centimetres. */
  sceneVisualization: boolean
  /** The scene view's mode (`visualizeModes.ts`): the setting's, 3 (the scene) where the diagnostic mode alone asks for the view. */
  sceneMode: number
  /** Whether the view writes the surface cache's feedback (the modes that show the pages' last use need it). */
  sceneSurfaceCacheFeedback: boolean
  sceneTraceRadianceCache: boolean
  sceneHiRes: boolean
  sceneMinTrace: number
  sceneMaxTrace: number
  /** Whether the view traces its rays through the scene's triangles (`visualizeHardwareRayTracing`) and the faces they pass (`visualizeCullingMode`: 0 none, 1 the back faces, 2 the front faces). */
  sceneHardware: boolean
  sceneCulling: number
  /** Whether the scene view's light goes through the composition's table (`visualizeToneMap`). */
  sceneToneMap: boolean
  /** The cursor in the display's pixels, none where a coordinate is negative. */
  cursor: readonly [number, number]
}

/** The radius of a probe's sphere over its cell's side, at a scale of one. */
const RADIANCE_PROBE_RADIUS = 0.05

/** Whether `mode` is a mode of the scene view: one of the table, or one that draws as the scene. */
const isTableMode = (mode: number) => (Object.values(VISUALIZE_MODE) as number[]).includes(mode)
const isSceneMode = (mode: number) => isTableMode(mode) || VISUALIZE_SCENE_ALIASES.includes(mode)

/** The mode the scene view draws for the setting `setting`: its own where it is one, else the scene. */
const sceneModeOf = (setting: number) =>
  setting > 0 && isTableMode(setting) ? setting : VISUALIZE_MODE.scene

/** `into` holding the views to show but the cursor: each the setting names or the diagnostic mode
 *  `mode` names. */
function fillProbeDebug<T extends Omit<ProbeDebug, 'cursor'>>(
  into: T,
  values: ProbeDebugValues,
  mode: DiagnosticMode,
) {
  into.radianceCacheStats = values.screenProbeRadianceCacheStats || mode === 'radiance-cache-stats'
  into.gatherCounters = values.screenProbeGatherDebug || mode === 'screen-probe-gather-debug'
  into.tileStats = values.screenProbeTileDebugMode || mode === 'screen-probe-tile-stats'
  into.placement =
    mode === 'screen-probe-placement'
      ? 1
      : (values.screenProbeGatherDebugProbePlacement as ProbeDebug['placement'])
  into.traces = values.screenProbeGatherVisualizeTraces || mode === 'screen-probe-traces'
  into.tracesFrozen = values.screenProbeGatherVisualizeTracesFreeze
  // The pass of the reference that draws the rays with the triangle pipeline writes the light into the image before its composition, which tone maps it like the surfaces.
  into.tracesDepthTested = !values.visualizeUseShaderPrintForTraces
  into.tracesTonemapped = !values.visualizeUseShaderPrintForTraces || values.visualizeToneMap
  into.reflectionTraces = values.reflectionVisualizeTraces || mode === 'reflection-traces'
  into.materialProperties = mode === 'material-properties'
  into.radianceProbes =
    mode === 'radiance-cache-probes'
      ? 1
      : (values.radianceCacheVisualize as ProbeDebug['radianceProbes'])
  into.radianceProbeRadius = values.radianceCacheVisualizeRadiusScale * RADIANCE_PROBE_RADIUS
  into.radianceProbeLevel = values.radianceCacheVisualizeClipmapIndex
  into.sceneVisualization =
    mode === 'scene-visualization' ||
    (values.visualizeMode > 0 && isSceneMode(values.visualizeMode))
  into.sceneMode = sceneModeOf(values.visualizeMode)
  into.sceneSurfaceCacheFeedback = values.visualizeSurfaceCacheFeedback
  into.sceneTraceRadianceCache = values.visualizeSceneTraceRadianceCache
  into.sceneHiRes = values.visualizeHiResSurface
  into.sceneMinTrace = values.visualizeMinTraceDistance
  into.sceneMaxTrace = values.visualizeMaxTraceDistance
  into.sceneHardware = values.visualizeHardwareRayTracing
  into.sceneCulling = values.visualizeCullingMode
  into.sceneToneMap = values.visualizeToneMap
  return into
}

/** The views to show: each the setting names or the diagnostic mode `mode` names, written into
 *  `into` where it is given — the debug views' encode keeps one, every image —, its cursor
 *  written in place. */
export function probeDebugOf(
  values: ProbeDebugValues,
  mode: DiagnosticMode,
  into: ProbeDebug = { cursor: [0, 0] } as unknown as ProbeDebug,
): ProbeDebug {
  const view = fillProbeDebug(into, values, mode)
  const cursor = view.cursor as [number, number]
  cursor[0] = values.debugCursorX
  cursor[1] = values.debugCursorY
  return view
}

/** Whether any probe view is shown. */
export const probeDebugShown = (view: Omit<ProbeDebug, 'cursor'>) =>
  view.radianceCacheStats ||
  view.gatherCounters ||
  view.tileStats ||
  view.placement > 0 ||
  view.traces ||
  view.reflectionTraces ||
  view.materialProperties ||
  view.radianceProbes > 0 ||
  view.sceneVisualization

/** The views `probeDebugAsked` reads, filled again at each ask: none of it leaves the ask. */
const asked = {} as Omit<ProbeDebug, 'cursor'>

/** Whether any probe view is shown by `values` or the mode `mode`, read without making a record
 *  (the scene view's modes are looked up only where its setting names one): what the debug views'
 *  row wants (`../../../modules/instruments/wanted.ts`), each image. */
export const probeDebugAsked = (values: ProbeDebugValues, mode: DiagnosticMode) =>
  probeDebugShown(fillProbeDebug(asked, values, mode))

/** Whether the scene view is shown by `values` or the mode `mode` in a mode that draws the scene
 *  (no history mode), traced through the scene's triangles (`visualizeHardwareRayTracing`), read
 *  without making a record: what keeps the scene trace for the image
 *  (`../../../modules/instruments/wanted.ts`, `sceneVisualizeTraced`), each lit image. */
export function probeSceneTraced(values: ProbeDebugValues, mode: DiagnosticMode) {
  const view = fillProbeDebug(asked, values, mode)
  return (
    view.sceneVisualization &&
    view.sceneHardware &&
    !VISUALIZE_HISTORY_MODES.includes(view.sceneMode)
  )
}

/** The words the probes' readback holds: the count of adaptive probes, then the integration's tile buffer from the arguments of each mode to its counts. */
export const PROBE_COUNTER_WORDS = 1 + INTEGRATE_TILE_COUNTS_AT + INTEGRATE_TILE_MODE_COUNT

/** The lines of the world's probes table: the probes the atlas holds out of the `capacity` it has, those that hold nothing yet, those not traced since the lights last changed, the marks refused for want of a probe, the probes the last pass queued and the cells it marked. */
export const radianceCacheStatsLines = (stats: PoolStats, capacity: number) => [
  '',
  `MaxProbesInAtlas ${capacity}`,
  `ProbesInAtlas ${stats.live}`,
  `Unfilled ${stats.unfilled}`,
  `Refreshing ${stats.refreshing}`,
  `Refused ${stats.refused}`,
  `Traced Probes ${stats.queued}`,
  `Marked ${stats.marked}`,
]

/** The lines of the screen probes count: the `uniform` probes and the `adaptive` ones. */
export const screenProbeCounterLines = (uniform: number, adaptive: number) => [
  `NumScreenProbes:         ${uniform + adaptive}`,
  `NumUniformScreenProbes:  ${uniform}`,
  `NumAdaptiveScreenProbes: ${adaptive}`,
]

/** The modes of the integration's tiles, in the order of their counts, as the table names them. */
export const TILE_MODE_NAMES = ['Simple', 'ImportanceSample', 'All'] as const

/** The width the names of the table are padded to. */
const NAME_WIDTH = 17

/** The lines of the integration's tile table: the tiles along and across, the layers (the engine has one) and the extra tiles (none), then the tiles of each mode and their `total`, from the counts
 *  `words` of the readback (`PROBE_COUNTER_WORDS`) for an image of `tiles` tiles along and across. */
export function tileStatsLines(tiles: readonly [number, number], words: ArrayLike<number>) {
  const counts = TILE_MODE_NAMES.map((_, mode) => words[1 + INTEGRATE_TILE_COUNTS_AT + mode]!)
  return [
    'Screen Probe',
    `Tile  Count      : ${tiles[0]} x ${tiles[1]}`,
    'Layer Count      : 1',
    'Extra tile Count : 0',
    '',
    'Primary',
    ...TILE_MODE_NAMES.map((name, mode) => `${name.padEnd(NAME_WIDTH)}: ${counts[mode]}`),
    `${'Total'.padEnd(NAME_WIDTH)}: ${counts.reduce((sum, count) => sum + count, 0)}`,
  ]
}
