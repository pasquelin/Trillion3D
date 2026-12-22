import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import type {
  BloomDirtImage,
  ResolvedBloomDirtMask,
} from '../../../../../sdk-core/src/contracts/bloomDirtOptions.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { levelView } from '../../../gpu/core/textureViews.ts'
import { BLOOM_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { mipLevelCountFor } from '../../../materials/texture/tiles.ts'
import { filterPrograms, type FilterPairs } from '../../../post/filters/filterPrograms.ts'
import type { LandingGate } from '../../../lighting/deferred/compileLedger.ts'
import { drawImageLevels, heldImageTexture } from '../../../post/filters/heldImage.ts'

/** The format the dirt mask is held in: a picture of display colours, read as linear light. */
const DIRT_FORMAT: GPUTextureFormat = 'rgba8unorm-srgb'
const LEVELS: FilterPairs = [['halve', DIRT_FORMAT]]

/** Whether the dirt mask is drawn: a picture, an intensity, and a glow that has one. */
export const dirtShows = (dirt: ResolvedBloomDirtMask, intensity: number) =>
  dirt.image !== undefined && dirt.intensity > 0 && intensity > 0

/** At a frame's entry (`../../../frame/loop/framePipelines.ts`), the program that draws the mask's mip
 *  levels, swapped in: the glow drawn without its mask until it lands. */
export const askDirtMask = (device: GPUDevice, gate: LandingGate) =>
  filterPrograms(device).swapped(LEVELS, gate)

/**
 * The mip level a mask of `mask` texels is read at over an image of `image` texels, as the GPU
 * picks it from the mask's texels one pixel of the image steps over — the larger of the two ratios,
 * its logarithm, rounded —, no finer than the mask itself and no coarser than its last level.
 */
export function dirtLevel(mask: BloomDirtImage, image: readonly number[]) {
  const ratio = Math.max(mask.width / image[0], mask.height / image[1])
  return clamp(Math.round(Math.log2(ratio)), 0, mipLevelCountFor(mask.width, mask.height) - 1)
}

/**
 * THE DIRT MASK ON THE DEVICE: the picture the page gave, copied into a texture, each mip level the
 * mean of four texels of the one above (`drawImageLevels`), so a mask larger than the image is read at
 * the level its size asks (`dirtLevel`), not at its own: through a view of that level alone, so the
 * composition reads it as it reads any image. Made at the first image that shows it and again when
 * the page gives another picture.
 */
export function createDirtMask(device: GPUDevice) {
  const held = heldImageTexture<BloomDirtImage>(device, BLOOM_PASS, DIRT_FORMAT)
  let views: (GPUTextureView | undefined)[] = []
  let leveled = false
  return joined({
    /** The view of the mask's level `level`: `image` copied into a texture, with its mip levels
     *  drawn in `encoder`, when it is not the picture the last call held; none while the program
     *  that draws them is not compiled, the call made again with the next image. */
    view(encoder: GPUCommandEncoder, image: BloomDirtImage, level: number) {
      const levels = mipLevelCountFor(image.width, image.height)
      const texture = held.of(image, levels)
      if (held.fresh) {
        leveled = false
        views = []
      }
      leveled ||= drawImageLevels(device, encoder, texture, levels, DIRT_FORMAT, BLOOM_PASS)
      if (!leveled) return undefined
      return (views[level] ??= levelView(texture, level))
    },
    /** Bytes of the mask's texture. */
    get bytes() {
      return held.bytes
    },
    /** The texture given back: the page set no mask. */
    release: held.release,
  })
}
