// Whether an image asks one of the debug views drawn over the composed image whose code is the
// `debugViews` family's (`./debugViewsCode.ts`), read while that code has not arrived
// (`DEBUG_VIEWS_SLOT.wanted`, `./engine.ts`): from the diagnostic mode and the settings as the
// context holds them alone — read at the frame's entry, ahead of the encode that refreshes the
// shadow maps', the distance fields' and the surface cache's own copies of them, and ahead of any
// image at the preparation —, so a page that asks none fetches no byte of them. Each view's own encode reads the
// same predicate where its gate is that predicate alone, so what the row wants follows what the
// code draws.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { readHizSetting } from '../../../../sdk-core/src/contracts/hizOptions.ts'
import { readLightProfileSetting } from '../../../../sdk-core/src/contracts/lightProfileOptions.ts'
import { readRectLightAtlasSetting } from '../../../../sdk-core/src/contracts/rectLightAtlasOptions.ts'
import { readSetting } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { TRANSLUCENCY_VOLUME_RULES } from '../../../../sdk-core/src/contracts/translucencyVolumeOptions.ts'
import { readShadowSetting } from '../../../../sdk-core/src/contracts/shadowOptions.ts'
import { GLOBAL_DISTANCE_FIELD_RULES } from '../../../../sdk-core/src/contracts/globalDistanceFieldOptions.ts'
import { readSurfaceCacheSetting } from '../../../../sdk-core/src/contracts/surfaceCacheOptions.ts'
import {
  SKY_QUALITY_RULES,
  type SkyQualityOptions,
} from '../../../../sdk-core/src/modules/sky/engine.ts'
import { oitDebugAsked } from '../../blend/oit/oitDebug.ts'
import { instrumentsRuns } from './world/gate.ts'
import { showsClusterStats } from '../../lighting/shadows/vsm/throttleRules.ts'
import { readScreenProbeSetting } from '../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import type { SurfaceCacheSettings } from '../../../../sdk-core/src/contracts/surfaceCacheOptions.ts'
import {
  PROBE_DEBUG_FIELDS,
  probeDebugAsked,
  probeSceneTraced,
  type ProbeDebugValues,
} from '../../lighting/surfaceCache/sceneDebug/probeTables.ts'
import {
  SCENE_DEBUG_FIELDS,
  sceneDebugAsked,
  type SceneDebugSettings,
} from '../../lighting/surfaceCache/sceneDebug/views.ts'

/** Whether the session's views may draw a debug view over the image: the instruments module runs
 *  (`instrumentsRuns`, its world's word). The one gate of every reader that works for the views
 *  alone — the row (`debugViewsWanted`), its code's encode and submit (`./debugViewsCode.ts`), the
 *  surface cache's redraw and keep for its views (`surfaceCacheViewsAsked`), the scene view's keep
 *  of the scene trace (`sceneVisualizeTraced`) and the eye's mark (`eyeMarkAsked`): off, none of
 *  them wants anything, whatever the mode and the settings say. Allocation-free. */
export const debugViewsDrawn = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  instrumentsRuns(rt.context)

/** Whether the debug views draw the surface cache's tables and boxes over the image, by the
 *  cache's own `settings` (`sceneDebugAsked`): what keeps the cache drawn again and its atlases
 *  kept for them (`lighting/surfaceCache/frame.ts`). */
export const surfaceCacheViewsAsked = (
  rt: Pick<WebgpuPagesRuntime, 'context' | 'run'>,
  settings: SurfaceCacheSettings,
) => debugViewsDrawn(rt) && sceneDebugAsked(settings, rt.run.diagnostic)

/** Whether the scene view is shown with the world's probes as its far light
 *  (`visualizeSceneTraceRadianceCache`): the probes round the eye are then asked for
 *  (`lighting/surfaceCache/sceneDebug/eyeMarker.ts`). */
export const eyeMarkAsked = (rt: WebgpuPagesRuntime) =>
  debugViewsDrawn(rt) &&
  rt.run.diagnostic === 'scene-visualization' &&
  probeValuesOf(rt).visualizeSceneTraceRadianceCache

/** Whether this image's scene view traces its rays through the scene's triangles
 *  (`visualizeHardwareRayTracing`, `probeSceneTraced`): the main view shows it, in a mode that
 *  draws the scene. The lighting then keeps the scene trace for the image (`sceneRaysOf`) as it
 *  does for the probes' rays (`lighting/surfaceCache/lighting/frame.ts`). Allocation-free: asked at
 *  every lit image, whatever the world says. */
export const sceneVisualizeTraced = (rt: WebgpuPagesRuntime) =>
  rt.views.active === rt.views.main &&
  debugViewsDrawn(rt) &&
  probeSceneTraced(probeValuesOf(rt), rt.run.diagnostic)

/** The shadow casters view (`virtual-shadow-map-shadow-casters`): the boxes and the false colour
 *  of the placements the shadows keep (`lighting/shadows/vsm/debug/casterBounds.ts`). */
export const shadowCastersAsked = (rt: Pick<WebgpuPagesRuntime, 'run'>) =>
  rt.run.diagnostic === 'virtual-shadow-map-shadow-casters'

/** The first sun's clipmap in virtual space (`virtual-shadow-map-clipmap-virtual-space`,
 *  `lighting/shadows/vsm/debug/clipmapVirtual.ts`). */
export const clipmapVirtualSpaceAsked = (rt: Pick<WebgpuPagesRuntime, 'run'>) =>
  rt.run.diagnostic === 'virtual-shadow-map-clipmap-virtual-space'

/** The index of the sun clipmap whose allocated rects are written (`shadowShowClipmapStats`, -1
 *  none, `lighting/shadows/vsm/debug/clipmapStats.ts`). */
export const shownClipmapStats = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  readShadowSetting(rt, 'shadowShowClipmapStats')

/** The clipmap's allocated rects (`shownClipmapStats`), or the clusters each map drew
 *  (`shadowShowStats` holding the clusters, `clusterStats.ts`). */
const shadowStatsAsked = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  shownClipmapStats(rt) >= 0 || showsClusterStats(readShadowSetting(rt, 'shadowShowStats'))

/** The clouds' shadow map over the image (`cloudShadowMapDebug`,
 *  `frame/render/encodeCloudShadowDebug.ts`). */
export const cloudShadowMapAsked = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  readSetting(SKY_QUALITY_RULES, rt.context as SkyQualityOptions, 'cloudShadowMapDebug')

/** The clouds' sky occlusion map over the image (`cloudSkyAODebug`,
 *  `frame/render/encodeCloudShadowDebug.ts`). */
export const cloudSkyMapAsked = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  readSetting(SKY_QUALITY_RULES, rt.context as SkyQualityOptions, 'cloudSkyAODebug')

/** The light grid's view (`lightGridDebug`, 0 off, `lighting/tiles/debug/gridDebug.ts`). */
export const lightGridMode = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  readHizSetting(rt, 'lightGridDebug')

/** The global distance field's page statistics (`globalDistanceFieldDebugShowStats`,
 *  `lighting/distanceField/debug/pageStats.ts`). */
export const globalFieldStatsAsked = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  readSetting(GLOBAL_DISTANCE_FIELD_RULES, rt.context, 'globalDistanceFieldDebugShowStats')

/** The rectangle lights' atlas (`rectLightAtlasDebug`, or the mode `rect-light-atlas`,
 *  `lighting/rectLightAtlas/debug.ts`). */
export const rectLightAtlasAsked = (rt: Pick<WebgpuPagesRuntime, 'run' | 'context'>) =>
  readRectLightAtlasSetting(rt, 'rectLightAtlasDebug') || rt.run.diagnostic === 'rect-light-atlas'

/** The light profiles' atlas (`lightProfileAtlasDebug`, or the mode `light-profile-atlas`,
 *  `lighting/lightProfile/debug.ts`). */
export const lightProfileAtlasAsked = (rt: Pick<WebgpuPagesRuntime, 'run' | 'context'>) =>
  readLightProfileSetting(rt, 'lightProfileAtlasDebug') ||
  rt.run.diagnostic === 'light-profile-atlas'

/** The translucency lighting volume's boxes and table (`translucencyVolumeDebug`,
 *  `lighting/translucency/debug.ts`). */
export const translucencyVolumeTableAsked = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  readSetting(TRANSLUCENCY_VOLUME_RULES, rt.context, 'translucencyVolumeDebug')

/** The surface cache's debug settings as the context holds them, read into one record at each ask:
 *  none of it leaves the ask. */
const sceneSettings = {} as Record<(typeof SCENE_DEBUG_FIELDS)[number], unknown>

/** The surface cache's debug settings of `rt`'s context (`sceneSettings`). */
function sceneSettingsOf(rt: Pick<WebgpuPagesRuntime, 'context'>) {
  for (let at = 0; at < SCENE_DEBUG_FIELDS.length; at++) {
    const field = SCENE_DEBUG_FIELDS[at]!
    sceneSettings[field] = readSurfaceCacheSetting(rt, field)
  }
  return sceneSettings as SceneDebugSettings
}

/** The probes' debug settings as the context holds them, read into one record at each ask where
 *  the session holds no reader of them: none of it leaves the ask. */
const probeSettings = {} as Record<(typeof PROBE_DEBUG_FIELDS)[number], unknown>

/** The probes' debug settings of `rt`: as the session's reader of their settings resolves them
 *  where it stands — made by the first image at the latest (`encodeOverImage`) —, else as the
 *  context holds them (`probeSettings`), the reader never made here, ahead of the image that makes
 *  it. */
function probeValuesOf(rt: WebgpuPagesRuntime): ProbeDebugValues {
  const read = rt.bounce.screenSettings
  if (read) return read(rt.context).values
  for (let at = 0; at < PROBE_DEBUG_FIELDS.length; at++) {
    const field = PROBE_DEBUG_FIELDS[at]!
    probeSettings[field] = readScreenProbeSetting(rt, field)
  }
  return probeSettings as ProbeDebugValues
}

/** The surface cache's tables and boxes, or the probes' views, by their settings or the mode
 *  (`lighting/surfaceCache/sceneDebug/frame.ts`). */
function sceneViewsAsked(rt: WebgpuPagesRuntime) {
  const mode = rt.run.diagnostic
  if (sceneDebugAsked(sceneSettingsOf(rt), mode)) return true
  return probeDebugAsked(probeValuesOf(rt), mode)
}

/**
 * Whether the image asks a debug view the row's code draws over the composed image: the shadow
 * casters, the clipmap in virtual space, the shadow maps' statistics, the sorted translucency's
 * figures (`oitDebug`), the clouds' maps, the light grid (`lightGridDebug`), the translucency
 * volume's table, the global distance field's page statistics
 * (`globalDistanceFieldDebugShowStats`), the two atlases, the surface cache's and the probes'
 * views. A SUPERSET of what the code draws: each view draws only where its own further conditions
 * hold — a display, the resources it reads made, its programs compiled —, and gives back what it
 * holds where it is not asked, which a code absent never made. None while the instruments module
 * is off (`debugViewsDrawn`), whatever the mode and the settings say. Allocation-free.
 */
export function debugViewsWanted(rt: WebgpuPagesRuntime) {
  if (!debugViewsDrawn(rt)) return false
  return (
    shadowCastersAsked(rt) ||
    clipmapVirtualSpaceAsked(rt) ||
    shadowStatsAsked(rt) ||
    oitDebugAsked(rt) ||
    cloudShadowMapAsked(rt) ||
    cloudSkyMapAsked(rt) ||
    !!lightGridMode(rt) ||
    translucencyVolumeTableAsked(rt) ||
    globalFieldStatsAsked(rt) ||
    rectLightAtlasAsked(rt) ||
    lightProfileAtlasAsked(rt) ||
    sceneViewsAsked(rt)
  )
}
