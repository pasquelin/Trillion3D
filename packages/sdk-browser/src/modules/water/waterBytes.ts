import { texelBytesOf, textureBytesOf } from '../../gpu/core/textureBytes.ts'
import { DEPTH_FORMAT, HDR_FORMAT } from '../../scene/targetFormats.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { readThinWaterSetting } from '../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import { RIPPLE_TEXTURE } from './ripples/layout.ts'
import { waterSeparates, waterWanted } from './waterTargets.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  WATER_DEPTH_FORMAT,
  WATER_MASK_FORMAT,
  WATER_NORMALS_FORMAT,
  WATER_PARAMS_WORDS,
  WATER_SPECULAR_FORMAT,
  WATER_SUN_FORMAT,
  WATER_TILE_PIXELS,
} from './waterLayout.ts'
import { WATER_BED_FORMAT } from './passes/waterBedMotionWgsl.ts'

/** What the images of the fine ripples weigh, with their levels. */
const RIPPLE_BYTES = textureBytesOf(RIPPLE_TEXTURE)!

/**
 * WHAT THE THIN WATER'S TARGETS COST (`WaterTargets`), counted with the frame's extras
 * (`frameExtraBytes`) where the plan holds a water the settings draw: the copy of the scene's colour and
 * depth at `1 / thinWaterRefractionDownsample` of the render size, the water's depth, the
 * refraction mask, the water's surface (normal and reflectance), the separated sun where the programs keep it, the tile mask, list and arguments, and
 * the uniform, the ripples' images where `thinWaterRipples` draws them, and the normals kept for the bed's motion once it is drawn (`WaterBed`),
 * with the own vectors of what moved under the water (`WaterMovers`). The caustics' map is counted with its view
 * (`viewStateBytes`). Zero without water.
 */
export function waterBytes(rt: WebgpuPagesRuntime, width: number, height: number) {
  if (!waterWanted(rt)) return 0
  const factor = readThinWaterSetting(rt, 'thinWaterRefractionDownsample')
  const copy = ceilDiv(width, factor) * ceilDiv(height, factor),
    full = width * height,
    tiles = ceilDiv(width, WATER_TILE_PIXELS) * ceilDiv(height, WATER_TILE_PIXELS)
  const bed = rt.blendState.waterTargets?.bed
  const texel = (format: GPUTextureFormat) => texelBytesOf(format)!
  return (
    copy * (texel(HDR_FORMAT) + texel(WATER_DEPTH_FORMAT)) +
    full *
      (texel(DEPTH_FORMAT) +
        texel(WATER_MASK_FORMAT) +
        texel(WATER_NORMALS_FORMAT) +
        texel(WATER_SPECULAR_FORMAT) +
        (waterSeparates(rt) ? texel(WATER_SUN_FORMAT) : 0)) +
    ceilDiv(tiles, 32) * 4 +
    tiles * 4 +
    16 +
    WATER_PARAMS_WORDS * 4 +
    (readThinWaterSetting(rt, 'thinWaterRipples') ? RIPPLE_BYTES : 0) +
    (bed ? (bed.movers.texture.width > 1 ? 3 : 2) * full * texel(WATER_BED_FORMAT) : 0)
  )
}
