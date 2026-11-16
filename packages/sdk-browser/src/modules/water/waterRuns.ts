// Whether a session's views shade their single-layer water: the one reading of the water module's
// word and of the water's setting, which the row's `wanted`, the code's passes and the reflections'
// front layer share.
import {
  readSingleLayerWaterSetting,
} from '../../../../sdk-core/src/contracts/singleLayerWaterOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** The water module runs and the session's `singleLayerWater` setting, as every layer resolves it,
 *  is on. The module is a switch over the setting, not the setting itself: off by the world's word
 *  (`EngineContext.waterGate`, read live), nothing of the water is asked nor drawn; on — or no
 *  world's word, a measurement's session —, the setting decides, as a saved scene, the page, the
 *  explorer or the editor wrote it. */
export const waterRuns = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  rt.context.waterGate?.drawn !== false && readSingleLayerWaterSetting(rt, 'singleLayerWater')
