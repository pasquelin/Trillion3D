import type { SurfaceAtlasSettings } from '../../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import { PRIORITY_HISTOGRAM_SIZE } from '../../../../../sdk-core/src/lighting/surfaceAtlas/lightingMath.ts'
import type { DiagnosticMode } from '../../../../../sdk-core/src/diagnostic/views.ts'
import { CONTEXT_ARGS, CONTEXT_AT } from '../lighting/layout.ts'

/**
 * THE SURFACE ATLAS'S DEBUG TABLES AND BOXES over the display image, and how a view picks one: a setting (`surfaceAtlasLightingStats`, `surfaceAtlasSceneStats`,
 * `surfaceAtlasVisualizePrimitiveGroups`) or a diagnostic mode. Pure choices and the words of the tables, no GPU.
 */

/** The settings a debug view reads, by name: what the debug views' row reads of the context
 *  (`../../../modules/instruments/wanted.ts`). */
export const SCENE_DEBUG_FIELDS = [
  'surfaceAtlasLightingStats',
  'surfaceAtlasSceneStats',
  'surfaceAtlasVisualizePrimitiveGroups',
  'surfaceAtlasViewImprints',
  'surfaceAtlasViewTiles',
  'surfaceAtlasCursorImprint',
  'surfaceAtlasCursorImprintLayer',
  'surfaceAtlasRadiosityVisualizeProbes',
  'surfaceAtlasRadiosityVisualizeProbeRadius',
  'surfaceAtlasRadiosityVisualizeProbesShowInvalid',
] as const

/** The settings a debug view reads. */
export type SceneDebugSettings = Pick<SurfaceAtlasSettings, (typeof SCENE_DEBUG_FIELDS)[number]>

/** What the image shows of the cache: the update whose table is written (0 none, 1 the direct light's, 2 the indirect's, 3 the lights and atlas of the direct light's), the counts of the scene, the boxes of the placements. */
export interface SceneDebug {
  lightingStats: 0 | 1 | 2 | 3
  sceneStats: boolean
  primitiveGroups: boolean
  /** The boxes of the imprints and tiles the direct update lights, and the imprint under the cursor with the layer its preview shows (0 to 4). */
  viewImprints: boolean
  viewTiles: boolean
  cursorImprint: boolean
  cursorImprintLayer: number
  /** The spheres at the radiosity probes of the imprints: whether, their radius in centimetres, and whether the probes on no surface are drawn (pink). */
  radiosityProbes: boolean
  radiosityProbeRadius: number
  radiosityProbesShowInvalid: boolean
}

const LIGHTING_STATS = [0, 1, 2, 3] as const

const MODE_STATS: Partial<Record<DiagnosticMode, 1 | 2 | 3>> = {
  'surface-atlas-direct-stats': 1,
  'surface-atlas-indirect-stats': 2,
  'surface-atlas-direct-lighting-stats': 3,
}

/** `into` holding the views to show: each the setting names or the diagnostic mode `mode` names. */
function fillSceneDebug(into: SceneDebug, settings: SceneDebugSettings, mode: DiagnosticMode) {
  into.lightingStats = MODE_STATS[mode] ?? LIGHTING_STATS[settings.surfaceAtlasLightingStats] ?? 0
  into.sceneStats = settings.surfaceAtlasSceneStats || mode === 'surface-atlas-scene-stats'
  into.primitiveGroups =
    settings.surfaceAtlasVisualizePrimitiveGroups || mode === 'surface-atlas-primitive-groups'
  into.viewImprints = settings.surfaceAtlasViewImprints
  into.viewTiles = settings.surfaceAtlasViewTiles
  into.cursorImprint = settings.surfaceAtlasCursorImprint
  into.cursorImprintLayer = settings.surfaceAtlasCursorImprintLayer
  into.radiosityProbes = settings.surfaceAtlasRadiosityVisualizeProbes
  into.radiosityProbeRadius = settings.surfaceAtlasRadiosityVisualizeProbeRadius
  into.radiosityProbesShowInvalid = settings.surfaceAtlasRadiosityVisualizeProbesShowInvalid
  return into
}

/** The views to show: each the setting names or the diagnostic mode `mode` names, written into
 *  `into` where it is given — the debug views' encode keeps one, every image. */
export const sceneDebugOf = (
  settings: SceneDebugSettings,
  mode: DiagnosticMode,
  into = {} as SceneDebug,
): SceneDebug => fillSceneDebug(into, settings, mode)

/** Whether any view is shown. */
export const sceneDebugShown = (view: SceneDebug) =>
  view.lightingStats > 0 ||
  view.sceneStats ||
  view.primitiveGroups ||
  view.viewImprints ||
  view.viewTiles ||
  view.cursorImprint ||
  view.radiosityProbes

/** The views `sceneDebugAsked` reads, filled again at each ask: none of it leaves the ask. */
const asked = {} as SceneDebug

/** Whether any view is shown by `settings` or the mode `mode`, read without making a record:
 *  what the cache is kept up for (`../frame.ts`) and what the debug views' row wants
 *  (`../../../modules/instruments/wanted.ts`), each image. */
export const sceneDebugAsked = (settings: SceneDebugSettings, mode: DiagnosticMode) =>
  sceneDebugShown(fillSceneDebug(asked, settings, mode))

/** The words of the context buffer's header the tables read: everything before the dispatch arguments, then the groups of shadow traces. */
export const CONTEXT_HEADER_READ_WORDS = CONTEXT_AT.args + 4 * CONTEXT_ARGS.shadowTraces + 1

/** The buckets a row of the histogram holds. */
const ROW = 8

/** The lines of the table of update `context` (0 the direct light's, 1 the indirect's) from the header `words` of the context buffer: the tiles of each priority bucket, eight a line, the bucket the budget ends in and its tiles, the pages and the tiles the image lights. */
export function lightingStatsLines(words: ArrayLike<number>, context: 0 | 1): string[] {
  const lines = ['']
  const first = CONTEXT_AT.histogram + context * PRIORITY_HISTOGRAM_SIZE
  for (let at = 0; at < PRIORITY_HISTOGRAM_SIZE; at += ROW)
    lines.push(Array.from({ length: ROW }, (_, k) => words[first + at + k]!).join(' '))
  lines.push(
    '',
    `MaxBucket ${words[CONTEXT_AT.maxBucket + context * 2]}`,
    `MaxTilesFromMaxBucket ${words[CONTEXT_AT.maxBucket + context * 2 + 1]}`,
    'Out',
    ` Pages ${words[CONTEXT_AT.pagesListed + context]}`,
    // The tiles given out: two words an update, the first alone counts.
    ` Tiles ${words[CONTEXT_AT.allocated + context * 2]}`,
  )
  return lines
}

/** The counts the scene table writes. */
export interface SceneCounts {
  placements: number
  meshImprints: number
  imprints: number
  /** The scene operations of the image: the count, then the ids of the first ones. */
  addOps: ArrayLike<number>
  removeOps: ArrayLike<number>
}

/** The lines of the scene table. */
export const sceneStatsLines = (counts: SceneCounts) => [
  `NumPrimitiveGroups ${counts.placements}`,
  `NumMeshImprints ${counts.meshImprints}`,
  `NumImprints ${counts.imprints}`,
  `AddOps    ${Array.from(counts.addOps).join(' ')}`,
  `RemoveOps ${Array.from(counts.removeOps).join(' ')}`,
]
