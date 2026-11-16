// What the water's code gives back when the water module stops (`PassSlotCode.release`).
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { releaseEveryView } from '../../../frame/backend/state/view.ts'
import {
  releaseFieldWaterMask,
} from '../../../lighting/shadows/classic/fieldShadow/fieldShadowKit.ts'
import {
  releaseWaterSunProjection,
} from '../../../lighting/shadows/vsm/projection/waterSunProjection.ts'
import { releaseWaterTargets } from '../waterTargets.ts'
import { forgetWaterStandIn } from './waterGroups.ts'
import { waterScenePipelines } from './waterSceneStages.ts'

/**
 * The water module stopped: what the session holds of the water's passes given back at once — in
 * each of its views, the drawn one, the main one and those drawn beside it, the mask of the sun's
 * distance-field shadow on the water; the water's targets (its copies, depths, surface, separated
 * sun, tiles and uniform, with the groups made on them); the mask of the sun projected onto the
 * water; the separated sun's stand-in and the passes' own programs, made once on the session's
 * handle of the device (`waterScenePipelines`, `waterGroups.ts`) —, each texture and buffer retired
 * with the image that may still name it (`retire`). Made again by the first image that draws the
 * water once the module runs. Left: the session's exclusion table, which the front layer and the
 * object shadows cut the water surfaces they draw by whatever the module says, and the blend
 * program's water stage, the blend program's own. Whether it held any.
 */
export function releaseWater(rt: WebgpuPagesRuntime) {
  let held = releaseEveryView(rt, releaseFieldWaterMask)
  const device = rt.gpu.device
  if (!device) return held
  held = releaseWaterTargets(rt.blendState, device) || held
  held = releaseWaterSunProjection(rt.lights.vsm?.res, device) || held
  held = forgetWaterStandIn(device) || held
  const programs = !!waterScenePipelines.known(device)
  waterScenePipelines.forget(device)
  return programs || held
}
