// Whether an image asks one of the debug views drawn over the composed image whose code is the
// `debugViews` family's (`./debugViewsCode.ts`), read while that code has not arrived
// (`DEBUG_VIEWS_SLOT.wanted`, `./engine.ts`): from the diagnostic mode and the settings as the
// context holds them alone — read at the frame's entry, ahead of the encode that refreshes the
// shadow maps', the distance fields' and the surface atlas's own copies of them, and ahead of any
// image at the preparation —, so a page that asks none fetches no byte of them. Each view's own encode reads the
// same predicate where its gate is that predicate alone, so what the row wants follows what the
// code draws.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { readHizSetting } from '../../../../sdk-core/src/contracts/hizOptions.ts'
import { readLightProfileSetting } from '../../../../sdk-core/src/contracts/lightProfileOptions.ts'
import { readRectLightAtlasSetting } from '../../../../sdk-core/src/contracts/rectLightAtlasOptions.ts'
import { readSetting } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { TRANSLUCENT_LIGHT_VOLUME_RULES } from '../../../../sdk-core/src/contracts/translucentLightVolumeOptions.ts'
import { readShadowSetting } from '../../../../sdk-core/src/contracts/shadowOptions.ts'
import { WORLD_FIELD_RULES } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import { readSurfaceAtlasSetting } from '../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import {
  SKY_QUALITY_RULES,
  type SkyQualityOptions,
} from '../../../../sdk-core/src/modules/sky/engine.ts'
import { oitDebugAsked } from '../../blend/oit/oitDebug.ts'
import { debugViewsDrawn } from './world/gate.ts'
import { showsClusterStats } from '../../lighting/shadows/pagedShadow/throttleRules.ts'
import { readViewProbeSetting } from '../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import type { SurfaceAtlasSettings } from '../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import {
  PROBE_DEBUG_FIELDS,
  probeDebugAsked,
  probeSceneTraced,
  type ProbeDebugValues,
} from '../../lighting/surfaceAtlas/sceneDebug/probeTables.ts'
import {
  SCENE_DEBUG_FIELDS,
  sceneDebugAsked,
  type SceneDebugSettings,
} from '../../lighting/surfaceAtlas/sceneDebug/views.ts'

/** Whether the debug views draw the surface atlas's tables and boxes over the image, by the
 *  cache's own `settings` (`sceneDebugAsked`) behind the one gate (`debugViewsDrawn`,
 *  `./world/gate.ts`): what keeps the cache drawn again and its atlases kept for them
 *  (`lighting/surfaceAtlas/frame.ts`). */
export const surfaceAtlasViewsAsked = (
  rt: Pick<WebgpuPagesRuntime, 'context' | 'run'>,
  settings: SurfaceAtlasSettings,
) => debugViewsDrawn(rt) && sceneDebugAsked(settings, rt.run.diagnostic)

/** Whether the scene view is shown with the world's probes as its far light
 *  (`visualizeSceneTraceProbeCache`): the probes round the eye are then asked for
 *  (`lighting/surfaceAtlas/sceneDebug/eyeMarker.ts`). */
export const eyeMarkAsked = (rt: WebgpuPagesRuntime) =>
  debugViewsDrawn(rt) &&
  rt.run.diagnostic === 'scene-visualization' &&
  probeValuesOf(rt).visualizeSceneTraceProbeCache

/** Whether this image's scene view traces its rays through the scene's triangles
 *  (`visualizeHardwareRayTracing`, `probeSceneTraced`): the main view shows it, in a mode that
 *  draws the scene. The lighting then keeps the scene trace for the image (`sceneRaysOf`) as it
 *  does for the probes' rays (`lighting/surfaceAtlas/lighting/frame.ts`). Allocation-free: asked at
 *  every lit image, whatever the world says. */
export const sceneVisualizeTraced = (rt: WebgpuPagesRuntime) =>
  rt.views.active === rt.views.main &&
  debugViewsDrawn(rt) &&
  probeSceneTraced(probeValuesOf(rt), rt.run.diagnostic)

/** The shadow casters view (`paged-shadow-map-shadow-casters`): the boxes and the false colour
 *  of the placements the shadows keep (`lighting/shadows/pagedShadow/debug/casterBounds.ts`). */
export const shadowCastersAsked = (rt: Pick<WebgpuPagesRuntime, 'run'>) =>
  rt.run.diagnostic === 'paged-shadow-map-shadow-casters'

/** The views of the reflections' state (`reflection-stages`, `reflection-history`): the stage that
 *  answered each texel's ray and the state of each pixel's history
 *  (`lighting/reflections/debugView.ts`). */
export const reflectionViewAsked = (rt: Pick<WebgpuPagesRuntime, 'run'>) =>
  rt.run.diagnostic === 'reflection-stages' || rt.run.diagnostic === 'reflection-history'

/** The first sun's clipmap in virtual space (`paged-shadow-map-clipmap-virtual-space`,
 *  `lighting/shadows/pagedShadow/debug/clipmapVirtual.ts`). */
export const clipmapVirtualSpaceAsked = (rt: Pick<WebgpuPagesRuntime, 'run'>) =>
  rt.run.diagnostic === 'paged-shadow-map-clipmap-virtual-space'

/** The index of the sun clipmap whose allocated rects are written (`shadowShowClipmapStats`, -1
 *  none, `lighting/shadows/pagedShadow/debug/clipmapStats.ts`). */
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

/** The light grid's view (`lightGridHeatmap`, 0 off, `lighting/tiles/debug/gridDebug.ts`). */
export const lightGridMode = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  readHizSetting(rt, 'lightGridHeatmap')

/** The world field's page statistics (`worldFieldDebugShowStats`,
 *  `lighting/distanceField/debug/pageStats.ts`). */
export const globalFieldStatsAsked = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  readSetting(WORLD_FIELD_RULES, rt.context, 'worldFieldDebugShowStats')

/** The rectangle lights' atlas (`rectLightAtlasView`, or the mode `rect-light-atlas`,
 *  `lighting/rectLightAtlas/debug.ts`). */
export const rectLightAtlasAsked = (rt: Pick<WebgpuPagesRuntime, 'run' | 'context'>) =>
  readRectLightAtlasSetting(rt, 'rectLightAtlasView') || rt.run.diagnostic === 'rect-light-atlas'

/** The light profiles' atlas (`lightProfileAtlasDebug`, or the mode `light-profile-atlas`,
 *  `lighting/lightProfile/debug.ts`). */
export const lightProfileAtlasAsked = (rt: Pick<WebgpuPagesRuntime, 'run' | 'context'>) =>
  readLightProfileSetting(rt, 'lightProfileAtlasDebug') ||
  rt.run.diagnostic === 'light-profile-atlas'

/** The translucent light volume's boxes and table (`translucentLightVolumeDebug`,
 *  `lighting/translucency/debug.ts`). */
export const translucentLightVolumeTableAsked = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  readSetting(TRANSLUCENT_LIGHT_VOLUME_RULES, rt.context, 'translucentLightVolumeDebug')

/** The surface atlas's debug settings as the context holds them, read into one record at each ask:
 *  none of it leaves the ask. */
const sceneSettings = {} as Record<(typeof SCENE_DEBUG_FIELDS)[number], unknown>

/** The surface atlas's debug settings of `rt`'s context (`sceneSettings`). */
function sceneSettingsOf(rt: Pick<WebgpuPagesRuntime, 'context'>) {
  for (let at = 0; at < SCENE_DEBUG_FIELDS.length; at++) {
    const field = SCENE_DEBUG_FIELDS[at]!
    sceneSettings[field] = readSurfaceAtlasSetting(rt, field)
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
    probeSettings[field] = readViewProbeSetting(rt, field)
  }
  return probeSettings as ProbeDebugValues
}

/** The surface atlas's tables and boxes, or the probes' views, by their settings or the mode
 *  (`lighting/surfaceAtlas/sceneDebug/frame.ts`). */
function sceneViewsAsked(rt: WebgpuPagesRuntime) {
  const mode = rt.run.diagnostic
  if (sceneDebugAsked(sceneSettingsOf(rt), mode)) return true
  return probeDebugAsked(probeValuesOf(rt), mode)
}

/**
 * Whether the image asks a debug view the row's code draws over the composed image: the
 * reflections' state, the shadow casters, the clipmap in virtual space, the shadow maps' statistics, the sorted translucency's
 * figures (`oitDebug`), the clouds' maps, the light grid (`lightGridHeatmap`), the translucent light volume's table, the world field's page statistics
 * (`worldFieldDebugShowStats`), the two atlases, the surface atlas's and the probes'
 * views. A SUPERSET of what the code draws: each view draws only where its own further conditions
 * hold — a display, the resources it reads made, its programs compiled —, and gives back what it
 * holds where it is not asked, which a code absent never made. None while the instruments module
 * is off (`debugViewsDrawn`), whatever the mode and the settings say. Allocation-free.
 */
export const debugViewsWanted = (rt: WebgpuPagesRuntime) =>
  (debugViewsDrawn(rt) && reflectionViewAsked(rt)) || displayViewsWanted(rt)

/** `debugViewsWanted` without the reflections' state: that one is drawn only over grids a traced image made
 *  (`reflectionDebugDrawn`), and its mode hides none of these. */
export function displayViewsWanted(rt: WebgpuPagesRuntime) {
  if (!debugViewsDrawn(rt)) return false
  return (
    shadowCastersAsked(rt) ||
    clipmapVirtualSpaceAsked(rt) ||
    shadowStatsAsked(rt) ||
    oitDebugAsked(rt) ||
    cloudShadowMapAsked(rt) ||
    cloudSkyMapAsked(rt) ||
    !!lightGridMode(rt) ||
    translucentLightVolumeTableAsked(rt) ||
    globalFieldStatsAsked(rt) ||
    rectLightAtlasAsked(rt) ||
    lightProfileAtlasAsked(rt) ||
    sceneViewsAsked(rt)
  )
}
