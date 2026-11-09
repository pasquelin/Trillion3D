/**
 * A material's maps as glTF texture infos: each texture once, its picture once however many
 * textures show it (`png.ts`), its sampler once per set of words, and its placement — `offset`,
 * `rotation`, `repeat` — as `KHR_texture_transform`, the reading the engine gives a glTF slot's
 * transform when it imports one (`scene/host/prepared/textures.ts`).
 */
import type { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import type { Filter, Wrap } from '../../../../../sdk-core/src/world/constants/index.ts'
import { skip, type ExportContext } from './context.ts'
import { encodePng, texturePixels } from './png.ts'

/** The GL number of each filter and wrap mode, as a glTF sampler names them. */
const FILTERS: Record<Filter, number> = {
  nearest: 9728,
  linear: 9729,
  nearestMipNearest: 9984,
  linearMipNearest: 9985,
  nearestMipLinear: 9986,
  linearMipLinear: 9987,
}
const WRAPS: Record<Wrap, number> = { clamp: 33071, mirror: 33648, repeat: 10497 }
/** The magnification filters glTF allows: a mip filter magnifies as its base filter. */
const MAGNIFIED = (filter: Filter) => (filter.startsWith('nearest') ? 9728 : 9729)

/** A texture info: the texture's rank, its UV set and its transform. */
type TextureInfo = { index: number; texCoord?: number; extensions?: Record<string, unknown> }

/** The rank of the sampler of `texture`'s words. */
function samplerOf(context: ExportContext, texture: Texture) {
  const sampler = {
    magFilter: MAGNIFIED(texture.magFilter),
    minFilter: FILTERS[texture.minFilter],
    wrapS: WRAPS[texture.wrapS],
    wrapT: WRAPS[texture.wrapT],
  }
  const key = JSON.stringify(sampler)
  let rank = context.samplers.get(key)
  if (rank === undefined) {
    rank = context.writer.json.samplers!.push(sampler) - 1
    context.samplers.set(key, rank)
  }
  return rank
}

/** The rank of the image `texture` shows, encoded once per picture and orientation; `null` when
 *  its pixels cannot be read here. */
function imageOf(context: ExportContext, texture: Texture) {
  let turns = context.images.get(texture.image)
  if (!turns) context.images.set(texture.image, (turns = new Map()))
  const known = turns.get(texture.flipY)
  if (known !== undefined) return known
  const pixels = texturePixels(texture)
  if (!pixels) return null
  const rank = context.writer.image(encodePng(pixels), 'image/png', texture.name)
  turns.set(texture.flipY, rank)
  return rank
}

/** The rank of `texture` in the document, or `null` when its picture cannot be written (told
 *  once, `texture-image`). */
function textureOf(context: ExportContext, texture: Texture) {
  if (context.textures.has(texture)) return context.textures.get(texture)!
  const source = imageOf(context, texture)
  let rank: number | null = null
  if (source === null) skip(context, texture, 'texture-image')
  else {
    const entry = {
      sampler: samplerOf(context, texture),
      source,
      ...(texture.name && { name: texture.name }),
    }
    rank = context.writer.json.textures!.push(entry) - 1
  }
  context.textures.set(texture, rank)
  return rank
}

/** The `KHR_texture_transform` of `texture`'s placement, or none when it leaves the coordinates as
 *  they are. */
function placement(context: ExportContext, texture: Texture) {
  const { offset, repeat, rotation } = texture
  if (offset.x === 0 && offset.y === 0 && repeat.x === 1 && repeat.y === 1 && rotation === 0)
    return undefined
  context.writer.use('KHR_texture_transform')
  return {
    KHR_texture_transform: {
      ...((offset.x || offset.y) && { offset: [offset.x, offset.y] }),
      ...(rotation && { rotation }),
      ...((repeat.x !== 1 || repeat.y !== 1) && { scale: [repeat.x, repeat.y] }),
    },
  }
}

/** The texture info of a map slot holding `value`, or `undefined` when it holds no texture or one
 *  whose picture cannot be written. */
export function textureInfo(context: ExportContext, value: unknown): TextureInfo | undefined {
  const texture = value as Texture | null | undefined
  if (!texture?.isTexture) return undefined
  const index = textureOf(context, texture)
  if (index === null) return undefined
  const extensions = placement(context, texture)
  return {
    index,
    ...(texture.channel > 0 && { texCoord: texture.channel }),
    ...(extensions && { extensions }),
  }
}
