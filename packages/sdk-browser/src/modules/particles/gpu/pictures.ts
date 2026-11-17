// The pictures the pools' flipbooks name (`ParticleFlipbook.image`), one texture a picture whatever
// the pools that share it: copied at the first image that draws one of its pools, its mip levels
// drawn in that image's encoder, each the mean of four texels of the one above (`drawImageLevels`),
// and given back once no pool names it.
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import type { HostImage } from '../../../../../sdk-core/src/contracts/hostImage.ts'
import { drawImageLevels, heldImageTexture } from '../../../post/filters/heldImage.ts'
import { filterPrograms, type FilterPairs } from '../../../post/filters/filterPrograms.ts'
import { mipLevelCountFor } from '../../../materials/texture/tiles.ts'
import type { LandingGate } from '../../../lighting/deferred/compileLedger.ts'
import { PARTICLE_DRAW_PASS } from '../../../diagnostic/time/stage/passLabels.ts'

/** The format a picture is held in: display colours read as linear light, a straight opacity. */
const PICTURE_FORMAT: GPUTextureFormat = 'rgba8unorm-srgb'
/** The program that draws a picture's levels, known ahead at each frame entry a pool has one. */
const HALVE: FilterPairs = [['halve', PICTURE_FORMAT]]

/** What a pool's draw keeps of its picture: the picture it named, and its view once it is ready. */
export type PictureHold = { pictureOf?: HostImage; picture?: GPUTextureView }

type Picture = {
  held: ReturnType<typeof heldImageTexture<HostImage>>
  view?: GPUTextureView
  users: number
}

/** Whether the program that draws the pictures' levels on `device` is compiled, swapped in where it
 *  is not under the image's frame gate `gate` (`filterPrograms`, `swapped`): started after the
 *  session's first image, no frame held, a page's read waiting for it and its landing drawing a view
 *  at rest again. An image without a gate (a test's) knows it ahead (`filterPrograms`, `ahead`) and
 *  reads whether it is compiled alone. */
function levelsSwapped(device: GPUDevice, gate: LandingGate | undefined) {
  const filters = filterPrograms(device)
  if (gate) return filters.swapped(HALVE, gate)
  filters.ahead(HALVE)
  return filters.ready(HALVE)
}

/**
 * The pools' pictures on `device`: `of` brings a pool's hold to the picture its flipbook names now
 * — the one it named before given back, the new one taken — and gives its view once the texture is
 * copied and its levels drawn in `encoder`; none while the program that draws them compiles,
 * swapped in (`levelsSwapped`): the pool left out of the image meanwhile, as it is until its
 * picture is copied, no frame held. A picture past the device's textures refuses its pool by name,
 * told to `fail` once. `forget` gives a pool's hold back, `dispose` every picture.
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
  /** The view of `image`'s texture, its levels drawn in `encoder` at the first ask that finds
   *  their program compiled (`levelsSwapped`, `gate`). */
  const viewOf = (
    picture: Picture,
    image: HostImage,
    encoder: GPUCommandEncoder,
    gate: LandingGate | undefined,
  ) => {
    if (picture.view) return picture.view
    if (!levelsSwapped(device, gate)) return undefined
    const levels = mipLevelCountFor(image.width, image.height),
      texture = picture.held.of(image, levels)
    drawImageLevels(device, encoder, texture, levels, PICTURE_FORMAT, PARTICLE_DRAW_PASS)
    return (picture.view = texture.createView())
  }
  return {
    /** `pool`'s picture view in `kept`, brought to its flipbook's picture; none while not ready,
     *  the program of its levels swapped in under the image's frame gate `gate` (`levelsSwapped`). */
    of(
      pool: ParticlePool,
      kept: PictureHold,
      encoder: GPUCommandEncoder,
      gate: LandingGate | undefined,
    ) {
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
      return (kept.picture = viewOf(pictures.get(kept.pictureOf)!, kept.pictureOf, encoder, gate))
    },
    /** The program that draws the pictures' levels, known ahead where one of `pools` has a picture:
     *  the frame entry's, asked for the session's first image, which waits for it, started after
     *  it, no frame held (`filterPrograms`, `ahead`). */
    ask(pools: readonly ParticlePool[]) {
      for (let at = 0; at < pools.length; at++)
        if (pools[at].spawn.flipbook) return filterPrograms(device).ahead(HALVE)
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
