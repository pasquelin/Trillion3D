// The caustics as the shadow maps' projection plans them (`modules/shadows/pagedShadow/frame/pagedShadowProject.ts`), for the
// first sun it projects: lent by the `water` family's code as it loads (`../passes/waterCode.ts`), none before. Always loaded: a
// world without water fetches none of the code.
import { readThinWaterSetting } from '../../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { samplesSuns } from '../../sampledLights/engine.ts'
import { waterWanted } from '../waterTargets.ts'
import type { planImageCaustics } from './causticsPass.ts'

type Plan = typeof planImageCaustics

/** What the code lent, none before it arrived. */
let lent: Plan | undefined

/** Lends the code's plan: told once, by the code as its family loads it. */
export const lendWaterCaustics = (plan: Plan) => void (lent = plan)

/** Plans the caustics of the image (`planImageCaustics`); nothing while the code is absent or they are off (`waterCausticsOn`). */
export const planWaterCaustics: Plan = (rt, device, cam, projection, lights) => {
  if (waterCausticsOn(rt)) lent?.(rt, device, cam, projection, lights)
}

/** Whether the sun's pass holds the read of the caustics (`ContractKey.caustics`): asked for, over water the view may draw,
 *  its suns lit by that pass: the sampled lighting reads no caustics (`samplesSuns`). */
export const waterCausticsOn = (rt: WebgpuPagesRuntime) =>
  !!readThinWaterSetting(rt, 'thinWaterCaustics') && waterWanted(rt) && !samplesSuns(rt)
