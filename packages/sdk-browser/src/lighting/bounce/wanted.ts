/** WHETHER THIS IMAGE'S BOUNCE CASTS ITS RAYS THROUGH THE SCENE'S TRIANGLES: the bounce's rules the
 *  lighting reads to keep the scene trace for the image (`../surfaceCache/lighting/frame.ts`), with no
 *  kernel; the screen probes' own stand in `screen/cast.ts`. */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { litProbes } from '../../frame/prepare/lit.ts'
import { screenProbeSettingsOf } from './screen/settingsOf.ts'

/** Whether the radiance cache of this image casts its rays through the scene's triangles where it can: the cache is made and its
 *  setting (`screenProbeRadianceCacheHardwareRayTracing`) is on. The scene trace is the surface cache lighting's, which keeps it
 *  for the cache (`sceneRaysOf`). */
export function radianceCacheTraced(rt: WebgpuPagesRuntime) {
  const now = screenProbeSettingsOf(rt)
  return (
    litProbes(rt) !== undefined &&
    now.radianceCache &&
    now.values.screenProbeRadianceCacheHardwareRayTracing
  )
}
