// Whether a session's views shade their thin water: the one reading of the water module's
// word and of the water's setting, which the row's `wanted`, the code's passes and the reflections'
// front layer share; and whether the projection lays its sun's shadow.
import { readThinWaterSetting } from '../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** The water module runs and the session's `thinWater` setting, as every layer resolves it,
 *  is on. The module is a switch over the setting, not the setting itself: off by the world's word
 *  (`EngineContext.waterGate`, read live), nothing of the water is asked nor drawn; on — or no
 *  world's word, a measurement's session —, the setting decides, as a saved scene, the page, the
 *  explorer or the editor wrote it. */
export const waterRuns = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  rt.context.waterGate?.drawn !== false && readThinWaterSetting(rt, 'thinWater')

/** Whether the sun's shadow on the water is the projection's (`thinWaterPagedShadowFiltering`, with the programs that
 *  support it): the sun is kept apart, its tiles known from the water's depth pass, and the pages are marked where the
 *  projection reads them, at the water's point pushed along its normal. */
export const waterFiltersSun = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  readThinWaterSetting(rt, 'thinWaterShadersSupportPagedShadowFiltering') &&
  readThinWaterSetting(rt, 'thinWaterPagedShadowFiltering')
