import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import { texelFormatOf, texelsReason } from '../../../../sdk-core/src/texture/texelFormats.ts'
import { finiteHalf, storedHalf } from '../../../../math/src/float/half.ts'
import { writeTexels } from '../virtual/write.ts'

/**
 * THE RAW TEXELS A PAGE GAVE (`texture.data`), as the texture paths read them — where a texture is
 * filled, baked or measured, never by the core: the gate that names a storage it cannot read
 * (`texelsRefusal`), and the texels four channels a texel in their own storage, bytes
 * (`textureRgba`), half floats or floats (`textureFloats`), a grey or a colour widened opaque as
 * Unreal samples a G8 or an RGB8 texture, once a version of them (`fourChannels`), and how they go
 * up (`writeRowsUp`).
 */

/** A half float of one, the alpha a colour of half floats is widened with. */
const HALF_ONE = 0x3c00

/** The arrays raw texels are given in. */
type Texels = Uint8Array | Uint16Array | Float32Array

/** Texels four channels a texel, with the size they span. */
type FourChannels<T extends Texels> = { data: T; width: number; height: number }

/** Raw texels of half floats or floats as they go up: four channels a texel, their bytes, and the
 *  format they are written in. */
export type TextureFloats = FourChannels<Uint8Array> & {
  format: 'rgba16float' | 'rgba32float'
  /** Bytes of a texel: eight or sixteen. */
  texelBytes: number
}

/** The format raw texels are read in: their own for a texture of raw texels (`layout`
 *  `'data'`), RGBA for any other picture's. */
const texelFormat = (texture: Texture) => (texture.layout === 'data' ? texture.format : 'rgba')

/** Why the texels a record holds in memory cannot be read in their format — the storage it names,
 *  as many values as the size holds (`texelsReason`) —, or nothing when they can: a gate names the
 *  storage, never draws it blank. The texture fill throws it (#43). */
export function texelsRefusal(texture: Texture) {
  const image = texture.image as { data?: unknown; width: number; height: number } | null
  return texelsReason(texelFormat(texture), image?.data, image?.width ?? 0, image?.height ?? 0)
}

/** Whether `texture` holds raw texels of half floats or floats, whatever the gate says of them: a
 *  colour map's, which the colour atlas's half-float lane takes (`../virtual/catalogue.ts`). */
export const holdsFloats = (texture: Texture) =>
  texture.layout === 'data' && (texelFormatOf(texture.format)?.storage ?? 'byte') !== 'byte'

/** `pixels` texels of `channels` values widened to four in the array they came in, the alpha
 *  `one`: a grey `g` read (g, g, g, one), a colour (r, g, b, one). */
function widened<T extends Texels>(src: T, channels: number, pixels: number, one: number): T {
  const to = new (src.constructor as new (length: number) => T)(pixels * 4)
  const [g, b] = channels === 1 ? [0, 0] : [1, 2]
  for (let i = 0, at = 0; i < pixels; i++, at += channels) {
    to[i * 4] = src[at]!
    to[i * 4 + 1] = src[at + g]!
    to[i * 4 + 2] = src[at + b]!
    to[i * 4 + 3] = one
  }
  return to
}

/**
 * What each texture's texels were last read as, kept as long as it shows the same image. The
 * rasterizer and the sample read them per texel: without it, each read allocated a view and an
 * object. The source is checked again every read — buffer, offset, length, width, height —, so a
 * replaced image yields the new texels.
 */
const read = new WeakMap<
  Texture,
  { source: ArrayBufferView; version: number; four: FourChannels<Texels> }
>()

/** Whether `four` still reads `src` in `texture`'s version: a view of four-channel texels reads
 *  them in place whatever the version, a widening is of a version. */
const stillRead = (
  four: FourChannels<Texels>,
  version: number,
  texture: Texture,
  src: ArrayBufferView,
) =>
  four.data.buffer === src.buffer
    ? four.data.byteOffset === src.byteOffset && four.data.byteLength === src.byteLength
    : version === texture.version

/**
 * The texels of `texture` four channels a texel, in the array `view` reads them as: viewed in place
 * where they are four, widened once a version where they are a grey or a colour the gate takes
 * (`widened`), any other storage viewed as it is, which the gate names where it is filled. None for
 * a texture without texels.
 */
function fourChannels<T extends Texels>(
  texture: Texture,
  view: (src: ArrayBufferView) => T,
  one: number,
): FourChannels<T> | null {
  const image = texture.image as
    { data?: ArrayBufferView; width?: number; height?: number } | undefined
  if (!image?.data || !image.width || !image.height) return null
  const src = image.data
  const held = read.get(texture)
  if (
    held?.source === src &&
    held.four.width === image.width &&
    held.four.height === image.height &&
    stillRead(held.four, held.version, texture, src)
  )
    return held.four as FourChannels<T>
  const channels = texelFormatOf(texelFormat(texture))?.channels ?? 4,
    texels = view(src)
  const four: FourChannels<T> = {
    data:
      channels < 4 && !texelsRefusal(texture)
        ? widened(texels, channels, image.width * image.height, one)
        : texels,
    width: image.width,
    height: image.height,
  }
  read.set(texture, { source: src, version: texture.version, four })
  return four
}

/** The bytes of a texture's raw texels as RGBA8 (`fourChannels`); none for half floats and floats,
 *  read by `textureFloats`, and for a texture without texels. */
export function textureRgba(texture: Texture): FourChannels<Uint8Array> | null {
  if (holdsFloats(texture)) return null
  return fourChannels(
    texture,
    (src) => new Uint8Array(src.buffer, src.byteOffset, src.byteLength),
    255,
  )
}

/**
 * The half floats or floats of a texture of raw texels (`texture.data` in `'rgba16f'`, `'rgb16f'`,
 * `'rgba32f'`, `'rgb32f'`), as an RGBA texture of their storage takes them — `rgba16float` or
 * `rgba32float`, four channels a texel, a colour widened opaque as Unreal reads one —; null for
 * any other texture. Texels the gate passed (`texelsRefusal`, asked by the caller where it is
 * filled): this reads them, it does not judge them again.
 */
export function textureFloats(texture: Texture): TextureFloats | null {
  if (!holdsFloats(texture)) return null
  const half = texelFormatOf(texture.format)!.storage === 'half'
  const four = fourChannels(
    texture,
    (src) => src as Uint16Array | Float32Array,
    half ? HALF_ONE : 1,
  )
  if (!four) return null
  const { data, width, height } = four
  return {
    data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    width,
    height,
    format: half ? 'rgba16float' : 'rgba32float',
    texelBytes: half ? 8 : 16,
  }
}

/** The bytes of the band raw texels made on the CPU go up through (`bandRows`). */
const BAND_BYTES = 256 * 1024

/** The half floats raw texels go up as where they have to be made: one array a module, made at the
 *  first, of a band of rows — `writeTexture` copies what it is handed at its call, so a picture of
 *  any size goes up band by band through it, and no more than the band is held after it. */
let band: Uint16Array | undefined

/** How many rows of `rowBytes` bytes of half floats the band holds (`BAND_BYTES`): one at least,
 *  the band made to hold one where a row is wider — past 32768 texels, wider than the textures of
 *  any device today. */
function bandRows(rowBytes: number) {
  const bytes = Math.max(BAND_BYTES, rowBytes)
  if (!band || band.byteLength < bytes) band = new Uint16Array(bytes >> 1)
  return Math.floor(band.byteLength / rowBytes)
}

/** The bytes of `floats`, float32 texels, as the half floats a half-float texture keeps of them
 *  (`storedHalf`: nearest, finite, a NaN zero), on the CPU: what goes up into a chain of half floats
 *  from a page's floats, no texture of floats kept beside it. A view of the band, good until the
 *  next band; no more rows than it holds (`bandRows`). */
function halvesOfFloats(floats: Uint8Array) {
  const from = new Uint32Array(floats.buffer, floats.byteOffset, floats.byteLength >> 2)
  const to = band!
  for (let at = 0; at < from.length; at++) to[at] = storedHalf(from[at]!)
  return new Uint8Array(to.buffer, 0, from.length * 2)
}

/** The bytes of a page's half floats as a half-float texture keeps them, by the rule its floats
 *  are kept by (`finiteHalf`: an infinity the largest finite half, a NaN zero): the page's own where
 *  none is infinite or NaN, nothing copied; else a copy so in the band, good until the next band —
 *  the page's left as it gave them. No more rows than the band holds (`bandRows`). */
function finiteHalves(bytes: Uint8Array) {
  const from = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1)
  let at = 0
  while (at < from.length && finiteHalf(from[at]!) === from[at]) at++
  if (at === from.length) return bytes
  const to = band!
  to.set(from)
  for (; at < from.length; at++) to[at] = finiteHalf(to[at]!)
  return new Uint8Array(to.buffer, 0, from.length * 2)
}

/** Raw texels as they go up: their bytes, the format they are written in, the bytes of a texel. */
type GoingUp = { data: Uint8Array; format: GPUTextureFormat; texelBytes: number }

/** How raw texels go up into a chain (`texelsGoingUp`): the format and the bytes of a texel they
 *  are written in, and what makes them so on the CPU, a band at a time; none where they go up as
 *  they are. */
type TexelsUp = Omit<GoingUp, 'data'> & { made?: (bytes: Uint8Array) => Uint8Array }

/** How raw `texels` go up into a chain of `format`: floats bound for a chain of half floats made
 *  half floats (`halvesOfFloats`) — no texture of floats is kept beside the chain, nor turned whole
 *  at each write —, half floats kept finite by the same rule (`finiteHalves`), any other as they
 *  are. */
export function texelsGoingUp(texels: Omit<GoingUp, 'data'>, format: GPUTextureFormat): TexelsUp {
  if (texels.format === 'rgba16float')
    return { format: texels.format, texelBytes: 8, made: finiteHalves }
  if (texels.format !== 'rgba32float' || format !== 'rgba16float')
    return { format: texels.format, texelBytes: texels.texelBytes }
  return { format, texelBytes: 8, made: halvesOfFloats }
}

/** Rows `first` to `last` of raw `texels` written into `into` at their rows as they go up (`up`,
 *  `texelsGoingUp`), those rows alone: as they are in one write, or, made on the CPU, a band of
 *  rows a write through the module's band (`bandRows`) — never an array the size of the picture. */
export function writeRowsUp(
  queue: GPUQueue,
  into: GPUTexture,
  texels: GoingUp & { width: number },
  up: TexelsUp,
  first: number,
  last: number,
) {
  const { data, width } = texels,
    pitch = texels.texelBytes * width,
    step = up.made ? bandRows(width * up.texelBytes) : last - first + 1
  for (let row = first; row <= last; row += step) {
    const end = Math.min(row + step, last + 1),
      bytes = data.subarray(row * pitch, end * pitch)
    const sent = up.made ? up.made(bytes) : bytes
    writeTexels(queue, into, [0, row, 0], sent, width, end - row, width, up.texelBytes)
  }
}
