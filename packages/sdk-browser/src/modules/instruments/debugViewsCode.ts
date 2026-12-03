// THE DEBUG VIEWS' CODE, the `debugViews` family (`session/host/families.ts`): the views drawn over
// the composed image that belong to no module behind a row of their own, encoded at the
// `overImageLate` point in the order they lie on the image, the mapping of what they copied for
// the CPU once an image is submitted, and what they hold of the session given back — as the pass
// slots call them once the family arrived (`frame/slots/run.ts`). Their row and what decides it
// are `./engine.ts` and `./wanted.ts`; a page that asks none of them never fetches this code.
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { encodeReflectionDebug } from '../../lighting/reflections/debugView.ts'
import {
  disposeShadowCasterBounds,
  encodeShadowCasterBounds,
} from '../../lighting/shadows/pagedShadow/debug/casterBounds.ts'
import { releaseShadowCasterColor } from '../../lighting/shadows/pagedShadow/debug/casterColor.ts'
import {
  disposeClipmapVirtualSpace,
  encodeClipmapVirtualSpace,
} from '../../lighting/shadows/pagedShadow/debug/clipmapVirtual.ts'
import {
  clipmapStatsSubmitted,
  disposeClipmapStats,
  encodeClipmapStats,
} from '../../lighting/shadows/pagedShadow/debug/clipmapStats.ts'
import {
  clusterStatsSubmitted,
  disposeClusterStats,
  encodeClusterStats,
} from '../../lighting/shadows/pagedShadow/debug/clusterStats.ts'
import { disposeOitDebugView, encodeOitDebug } from '../../blend/oit/oitDebugView.ts'
import { disposeOitDebug } from '../../blend/oit/oitDebug.ts'
import {
  disposeCloudShadowDebug,
  encodeCloudShadowDebug,
} from '../../frame/render/encodeCloudShadowDebug.ts'
import {
  disposeLightGridHeatmap,
  encodeLightGridHeatmap,
} from '../../lighting/tiles/debug/gridDebug.ts'
import {
  disposeTranslucentLightVolumeDebug,
  encodeTranslucentLightVolumeDebug,
  translucentLightVolumeDebugSubmitted,
} from '../../lighting/translucency/debug.ts'
import {
  disposePageStats,
  encodeGlobalFieldStats,
  pageStatsSubmitted,
} from '../../lighting/distanceField/debug/pageStats.ts'
import {
  disposeRectLightAtlasView,
  encodeRectLightAtlasView,
} from '../../lighting/rectLightAtlas/debug.ts'
import {
  disposeLightProfileDebug,
  encodeLightProfileDebug,
} from '../../lighting/lightProfile/debug.ts'
import {
  disposeSceneDebug,
  encodeSceneDebug,
  sceneDebugSubmitted,
} from '../../lighting/surfaceAtlas/sceneDebug/frame.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { runAll } from '../../gpu/core/frameRetire.ts'
import { debugViewsDrawn } from './world/gate.ts'

/** What each view holds of a session, given back — its text, lines, readbacks, buffers and
 *  textures, the sorted pass's readback of the cursor's pixel among them, a texture or a buffer an
 *  image being encoded may name retired with it —, each
 *  answering whether it held any; the shadow casters' false colour gives back its uniform and
 *  pipeline on the session's device too. The other programs made once a device stay. */
const RELEASES: readonly ((rt: WebgpuPagesRuntime) => boolean)[] = [
  disposeShadowCasterBounds,
  releaseShadowCasterColor,
  disposeClipmapVirtualSpace,
  disposeClipmapStats,
  disposeOitDebugView,
  disposeOitDebug,
  disposeClusterStats,
  disposeCloudShadowDebug,
  disposeLightGridHeatmap,
  disposeTranslucentLightVolumeDebug,
  disposePageStats,
  disposeRectLightAtlasView,
  disposeLightProfileDebug,
  disposeSceneDebug,
]

/** Gives back what each of `releases` holds of `rt`, each though another threw, as a
 *  session's close runs its steps (`runAll`), the first error thrown once all ran. Whether any held
 *  some. */
export function releaseEach(
  rt: WebgpuPagesRuntime,
  releases: readonly ((rt: WebgpuPagesRuntime) => boolean)[],
) {
  let held = false
  runAll(releases.map((release) => () => void (held = release(rt) || held)))
  return held
}

export const passSlot: PassSlotCode = {
  /** The views over the composed image, each drawn where it is asked and giving back what it
   *  holds where it is not, in the order they lie on the image as before they moved: the
   *  reflections' state, the shadow casters' boxes, the clipmap in virtual space, the clipmap's statistics, the sorted
   *  translucency's figures, the clusters' table, the clouds' maps, the light grid, the
   *  translucent light volume's boxes and table, the global field's page statistics, the two atlases,
   *  the surface atlas's tables and boxes. None while the instruments module is off
   *  (`debugViewsDrawn`): its stop gave back what they held, and nothing is drawn nor made again
   *  until it runs. */
  encode(rt, _point, { device, encoder, cam }) {
    if (!debugViewsDrawn(rt)) return
    encodeReflectionDebug(rt, device, encoder)
    encodeShadowCasterBounds(rt, device, encoder, cam)
    encodeClipmapVirtualSpace(rt, device, encoder)
    encodeClipmapStats(rt, device, encoder, cam)
    encodeOitDebug(rt, device, encoder, cam)
    encodeClusterStats(rt, device, encoder, cam)
    encodeCloudShadowDebug(rt, device, encoder, cam)
    encodeLightGridHeatmap(rt, device, encoder)
    encodeTranslucentLightVolumeDebug(rt, device, encoder, cam)
    encodeGlobalFieldStats(rt, device, encoder, cam)
    encodeRectLightAtlasView(rt, device, encoder, cam)
    encodeLightProfileDebug(rt, device, encoder, cam)
    encodeSceneDebug(rt, device, encoder, cam)
  },
  /** The image submitted: what the views copied for the CPU mapped, none while the module is off. */
  submitted(rt) {
    if (!debugViewsDrawn(rt)) return
    translucentLightVolumeDebugSubmitted(rt)
    sceneDebugSubmitted(rt)
    clipmapStatsSubmitted(rt)
    clusterStatsSubmitted(rt)
    pageStatsSubmitted(rt)
  },
  /** The session closing, or a stop: what every view holds of the session given back
   *  (`releaseEach`). Whether any held some. */
  release: (rt) => releaseEach(rt, RELEASES),
}
