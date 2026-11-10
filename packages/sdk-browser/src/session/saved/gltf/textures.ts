/**
 * A material's maps as glTF texture infos: each texture once per picture it is written with
 * (`pictures.ts`), each picture once however many textures show it (`png.ts`), its sampler once
 * per set of words, the primitive's UV set it reads (`Wearer.sets`), and its placement — `offset`,
 * `rotation`, `repeat` — as `KHR_texture_transform`. glTF places a texture by `T · R · S` (slide,
 * turn, stretch), as a texture that stretches first does (`repeatFirst`, every one the engine's
 * importer reads, `scene/host/prepared/textures.ts`); any other by `T · S · R(−rotation)`
 * (`composeAffine2`): the same matrix where nothing turns or the stretch is one number on both
 * axes, so the placement is written as it is; such a texture turned and stretched unevenly has no
 * glTF placement of its matrix, and is written with its numbers, told (`texture-transform`).
 */
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import type { Filter, Wrap } from '../../../../../sdk-core/src/world/constants/index.ts'
import { rankOf, skip, type ExportContext, type Wearer } from './context.ts'
import { encodePng } from './png.ts'
import { shownPicture, type Picture } from './pictures.ts'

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

/** The rank of the image of `picture`, encoded once; `null` when its pixels cannot be read here. */
function imageOf(context: ExportContext, picture: Picture, name: string) {
  const known = context.images.get(picture.key)
  if (known !== undefined) return known
  const pixels = picture.pixels()
  const rank = pixels && context.writer.image(encodePng(pixels), 'image/png', name)
  context.images.set(picture.key, rank)
  return rank
}

/** The rank of `texture` written with `picture`, or `null` when the picture cannot be written
 *  (each texture it is made of told once, `texture-image`). */
function textureOf(context: ExportContext, texture: Texture, picture: Picture) {
  const key = `${rankOf(context, texture)} ${picture.key}`
  const known = context.textures.get(key)
  if (known !== undefined) return known
  const source = imageOf(context, picture, texture.name)
  let rank: number | null = null
  if (source === null) for (const made of picture.sources) skip(context, made, 'texture-image')
  else {
    const entry = {
      sampler: samplerOf(context, texture),
      source,
      ...(texture.name && { name: texture.name }),
    }
    rank = context.writer.json.textures!.push(entry) - 1
  }
  context.textures.set(key, rank)
  return rank
}

/** The `KHR_texture_transform` of `texture`'s placement, or none when it leaves the coordinates as
 *  they are; turned before it is stretched unevenly, told (`texture-transform`). */
function placement(context: ExportContext, texture: Texture) {
  const { offset, repeat, rotation } = texture
  if (offset.x === 0 && offset.y === 0 && repeat.x === 1 && repeat.y === 1 && rotation === 0)
    return undefined
  if (!texture.repeatFirst && rotation !== 0 && repeat.x !== repeat.y)
    skip(context, texture, 'texture-transform')
  context.writer.use('KHR_texture_transform')
  return {
    KHR_texture_transform: {
      ...((offset.x || offset.y) && { offset: [offset.x, offset.y] }),
      ...(rotation && { rotation }),
      ...((repeat.x !== 1 || repeat.y !== 1) && { scale: [repeat.x, repeat.y] }),
    },
  }
}

/** The texture info of `m`'s map `field` worn by `wearer`, written with `picture` (the one its
 *  texture shows unless given); `undefined` when it holds no texture, one whose picture cannot be
 *  written, or one reading a UV set the wearer does not hold (told, `uv-set`). */
export function textureInfo(
  context: ExportContext,
  m: Material,
  field: string,
  wearer: Wearer,
  picture?: Picture,
): TextureInfo | undefined {
  const texture = m[field] as Texture | null | undefined
  if (!texture?.isTexture) return undefined
  const set = wearer.sets.indexOf(texture.channel)
  if (set < 0) return void skip(context, m, 'uv-set', field)
  const index = textureOf(context, texture, picture ?? shownPicture(context, texture))
  if (index === null) return undefined
  const extensions = placement(context, texture)
  return {
    index,
    ...(set > 0 && { texCoord: set }),
    ...(extensions && { extensions }),
  }
}
