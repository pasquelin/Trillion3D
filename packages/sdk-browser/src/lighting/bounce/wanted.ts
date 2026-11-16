/** WHETHER THIS IMAGE'S BOUNCE CASTS ITS RAYS THROUGH THE SCENE'S TRIANGLES: the bounce's rules the
 *  lighting reads to keep the scene trace for the image (`../surfaceAtlas/lighting/frame.ts`), with no
 *  kernel; the view probes' own stand in `screen/cast.ts`. */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { litProbes } from '../../frame/prepare/lit.ts'
import { viewProbeSettingsOf } from './screen/settingsOf.ts'

/** Whether the probe cache of this image casts its rays through the scene's triangles where it can: the cache is made and its
 *  setting (`viewProbeProbeCacheHardwareRayTracing`) is on. The scene trace is the surface atlas lighting's, which keeps it
 *  for the cache (`sceneRaysOf`). */
export function probeCacheTraced(rt: WebgpuPagesRuntime) {
  const now = viewProbeSettingsOf(rt)
  return (
    litProbes(rt) !== undefined &&
    now.probeCache &&
    now.values.viewProbeProbeCacheHardwareRayTracing
  )
}
