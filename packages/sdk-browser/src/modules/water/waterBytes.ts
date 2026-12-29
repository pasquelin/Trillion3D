import { texelBytesOf, textureBytesOf } from '../../gpu/core/textureBytes.ts'
import { bindableBytes } from '../../gpu/core/storageBuffer.ts'
import { DEPTH_FORMAT, HDR_FORMAT } from '../../scene/targetFormats.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { readThinWaterSetting } from '../../../../sdk-core/src/contracts/thinWaterOptions.ts'
import { RIPPLE_LAYOUT, RIPPLE_TEXTURE } from './ripples/layout.ts'
import { waterKeepsSun, waterMasks, waterTilesAllowed, waterWanted } from './waterAsked.ts'
import { waterFitsTiles, waterShown } from './waterShown.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  WATER_BED_FORMAT,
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

/** What the images of the fine ripples weigh, with their levels, and the uniform that says where they lie. */
const RIPPLE_BYTES = textureBytesOf(RIPPLE_TEXTURE)! + RIPPLE_LAYOUT.words * 4
/** What the tiles' buffers weigh whatever the size: the arguments of the draw, the draws of the two lists, the arguments of the dispatch and the count (`waterTileBuffers`). */
const TILE_ARGUMENT_BYTES =
  bindableBytes(WATER_TILE_ARGS.words * 4) +
  bindableBytes(WATER_TILE_DRAWS.words * 4) +
  bindableBytes(12) +
  bindableBytes(4)

/** What the bed's motion keeps once an image drew it (`WaterBed`), for `texels`: the water's normals of two images, and the own vectors
 *  of what moved under it (`WaterMovers`) once something did, and
 *  its uniform. */
function bedBytes(rt: WebgpuPagesRuntime, texels: number) {
  const bed = rt.blendState.waterTargets?.bed
  if (!bed) return 0
  const { width, height } = bed.movers.texture
  return (2 * texels + width * height) * texelBytesOf(WATER_BED_FORMAT)! + bed.since.size
}

/** What targets of `width` × `height` weigh (`WaterTargets`): the copy of the scene's colour and depth at `1 / factor` of that size (the depth
 *  where `copied`, `copiesDepth`), the
 *  water's depth, the water's surface (normal and reflectance), the refraction mask where `masked`, the sun apart where `separate`, the
 *  tiles' buffers and the uniform. */
function targetBytes(
  width: number,
  height: number,
  factor: number,
  copied: boolean,
  masked: boolean,
  separate: boolean,
) {
  const copy = ceilDiv(width, factor) * ceilDiv(height, factor),
    full = width * height,
    tiles = ceilDiv(width, WATER_TILE_PIXELS) * ceilDiv(height, WATER_TILE_PIXELS)
  const texel = (format: GPUTextureFormat) => texelBytesOf(format)!
  return (
    copy * (texel(HDR_FORMAT) + (copied ? texel(WATER_DEPTH_FORMAT) : 0)) +
    full *
      (texel(DEPTH_FORMAT) +
        texel(WATER_NORMALS_FORMAT) +
        texel(WATER_SPECULAR_FORMAT) +
        (masked ? texel(WATER_MASK_FORMAT) : 0) +
        (separate ? texel(WATER_SUN_FORMAT) : 0)) +
    bindableBytes(ceilDiv(tiles, 32) * 8) +
    // The list and the grown one.
    2 * bindableBytes(tiles * 4) +
    TILE_ARGUMENT_BYTES +
    WATER_PARAMS_WORDS * 4
  )
}

/** Whether the copy of the scene's depth is held, or this image may make it: told before it does, so that the pools leave it
 *  its room. A camera that may cross the surface has a corner of the water's box behind it: its rectangle is the whole view. */
const copiesDepth = (rt: WebgpuPagesRuntime) =>
  !!rt.blendState.waterTargets?.sceneDepth ||
  readThinWaterSetting(rt, 'thinWaterUnderwaterFogWhenCameraIsAboveWater') ||
  !waterTilesAllowed(rt) ||
  (waterShown(rt) && !waterFitsTiles(rt))

/**
 * WHAT THE THIN WATER'S TARGETS COST, counted with the frame's extras (`frameExtraBytes`): where the plan holds a water the settings
 * draw, the targets of a frame allocated at `width` × `height` (`FrameSize.renderWidth`), with the ripples where `thinWaterRipples`
 * draws them and what the bed's motion keeps; zero where it holds none. What is still kept a second for a water that left (`followWater`) is asked of no budget: the
 * device's ledger counts it live, which the funding reads beside what a frame asks (`fundFrameTargets`). The caustics' map is counted with its view (`viewStateBytes`).
 */
export function waterBytes(rt: WebgpuPagesRuntime, width: number, height: number) {
  if (!waterWanted(rt)) return 0
  return (
    targetBytes(
      width,
      height,
      readThinWaterSetting(rt, 'thinWaterRefractionDownsample'),
      copiesDepth(rt),
      waterMasks(rt),
      waterKeepsSun(rt),
    ) +
    (readThinWaterSetting(rt, 'thinWaterRipples') ? RIPPLE_BYTES : 0) +
    bedBytes(rt, width * height)
  )
}
