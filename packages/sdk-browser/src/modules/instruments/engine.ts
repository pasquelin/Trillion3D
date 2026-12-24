// The debug views' door to the renderer: their row of the pass slots (`DEBUG_VIEWS_SLOT`), decided
// by the diagnostic mode, the settings and the frame's facts (`./wanted.ts`), read while their code
// may be absent, and each view's own choice (`./wanted.ts`), which the view's encoder, standing
// with the owner of what it shows, reads through this door. Their code — the views drawn over the
// composed image that belong to no module behind a row of its own: the reflections' state, the shadow maps' statistics and
// casters, the sorted translucency's figures, the clouds' maps, the light grid, the translucent light volume's table, the global field's page statistics, the two atlases and the surface atlas's
// views — is the `debugViews` family's (`./debugViewsCode.ts`), fetched by the first image that
// asks one while the instruments module runs: off, the row wants none (`debugViewsDrawn`,
// `./world/engine.ts`, the module's word).
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { debugViewsWanted } from './wanted.ts'

export {
  clipmapVirtualSpaceAsked,
  cloudShadowMapAsked,
  cloudSkyMapAsked,
  debugViewsWanted,
  displayViewsWanted,
  eyeMarkAsked,
  globalFieldStatsAsked,
  lightGridMode,
  lightProfileAtlasAsked,
  rectLightAtlasAsked,
  sceneVisualizeTraced,
  reflectionViewAsked,
  shadowCastersAsked,
  shownClipmapStats,
  surfaceAtlasViewsAsked,
  translucentLightVolumeTableAsked,
} from './wanted.ts'

/** The debug views' row of the pass slots: drawn at the `overImageLate` point alone, over the
 *  composed image once the `overImage` rows and the shadow maps' views lie on it; wanted where the
 *  image asks one of its views (`debugViewsWanted`). It fills no resource of the lit program, owes
 *  no settling and publishes no metric. */
export const DEBUG_VIEWS_SLOT: PassSlot = {
  family: 'debugViews',
  points: ['overImageLate'],
  wanted: debugViewsWanted,
}
