// Whether the image shows a water or the floor its caustics light. Apart from `../waterShown.ts`, which the core reads: the caustics
// ask the sampled lighting, whose modules reach the core's again.
import { frustumExcludesBox } from '../../../../../math/src/geometry/frustum/box.ts'
import { readThinWaterSetting } from '../../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { drawnFrustum, waterShown } from '../waterShown.ts'
import { carriedBy, type WaterItem } from '../waterWaves.ts'
import { waterCausticsOn } from './causticsLent.ts'

/** Whether the frustum may hold a floor the water's caustics light: under its surface at rest, down to where the pattern has
 *  faded out (`depth` metres), over the box `causticPlan.ts` plans them in. */
function floorInView(item: WaterItem, planes: Float64Array, depth: number) {
  const waves = carriedBy(item)
  if (!waves) return false
  const box = item.bounds!
  return !frustumExcludesBox(
    planes,
    box[0]!,
    waves.level - depth,
    box[2]!,
    box[3]!,
    waves.level,
    box[5]!,
  )
}

/** Whether the image shows the water or the light it throws on its floor: what the time of the water alone changes. */
export function waterOrFloorShown(rt: WebgpuPagesRuntime) {
  if (waterShown(rt)) return true
  if (!waterCausticsOn(rt)) return false
  const { waterItems } = rt.blendState,
    planes = drawnFrustum(rt),
    depth = readThinWaterSetting(rt, 'thinWaterCausticsDepth')
  for (let k = 0; k < waterItems.length; k++)
    if (floorInView(waterItems[k]!, planes, depth)) return true
  return false
}
