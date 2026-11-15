// The pictures the pools' flipbooks name (`ParticleFlipbook.image`), one texture a picture whatever
// the pools that share it, as Unreal's sprites share their material's texture: copied at the first
// image that draws one of its pools, its mip levels drawn in that image's encoder, each the mean of
// four texels of the one above (`drawImageLevels`), and given back once no pool names it.
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import type { HostImage } from '../../../../../sdk-core/src/contracts/hostImage.ts'
import { drawImageLevels, heldImageTexture } from '../../../post/filters/heldImage.ts'
import { filterPrograms, type FilterPairs } from '../../../post/filters/filterPrograms.ts'
import { mipLevelCountFor } from '../../../materials/texture/tiles.ts'
import { PARTICLE_DRAW_PASS } from '../../../diagnostic/time/stage/passLabels.ts'

/** The format a picture is held in: display colours read as linear light, a straight opacity. */
const PICTURE_FORMAT: GPUTextureFormat = 'rgba8unorm-srgb'
/** The program that draws a picture's levels, asked at every image a pool has a picture. */
const HALVE: FilterPairs = [['halve', PICTURE_FORMAT]]

/** What a pool's draw keeps of its picture: the picture it named, and its view once it is ready. */
export type PictureHold = { pictureOf?: HostImage; picture?: GPUTextureView }

type Picture = {
  held: ReturnType<typeof heldImageTexture<HostImage>>
  view?: GPUTextureView
  users: number
}

/**
 * The pools' pictures on `device`: `of` brings a pool's hold to the picture its flipbook names now
 * — the one it named before given back, the new one taken — and gives its view once the texture is
 * copied and its levels drawn in `encoder`; none while the program that draws them compiles (asked
 * then: the frame entry asks it too, `ask`). A picture past the device's textures refuses its pool
 * by name, told to `fail` once. `forget` gives a pool's hold back, `dispose` every picture.
 */
export function createParticlePictures(device: GPUDevice, fail: (error: unknown) => void) {
  const pictures = new Map<HostImage, Picture>(),
    most = device.limits.maxTextureDimension2D
  const give = (image: HostImage) => {
    const picture = pictures.get(image)
    if (!picture || --picture.users > 0) return
    picture.held.release()
    pictures.delete(image)
  }
  const take = (image: HostImage) => {
    let picture = pictures.get(image)
    if (!picture) {
      const held = heldImageTexture<HostImage>(device, PARTICLE_DRAW_PASS, PICTURE_FORMAT)
      pictures.set(image, (picture = { held, users: 0 }))
    }
    picture.users++
    return picture
  }
  /** The view of `image`'s texture, its levels drawn in `encoder` at the first ask. */
  const viewOf = (picture: Picture, image: HostImage, encoder: GPUCommandEncoder) => {
    if (picture.view) return picture.view
    const levels = mipLevelCountFor(image.width, image.height),
      texture = picture.held.of(image, levels)
    if (!drawImageLevels(device, encoder, texture, levels, PICTURE_FORMAT, PARTICLE_DRAW_PASS))
      return void filterPrograms(device).ask(HALVE)
    return (picture.view = texture.createView())
  }
  return {
    /** `pool`'s picture view in `kept`, brought to its flipbook's picture; none while not ready. */
    of(pool: ParticlePool, kept: PictureHold, encoder: GPUCommandEncoder) {
      const image = pool.spawn.flipbook?.image
      if (image !== kept.pictureOf) {
        if (kept.pictureOf) give(kept.pictureOf)
        kept.picture = kept.pictureOf = undefined
        if (image && Math.max(image.width, image.height) > most) {
          pool.refused = true
          fail(new Error(`PARTICLE_FLIPBOOK: a picture past the device's ${most} texels a side`))
        } else if (image) take((kept.pictureOf = image))
      }
      if (!kept.pictureOf || kept.picture) return kept.picture
      return (kept.picture = viewOf(pictures.get(kept.pictureOf)!, kept.pictureOf, encoder))
    },
    /** Asks the program that draws the pictures' levels off the frame, where one of `pools` has a
     *  picture: the frame entry's, the image held until it lands. */
    ask(pools: readonly ParticlePool[]) {
      for (let at = 0; at < pools.length; at++)
        if (pools[at].spawn.flipbook) return filterPrograms(device).ask(HALVE)
    },
    /** Gives `kept`'s picture back. */
    forget(kept: PictureHold) {
      if (kept.pictureOf) give(kept.pictureOf)
      kept.pictureOf = kept.picture = undefined
    },
    dispose() {
      for (const picture of pictures.values()) picture.held.release()
      pictures.clear()
    },
  }
}

export type ParticlePictures = ReturnType<typeof createParticlePictures>
