// Whether an image asks one of the debug views drawn over the composed image whose code is the
// `debugViews` family's (`./debugViewsCode.ts`), read while that code has not arrived
// (`DEBUG_VIEWS_SLOT.wanted`, `./engine.ts`): from the diagnostic mode, the settings and the frame's
// facts alone, so a page that asks none fetches no byte of them. Each view's own encode reads the
// same predicate where its gate is that predicate alone, so what the row wants follows what the
// code draws.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { readHizSetting } from '../../../../sdk-core/src/contracts/hizOptions.ts'
import { readLightProfileSetting } from '../../../../sdk-core/src/contracts/lightProfileOptions.ts'
import { readRectLightAtlasSetting } from '../../../../sdk-core/src/contracts/rectLightAtlasOptions.ts'
import { readSetting } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { TRANSLUCENCY_VOLUME_RULES } from '../../../../sdk-core/src/contracts/translucencyVolumeOptions.ts'
import { oitDebugAsked } from '../../blend/oit/oitDebug.ts'
import { cloudShadowSourceOf } from '../../frame/render/encodeCloudShadow.ts'
import { vsmCountsClusters } from '../../lighting/shadows/vsm/throttle.ts'
import { probeDebugAsked } from '../../lighting/surfaceCache/sceneDebug/probeTables.ts'
import { sceneDebugAsked } from '../../lighting/surfaceCache/sceneDebug/views.ts'

/** The shadow casters view (`virtual-shadow-map-shadow-casters`): the boxes and the false colour
 *  of the placements the shadows keep (`lighting/shadows/vsm/debug/casterBounds.ts`). */
export const shadowCastersAsked = (rt: Pick<WebgpuPagesRuntime, 'run'>) =>
  rt.run.diagnostic === 'virtual-shadow-map-shadow-casters'

/** The first sun's clipmap in virtual space (`virtual-shadow-map-clipmap-virtual-space`,
 *  `lighting/shadows/vsm/debug/clipmapVirtual.ts`). */
export const clipmapVirtualSpaceAsked = (rt: Pick<WebgpuPagesRuntime, 'run'>) =>
  rt.run.diagnostic === 'virtual-shadow-map-clipmap-virtual-space'

/** The sections of the shadow maps' statistics the image shows, as the shadow maps' state holds
 *  them (`shadowShowClipmapStats`, `shadowShowStats`): read by the first image that draws
 *  shadows, none before. */
const shownShadows = (rt: Pick<WebgpuPagesRuntime, 'lights'>) => rt.lights?.vsm?.state.maps.shadows

/** The clipmap's allocated rects (`shadowShowClipmapStats` at a clipmap's index,
 *  `lighting/shadows/vsm/debug/clipmapStats.ts`), or the clusters each map drew (`shadowShowStats`
 *  holding the clusters, `clusterStats.ts`). */
function shadowStatsAsked(rt: Pick<WebgpuPagesRuntime, 'lights'>) {
  const shadows = shownShadows(rt)
  if (!shadows) return false
  return shadows.shadowShowClipmapStats >= 0 || (!!shadows.shadowShowStats && vsmCountsClusters(shadows))
}

/** The clouds' shadow or sky occlusion map (`cloudShadowMapDebug`, `cloudSkyAODebug` of the clouds
 *  the image traces, `frame/render/encodeCloudShadowDebug.ts`). */
function cloudMapsAsked(rt: WebgpuPagesRuntime) {
  const quality = cloudShadowSourceOf(rt)?.part.quality
  return !!(quality?.cloudShadowMapDebug || quality?.cloudSkyAODebug)
}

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

/** The surface cache's tables and boxes, or the probes' views, by their settings or the mode
 *  (`lighting/surfaceCache/sceneDebug/frame.ts`): the probes' read from the session's store of
 *  their settings where it stands, made by the first image at the latest (`encodeOverImage`) —
 *  never made here, ahead of the image that makes it. */
function sceneViewsAsked(rt: WebgpuPagesRuntime) {
  const mode = rt.run.diagnostic
  const surface = rt.surfaceCache
  if (surface && sceneDebugAsked(surface.settings, mode)) return true
  const store = rt.bounce.screen
  return !!store && probeDebugAsked(store.read(rt.context).values, mode)
}

/**
 * Whether the image asks a debug view the row's code draws over the composed image: the shadow
 * casters, the clipmap in virtual space, the shadow maps' statistics, the sorted translucency's
 * figures (`oitDebug`), the clouds' maps, the light grid (`lightGridDebug`), the translucency
 * volume's table, the global distance field's page statistics
 * (`globalDistanceFieldDebugShowStats`), the two atlases, the surface cache's and the probes'
 * views. A SUPERSET of what the code draws: each view draws only where its own further conditions
 * hold — a display, the resources it reads made, its programs compiled —, and gives back what it
 * holds where it is not asked, which a code absent never made. Allocation-free.
 */
export function debugViewsWanted(rt: WebgpuPagesRuntime) {
  return (
    shadowCastersAsked(rt) ||
    clipmapVirtualSpaceAsked(rt) ||
    shadowStatsAsked(rt) ||
    oitDebugAsked(rt) ||
    cloudMapsAsked(rt) ||
    !!readHizSetting(rt, 'lightGridDebug') ||
    translucencyVolumeTableAsked(rt) ||
    !!rt.distanceFields?.settings.globalDistanceFieldDebugShowStats ||
    rectLightAtlasAsked(rt) ||
    lightProfileAtlasAsked(rt) ||
    sceneViewsAsked(rt)
  )
}
