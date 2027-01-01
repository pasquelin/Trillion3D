// WHAT THE SCENE AND THE SETTINGS ASK OF THE THIN WATER, read by its passes, its targets and what draws beside it.
import { readShadowSetting } from '../../../../sdk-core/src/contracts/shadowOptions.ts'
import { readThinWaterSetting } from '../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { waterRuns } from './waterRuns.ts'

/** Whether the image draws thin water as far as the scene, the module's word and the settings
 *  go: the plan holds a water item, the water module runs and `thinWater` is on
 *  (`waterRuns`). */
export const waterWanted = (rt: WebgpuPagesRuntime) =>
  rt.blendState.waterItems.length > 0 && waterRuns(rt)

/** Whether the settings let the water's passes run over its tiles alone (`WaterFrame.tiled`), whatever the camera:
 *  `thinWaterTiledSceneColorCopy` asks it, with the depth pass that says where the water is, and the scene read at its own size, not from
 *  a copy at half of it (`thinWaterRefractionDownsample`). */
export const waterTilesAllowed = (rt: Parameters<typeof readThinWaterSetting>[0]) =>
  readThinWaterSetting(rt, 'thinWaterDepthPrepass') &&
  readThinWaterSetting(rt, 'thinWaterTiledSceneColorCopy') &&
  readThinWaterSetting(rt, 'thinWaterRefractionDownsample') === 1

/** Whether an image may write the water's vectors over its tiles: water is drawn, its velocity asked, over the tiles alone. */
export const waterTileVelocityWanted = (rt: WebgpuPagesRuntime) =>
  waterWanted(rt) &&
  readThinWaterSetting(rt, 'thinWaterVelocityOutputPass') !== 'none' &&
  waterTilesAllowed(rt)

/** Whether the sun's shadow on the water is asked of the projection of the shadow maps: the programs hold its trace and its switch is
 *  on, each setting read alone. */
export const waterProjectionAsked = (rt: WebgpuPagesRuntime) =>
  readThinWaterSetting(rt, 'thinWaterShadersSupportPagedShadowFiltering') &&
  readThinWaterSetting(rt, 'thinWaterPagedShadowFiltering')

/** Whether the sun's shadow on the water is asked of the classic distance-field cascade: the scene has fields, the shadows are the
 *  classic ones, the programs hold the field shadow and its switch is on, each setting read alone. */
export const waterFieldAsked = (rt: WebgpuPagesRuntime) =>
  !!rt.distanceFields &&
  !readShadowSetting(rt, 'shadowVirtualEnable') &&
  readThinWaterSetting(rt, 'thinWaterShadersSupportFieldShadow') &&
  readThinWaterSetting(rt, 'thinWaterFieldShadow')

/** Whether a filter reads the separated sun, whose target is held as long: either shadow of the sun laid on it afterwards. */
export const waterKeepsSun = (rt: WebgpuPagesRuntime) =>
  waterProjectionAsked(rt) || waterFieldAsked(rt)

/** Whether the refraction is masked: a culling holds a range, and the water's depth is drawn first, which the mask is made from. */
export const waterMasks = (rt: WebgpuPagesRuntime) =>
  readThinWaterSetting(rt, 'thinWaterRefractionCulling') &&
  readThinWaterSetting(rt, 'thinWaterDepthPrepass') &&
  (readThinWaterSetting(rt, 'thinWaterRefractionDistanceCulling') > 0 ||
    readThinWaterSetting(rt, 'thinWaterRefractionFresnelCulling') > 0 ||
    readThinWaterSetting(rt, 'thinWaterRefractionDepthCulling') > 0)
