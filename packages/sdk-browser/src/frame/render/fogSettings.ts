import { resolveSettingsStamped } from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  VOLUMETRIC_FOG_RULES,
  type VolumetricFogValues,
} from '../../../../sdk-core/src/contracts/volumetricFogOptions.ts'
import { shownHeightFog } from '../../../../sdk-core/src/scene/core/fog.ts'
import type { ResolvedHeightFog } from '../../../../sdk-core/src/scene/core/fogHeight.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** The fog's run-time settings, as this image reads them (`fogSettingsOf`): one object, rewritten. */
const resolved = {} as VolumetricFogValues

/** The fog's settings (`VOLUMETRIC_FOG_RULES`) the run holds, resolved: read only where a scene's fog
 *  shows, never for a scene with none. The returned object is the same for every call, and is
 *  rewritten by the next one. */
export function fogSettingsOf(rt: WebgpuPagesRuntime): VolumetricFogValues {
  return resolveSettingsStamped(VOLUMETRIC_FOG_RULES, rt.context, resolved)
}

/** The height fog the scene shows, in any view (`shownHeightFog`); none for a distance fog. */
export const sceneShownFog = (rt: Pick<WebgpuPagesRuntime, 'lights'>) =>
  shownHeightFog(rt.lights.store.environment?.fog)

/** The medium of the volume the scene's fog `fog` builds in a view that shows it: its own, unless the
 *  run holds the quality `off`, draws no fog or the volume reaches nowhere; none where the scene has
 *  no volume, whose run's settings are not read. */
export function sceneMedium(rt: WebgpuPagesRuntime, fog: ResolvedHeightFog) {
  const medium = fog.volumetric
  if (!medium || medium.farEnd <= 0) return undefined
  const settings = fogSettingsOf(rt)
  return settings.fogEnabled && settings.volumetricFogQuality !== 'off' ? medium : undefined
}

/** Whether the scene's fog builds a volume in a view that shows it, whether or not this one does. */
export function sceneBuildsFogVolume(rt: WebgpuPagesRuntime) {
  const fog = sceneShownFog(rt)
  return !!fog && !!sceneMedium(rt, fog)
}
