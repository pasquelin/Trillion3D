import { previewLevelSize } from '../../../../sdk-core/src/texture/previewLevels.ts'
import type { WebgpuTileAtlas } from './atlas/atlasTypes.ts'
import type { TileTexture } from './tileTexture.ts'
import { sourceSize } from '../texture/pictureSize.ts'
import { videoWithoutFrame } from '../texture/imageExtent.ts'
import { liveImages } from '../texture/liveImages.ts'
import { tailSlotOf, tileKeyOf, tileSlotOf } from './ids.ts'
import { copyTailFromTexture, copyTileFromTexture, tileRegion } from './write.ts'

/** True when a texture's source still has the size its tiles were laid out at, and is the one its
 *  record asks: a cooked chain, read from the cache, always has its size, but no longer fits a
 *  record whose picture went live (`liveImages`); a live picture over a chain (`cooked`) no longer
 *  fits once given back. */
export function pictureFits({ layout, source, texture }: TileTexture) {
  if (source.kind !== 'host') return !texture || !liveImages.has(texture)
  if (source.cooked && !liveImages.has(source.map)) return false
  const [width, height] = sourceSize(source.map)
  return width === layout.width && height === layout.height
}

/** Whether a texture's source can fill the tiles of its slot now: of the size they were laid out at, and no video with no frame. */
export function pictureFills(texture: TileTexture) {
  return (
    pictureFits(texture) &&
    !(texture.source.kind === 'host' && videoWithoutFrame(texture.source.map.image))
  )
}

/**
 * A live texture's new picture, copied from its working texture into every place the texture
 * already holds: its tail and each resident tile, at the level it serves, where they are —
 * read from the pool at copy time, since a pool resize moves them. Nothing is requested, evicted
 * or re-registered: the page table does not move, and no image shows a coarser level while the
 * tiles are copied again. Encoded in `encoder`, after the picture's turn and mips: one submit.
 * Returns how many places were copied.
 */
export function copyLiveTexture(
  encoder: GPUCommandEncoder,
  atlas: WebgpuTileAtlas,
  slot: number,
  source: GPUTexture,
) {
  const { layout } = atlas.textures[slot]
  const pool = atlas.poolOf(slot)
  let copied = 0
  for (const index of pool.occupied()) {
    const id = pool.keyOf(index),
      tailOf = tailSlotOf(id)
    if (tailOf === undefined) {
      if (tileSlotOf(id) !== slot) continue
      const { level, tx, ty } = tileKeyOf(id)
      const [width, height] = previewLevelSize(layout.width, layout.height, level)
      copied++
      copyTileFromTexture(
        encoder,
        pool.texture,
        pool.placeOf(index),
        source,
        level,
        tileRegion(width, height, tx, ty),
      )
    } else if (tailOf === slot) {
      copied++
      copyTailFromTexture(
        encoder,
        pool.texture,
        pool.placeOf(index),
        source,
        [layout.width, layout.height],
        layout.tail,
        layout.last,
      )
    }
  }
  return copied
}
