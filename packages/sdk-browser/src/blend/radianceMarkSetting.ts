import { readSetting } from '../../../sdk-core/src/contracts/settingRules.ts'
import { TRANSLUCENT_LIGHT_VOLUME_RULES } from '../../../sdk-core/src/contracts/translucentLightVolumeOptions.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'

/** Whether the surfaces mark the cells of the translucent light volume they read (`translucentLightVolumeMarkVoxels`, off as the reference has it). */
export const marksVolumeVoxels = (rt: WebgpuPagesRuntime) =>
  readSetting(TRANSLUCENT_LIGHT_VOLUME_RULES, rt.context, 'translucentLightVolumeMarkVoxels')
