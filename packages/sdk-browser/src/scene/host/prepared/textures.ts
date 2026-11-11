/**
 * The textures of the prepared scene, built from the texture table and the images the scene
 * tables locate, under the rules the host loader applied — since the scene the engine draws is
 * proven by being the same scene:
 *
 * - one texture per image AND sampler rank: two table ranks naming both alike share it, and
 *   the rank it answers to is the first of them (the preview the sidecar bakes is found by it);
 *   an image is its address, or its view, save a `data:` address, which is its record's alone;
 * - one image decoded per image rank: a second texture of the same image is a copy sharing it;
 * - a slot reading another coordinate set, or declaring a transform, is a copy of its texture —
 *   the transform composed from what the slot declares, in glTF's order (`repeatFirst`) — and
 *   only a copy on the first coordinate set keeps the texture's rank;
 * - colour maps are sRGB, the rest linear; rows are not flipped;
 * - each is the engine's texture record itself (`Texture`), its transform composed as it is placed;
 * - each, a copy included, is filed by the image it shows: what a model's image replaced live
 *   reaches (`LoadedModel.setImage`).
 */
import type { TableTextureSlot } from '../../../../../sdk-core/src/scene/core/tableSurfaces.ts'
import { TABLE_FILTERS } from '../../../../../sdk-core/src/scene/core/tableSurfaces.ts'
import type { PreparedSceneTables } from '../../../../../sdk-core/src/scene/core/tableContracts.ts'
import type { TableDocument } from '../../../../../sdk-core/src/scene/core/tableDocuments.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'

type Made = Promise<Texture | null>

/** `texture`, filed in `shown` as showing image `rank`. */
function filed(texture: Texture, rank: number, shown: Map<Texture, number>) {
  shown.set(texture, rank)
  return texture
}

/** The texture holding image `rank`: the first request owns it, later ones copy it; each filed in
 *  `shown`. */
function imageSources(images: (rank: number) => Promise<unknown>, shown: Map<Texture, number>) {
  const sources = new Map<number, Made>()
  return (rank: number) => {
    const held = sources.get(rank)
    if (held) return held.then((texture) => texture && filed(texture.clone(), rank, shown))
    const made = images(rank).then((image) => {
      if (image === null) return null
      const texture = new Texture(image)
      texture.colorSpace = 'linear'
      return filed(texture, rank, shown)
    })
    sources.set(rank, made)
    return made
  }
}

/** `built` named and sampled as the table declares texture `rank`, which it now answers to. */
function declare(
  built: Texture,
  declared: PreparedSceneTables['textures'][number],
  image: TableDocument['images'][number],
  rank: number,
  ranks: Map<Texture, number>,
) {
  built.flipY = false
  built.name = declared.name || image.name || ''
  if (!built.name && image.uri !== null && !image.uri.startsWith('data:image/'))
    built.name = image.uri
  built.magFilter = TABLE_FILTERS[declared.magFilter]
  built.minFilter = TABLE_FILTERS[declared.minFilter]
  built.wrapS = declared.wrapS
  built.wrapT = declared.wrapT
  ranks.set(built, rank)
  return built
}

/** The texture `slot` reads: a copy when it reads another coordinate set than the first, or a
 *  transform that moves the coordinates; colour maps are sRGB. */
function slotTexture(
  texture: Texture,
  slot: TableTextureSlot,
  colour: boolean,
  ranks: Map<Texture, number>,
  shown: Map<Texture, number>,
) {
  const { transform, texCoord, slotTexCoord } = slot
  const moved =
    !!transform && (!!transform.offset || transform.rotation !== null || !!transform.scale)
  // The loader's two steps: a slot naming another set than the first reads a copy of the
  // texture; a transform that moves the coordinates, or names another set again, a copy of that.
  if (slotTexCoord > 0 || moved || texCoord !== slotTexCoord) {
    const rank = ranks.get(texture),
      image = shown.get(texture)
    texture = texture.clone()
    if (image !== undefined) filed(texture, image, shown)
    texture.channel = texCoord
    if (transform?.offset) texture.offset.set(transform.offset[0], transform.offset[1])
    if (transform && transform.rotation !== null) texture.rotation = transform.rotation
    if (transform?.scale) texture.repeat.set(transform.scale[0], transform.scale[1])
    // glTF stretches the coordinates, then turns them, then slides them (`Translation · Rotation ·
    // Scale`, `KHR_texture_transform`).
    texture.repeatFirst = true
    // A copy made for the slot's own set answers to no rank, as the loader published none for
    // it; a copy the transform alone made keeps its texture's, whatever set it then reads.
    if (rank !== undefined && slotTexCoord === 0) ranks.set(texture, rank)
  }
  if (colour) texture.colorSpace = 'srgb'
  return texture
}

/**
 * The textures of `tables` for the images of `document`: `slot` resolves a material's map slot
 * to its texture record, or `null` when its image could not be read.
 */
export function preparedTextures(
  tables: PreparedSceneTables,
  document: TableDocument,
  images: (rank: number) => Promise<unknown>,
  /** The rank each built texture answers to, keyed by the texture: what the engine finds the
   *  baked chain of a texture by in its cache (`materials/texture/textureCaches.ts`). */
  ranks: Map<Texture, number>,
  /** The rank of the image each built texture shows, a copy's included, keyed by the texture:
   *  `TexturePreview.image`, what a model's image replaced live reaches (`LoadedModel.setImage`). */
  shown = new Map<Texture, number>(),
) {
  const source = imageSources(images, shown)
  const folded = new Map<string, Made>()

  const textureOf = (rank: number) => {
    const declared = tables.textures[rank]
    const image = declared?.image == null ? undefined : document.images[declared.image]
    if (!image) return Promise.resolve(null)
    // A `data:` address is its record's own: the stand-in every image the cache bakes whole may
    // name (`materials/texture/skip.ts`) is as many images as records.
    const origin = image.uri?.startsWith('data:') ? `#${declared.image}` : image.uri || image.view
    const key = `${origin}:${declared.sampler ?? undefined}`
    let texture = folded.get(key)
    if (!texture) {
      texture = source(declared.image!).then(
        (built) => built && declare(built, declared, image, rank, ranks),
      )
      folded.set(key, texture)
    }
    return texture
  }

  return async (slot: TableTextureSlot, colour: boolean) => {
    const texture = await textureOf(slot.texture)
    return texture && slotTexture(texture, slot, colour, ranks, shown)
  }
}
