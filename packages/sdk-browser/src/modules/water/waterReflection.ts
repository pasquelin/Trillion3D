import {
  readThinWaterSetting,
  type ThinWaterOptions,
} from '../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import type { WaterFrontSettings } from '../../../../sdk-core/src/contracts/reflectionOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { waterRuns } from './waterRuns.ts'

/** Whether the water's settings have its reflection trace the scene: the water module runs
 *  (`waterRuns`) and its technique is `'enabled'` or `'screenSpace'` (`'captures'` and `'disabled'`
 *  trace nothing). */
export const waterTraces = (rt: Pick<WebgpuPagesRuntime, 'context'>) => {
  const technique = readThinWaterSetting(rt, 'thinWaterReflection')
  return waterRuns(rt) && technique !== 'disabled' && technique !== 'captures'
}

/** The front layer's trace as the water's settings make it, written into one object that each ask rewrites (the reader copies what it keeps). The technique `'enabled'` traces blocks of
 *  `thinWaterReflectionDownsample` pixels a side — of one row with `thinWaterReflectionCheckerboard`—,
 *  its reconstruction as `thinWaterReflectionReconstruction` says, its temporal and bilateral passes as
 *  `thinWaterReflectionDenoising` says. The technique `'screenSpace'` is the screen's march alone, at the
 *  full resolution: no scene ray, no far screen trace, no reconstruction nor bilateral pass, its temporal pass the
 *  one `thinWaterReflectionTemporal` runs. */
const front: { -readonly [K in keyof WaterFrontSettings]: WaterFrontSettings[K] } & {
  block: [number, number]
} = {
  block: [1, 1],
  reconstruction: false,
  temporal: false,
  bilateral: false,
  sceneTraces: true,
  distantTraces: true,
}
const waterFront = (rt: { context: ThinWaterOptions }): WaterFrontSettings => {
  const read = (field: Parameters<typeof readThinWaterSetting>[1]) =>
    readThinWaterSetting(rt, field)
  const screen = read('thinWaterReflection') === 'screenSpace'
  const side = screen ? 1 : (read('thinWaterReflectionDownsample') as number)
  const denoising = read('thinWaterReflectionDenoising') as boolean
  front.block[0] = side
  front.block[1] = !screen && read('thinWaterReflectionCheckerboard') ? 1 : side
  front.reconstruction = !screen && (read('thinWaterReflectionReconstruction') as boolean)
  front.temporal = screen ? (read('thinWaterReflectionTemporal') as boolean) : denoising
  front.bilateral = !screen && denoising
  front.sceneTraces = !screen
  front.distantTraces = !screen
  return front
}

/**
 * WHAT THE SCENE'S WATER ASKS OF THE FRONT LAYER, or nothing: the plan holds a thin water whose
 * settings trace the scene (`waterTraces`). This is the water's gate on the reflections' indirect light: the
 * trace answers the nearest covering transparent surface as the opaque one, where the level traces, whatever
 * `reflectionFrontLayer` says (`resolveReflections`), in blocks of the side
 * `thinWaterReflectionDownsample` says, its reconstruction and denoising on as the water's settings leave
 * them, and the water's fragment reads the radiance it wrote (`surfaceReflection`). Read by the front
 * pass and the trace's frame; the compile of the front stage asks `waterTraces` of the items it is made for.
 * `joining`: layers about to join hold a water surface (`prepareJoiningStages`) — the plan holds it
 * from their join on, and the stage their first image binds is made before it.
 */
export const waterFrontOf = (
  rt: Pick<WebgpuPagesRuntime, 'blendState' | 'context'>,
  joining = false,
): WaterFrontSettings | undefined =>
  (joining || rt.blendState.waterItems.length > 0) && waterTraces(rt) ? waterFront(rt) : undefined
