// The temporal pass's steps that read translucency drawn smaller than the image
// (`TaaAnalysis.startReduced`), as the settings execute them: started by a frame's entry once the
// scene holds a transparent (`startTaaReach`, `velocityFrame.ts`), and compiled before the first
// layers a session gains join targets that will be smaller (`prepareTaaReduced`), so that the image
// they join in, which binds them, finds them made and holds nothing.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { TemporalAntialiasing } from './temporalAntialiasing.ts'
import { readTemporalSetting } from '../../../../sdk-core/src/contracts/temporalOptions.ts'
import { taaViewCode } from '../../visibility/shader/shadeMode.ts'
import { FIRST_ANALYSIS_VIEW } from './rejectionShared.ts'
import { executionOf } from './waveOps.ts'

/** Whether the steps are those of a history that resurrects where its frames do: `temporal` keeps
 *  more than one. */
export const reducedResurrects = (temporal: TemporalAntialiasing) =>
  (temporal.shape?.sequence.storage ?? 1) > 1

/** Whether the thin geometry's relaxation is among them: its detection runs — its setting on, or an
 *  analysis view (`workOf`). */
export const reducedThin = (rt: WebgpuPagesRuntime) =>
  readTemporalSetting(rt, 'temporalThinGeometry') ||
  taaViewCode(rt.run.diagnostic) >= FIRST_ANALYSIS_VIEW

/** The steps compiled where the temporal pass runs and the translucency targets the layers about to
 *  join will be granted are smaller than the image (`scaled`), as a frame's entry would start them:
 *  the layers wait for them (`prepareGrantedTranslucency`), no frame does. None elsewhere. */
export function prepareTaaReduced(rt: WebgpuPagesRuntime, scaled: boolean) {
  const { temporal, device } = rt.gpu
  if (!scaled || !temporal || !device) return undefined
  return temporal.prepareReduced(
    executionOf(rt, device),
    reducedResurrects(temporal),
    reducedThin(rt),
  )
}
