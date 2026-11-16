import { settingsWritten } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/**
 * THE SESSION'S FOLLOW OF A MODULE WHOSE WORK THE RENDERER'S OWN FRAME DOES, with no row of the pass
 * slots to give it back — the light profiles', the light functions', the rect light pictures', the
 * virtual textures' streaming (`Engine.followLightProfiles`, `followLightFunctions`,
 * `followRectLightPictures`, `followVirtualTextures`) —, told of the module's word `on`: on, whether
 * something is worn again (`worn`, read only then); off, what the session holds of the module given
 * back (`stop`, whether it held some), then what that retired destroyed at once — outside any
 * frame, no encoder names it. Where the image may change the settings are written, so a still view's
 * hold draws it again, and the answer says so: the module's life asks an image then.
 */
export function followAtlasModule(
  rt: Pick<WebgpuPagesRuntime, 'context' | 'gpu'>,
  on: boolean,
  worn: () => boolean,
  stop: () => boolean,
) {
  const changed = on ? worn() : stop()
  if (!changed) return false
  if (!on && rt.gpu.device) destroyRetired(rt.gpu.device)
  settingsWritten(rt.context)
  return true
}
