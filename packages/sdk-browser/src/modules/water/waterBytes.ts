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
  WATER_TILE_ARGS,
  WATER_TILE_DRAWS,
  WATER_TILE_PIXELS,
} from './waterLayout.ts'

/** What the images of the fine ripples weigh, with their levels. */
const RIPPLE_BYTES = textureBytesOf(RIPPLE_TEXTURE)!

/**
 * WHAT THE THIN WATER'S TARGETS COST (`WaterTargets`), counted with the frame's extras
 * (`frameExtraBytes`) where the plan holds a water the settings draw: the copy of the scene's colour and
 * depth at `1 / thinWaterRefractionDownsample` of the render size (the depth counted though held only while the scene is copied and a pause after,
 * `holdDepthCopy`: a camera that comes to the surface asks no new budget), the water's depth, the
 * refraction mask, the water's surface (normal and reflectance), the separated sun where the programs keep it, the tile mask, the two lists, their counts and draws, and
 * the uniform, and the ripples' images where `thinWaterRipples` draws them. The caustics' map is counted with its view
 * (`viewStateBytes`). Zero without water.
 */
export function waterBytes(rt: WebgpuPagesRuntime, width: number, height: number) {
  if (!waterWanted(rt)) return 0
  const factor = readThinWaterSetting(rt, 'thinWaterRefractionDownsample')
  const copy = ceilDiv(width, factor) * ceilDiv(height, factor),
    full = width * height,
    tiles = ceilDiv(width, WATER_TILE_PIXELS) * ceilDiv(height, WATER_TILE_PIXELS)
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
    // The list and the grown one; the counts, the draws, the indirect dispatch and the count alone.
    tiles * 8 +
    (WATER_TILE_ARGS.words + WATER_TILE_DRAWS.words + 4) * 4 +
    WATER_PARAMS_WORDS * 4 +
    (readThinWaterSetting(rt, 'thinWaterRipples') ? RIPPLE_BYTES : 0)
  )
}
