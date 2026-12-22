import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { mipSize } from '../../../../math/src/scalar/integers.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { madeTextureBytes } from '../../gpu/core/textureBytes.ts'
import { imageTexture } from '../../gpu/core/imageTexture.ts'
import { levelView } from '../../gpu/core/textureViews.ts'
import { downsampleGroup, downsampleUniform } from './downsampleChain.ts'
import { filterPrograms } from './filterPrograms.ts'
import { fullscreenDraw } from './fullscreenDraw.ts'

/**
 * A PAGE PICTURE HELD AS A TEXTURE: `of(image, mips)` is the texture `image` is copied into —
 * `format`, `mips` levels, the copy not premultiplied —, made at the first ask and again when the
 * page gives another picture object, the old one retired with the frame that may still name it.
 * `fresh` says whether the last `of` made it, the levels under the first still to be drawn;
 * `release` gives it back, `bytes` is what it holds. The metering mask and the bloom's dirt mask
 * are held so.
 */
export function heldImageTexture<Image extends { width: number; height: number }>(
  device: GPUDevice,
  label: string,
  format: GPUTextureFormat,
) {
  let held: { image: Image; texture: GPUTexture } | undefined
  let fresh = false
  const release = () => {
    if (held) retire(device, held.texture)
    held = undefined
  }
  return joined({
    /** Whether the last `of` made the texture. */
    get fresh() {
      return fresh
    },
    /** The texture of `image`, of `mips` levels when it is made. */
    of(image: Image, mips = 1) {
      fresh = held?.image !== image
      if (fresh) {
        release()
        const size = { width: image.width, height: image.height }
        const texture = imageTexture(device, { label, size, format, mipLevelCount: mips }, image)
        held = { image, texture }
      }
      return held!.texture
    },
    /** Bytes of the texture. */
    get bytes() {
      return held ? madeTextureBytes(held.texture) : 0
    },
    release,
  })
}

/**
 * Draws the mip levels 1 to `levels − 1` of `texture`, of `format`, in `encoder`, each the mean of
 * four texels of the one above (the downsample's `halve`), the passes named `label`. Whether they
 * are drawn: none is while the program compiles, so the caller, which had it swapped in ahead
 * (`filterPrograms`, `swapped`), draws them again.
 */
export function drawImageLevels(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  texture: GPUTexture,
  levels: number,
  format: GPUTextureFormat,
  label: string,
) {
  const filters = filterPrograms(device)
  const draw = fullscreenDraw(label)
  const halve = filters.pipeline('halve', format)
  if (!halve.ready) return false
  const pipeline = halve.get()!
  const sizeAt = (level: number) => [mipSize(texture.width, level), mipSize(texture.height, level)]
  for (let level = 1; level < levels; level++) {
    const uniform = downsampleUniform(device, label, sizeAt(level), sizeAt(level - 1))
    const reads = levelView(texture, level - 1)
    const group = downsampleGroup(device, filters, reads, uniform)
    draw(encoder, levelView(texture, level), pipeline, group)
    retire(device, uniform)
  }
  return true
}
