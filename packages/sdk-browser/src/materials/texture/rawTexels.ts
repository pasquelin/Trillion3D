import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import { texelFormatOf, texelsReason } from '../../../../sdk-core/src/texture/texelFormats.ts'
import { finiteHalf, HALF_ONE, storedHalf } from '../../../../math/src/float/half.ts'
import { texelBytesOf } from '../../gpu/core/textureBytes.ts'
import { writeTexels } from '../virtual/write.ts'

/**
 * THE RAW TEXELS A PAGE GAVE (`texture.data`), as the texture paths read them — where a texture is
 * filled, baked or measured, never by the core: the gate that names a storage it cannot read
 * (`texelsRefusal`), bytes four channels a texel (`textureRgba`: a grey or a colour widened opaque
 * as Unreal samples a G8 or an RGB8 texture, once a version of them, `fourChannels`), half floats
 * or floats as the page gave them (`textureFloats`), and how they go up (`writeRowsUp`): widened,
 * made half floats or kept finite a band of rows at a time where they must be made, never a copy of
 * the picture kept.
 */

/** The arrays raw texels are given in. */
type Texels = Uint8Array | Uint16Array | Float32Array

/** Texels four channels a texel, with the size they span. */
type FourChannels<T extends Texels> = { data: T; width: number; height: number }

/** Raw texels of half floats or floats as a page gave them: their bytes, the size they span, the
 *  format a texel of four channels of their storage is written in, and the channels a texel of
 *  theirs has — three are widened opaque as they go up. */
type TextureFloats = FourChannels<Uint8Array> & {
  format: 'rgba16float' | 'rgba32float'
  channels: 3 | 4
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
function widened<T extends Texels>(src: T, channels: number, pixels: number, one: number, to?: T) {
  to ??= new (src.constructor as new (length: number) => T)(pixels * 4)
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
 * What each texture's bytes were last read as, kept as long as it shows the same image. The
 * rasterizer and the sample read them per texel: without it, each read allocated a view and an
 * object. The source is checked again every read — buffer, offset, length, width, height —, so a
 * replaced image yields the new texels.
 */
const read = new WeakMap<
  Texture,
  { source: ArrayBufferView; version: number; four: FourChannels<Uint8Array> }
>()

/** Whether `four` still reads `src` in `texture`'s version: a view of four-channel texels reads
 *  them in place whatever the version, a widening is of a version. */
const stillRead = (
  four: FourChannels<Uint8Array>,
  version: number,
  texture: Texture,
  src: ArrayBufferView,
) =>
  four.data.buffer === src.buffer
    ? four.data.byteOffset === src.byteOffset && four.data.byteLength === src.byteLength
    : version === texture.version

/** The page's texels of `texture` and the size they span, none for a texture without texels. */
function pageTexels(texture: Texture) {
  const image = texture.image as
    { data?: ArrayBufferView; width?: number; height?: number } | undefined
  if (!image?.data || !image.width || !image.height) return null
  return { src: image.data, width: image.width, height: image.height }
}

/** The bytes of a texture's raw texels as RGBA8, four channels a texel: viewed in place where they
 *  are four, widened once a version where they are a grey or a colour the gate takes (`widened`),
 *  any other storage viewed as it is, which the gate names where it is filled; none for half floats
 *  and floats, read by `textureFloats`, and for a texture without texels. */
export function textureRgba(texture: Texture): FourChannels<Uint8Array> | null {
  if (holdsFloats(texture)) return null
  const page = pageTexels(texture)
  if (!page) return null
  const { src, width, height } = page
  const held = read.get(texture)
  if (
    held?.source === src &&
    held.four.width === width &&
    held.four.height === height &&
    stillRead(held.four, held.version, texture, src)
  )
    return held.four
  const channels = texelFormatOf(texelFormat(texture))?.channels ?? 4,
    texels = new Uint8Array(src.buffer, src.byteOffset, src.byteLength)
  const four = {
    data:
      channels < 4 && !texelsRefusal(texture)
        ? widened(texels, channels, width * height, 255)
        : texels,
    width,
    height,
  }
  read.set(texture, { source: src, version: texture.version, four })
  return four
}

/**
 * The half floats or floats of a texture of raw texels (`texture.data` in `'rgba16f'`, `'rgb16f'`,
 * `'rgba32f'`, `'rgb32f'`) as the page gave them, viewed in place — a colour of three channels is
 * widened as it goes up, band by band (`writeRowsUp`), no copy of the picture kept —, and the
 * format an RGBA texture of their storage takes (`rgba16float`, `rgba32float`); null for any other
 * texture. Texels the gate passed (`texelsRefusal`, asked by the caller where it is filled): this
 * reads them, it does not judge them again.
 */
export function textureFloats(texture: Texture): TextureFloats | null {
  if (!holdsFloats(texture)) return null
  const page = pageTexels(texture)
  if (!page) return null
  const { storage, channels } = texelFormatOf(texture.format)!
  const { src, width, height } = page
  return {
    data: new Uint8Array(src.buffer, src.byteOffset, src.byteLength),
    width,
    height,
    format: storage === 'half' ? 'rgba16float' : 'rgba32float',
    channels: channels === 3 ? 3 : 4,
  }
}

/** The bytes of the band raw texels made on the CPU go up through (`bandRows`). */
const BAND_BYTES = 256 * 1024

/** The texels raw texels go up as where they have to be made: one array a module, made at the
 *  first, of a band of rows — `writeTexture` copies what it is handed at its call, so a picture of
 *  any size goes up band by band through it, and no more than the band is held after it. */
let band: ArrayBuffer | undefined

/** How many rows of `rowBytes` bytes the band holds (`BAND_BYTES`): one at least, the band made to
 *  hold one where a row is wider — past 32768 texels of half floats, wider than the textures of any
 *  device today. */
function bandRows(rowBytes: number) {
  const bytes = Math.max(BAND_BYTES, rowBytes)
  if (!band || band.byteLength < bytes) band = new ArrayBuffer(bytes)
  return Math.floor(band.byteLength / rowBytes)
}

/** The engine's `Float16Array` where it has one: it rounds a float to the nearest half, ties to
 *  even, as `storedHalf` does, in native code. */
const NativeHalves = (
  globalThis as {
    Float16Array?: new (
      buffer: ArrayBuffer,
      offset: number,
      length: number,
    ) => {
      [at: number]: number
      set(values: ArrayLike<number>): void
    }
  }
).Float16Array

/** Whether half `bits` is infinite or NaN: what a half-float texture keeps finite (`finiteHalf`). */
const unfinite = (bits: number) => (bits & 0x7c00) === 0x7c00

/** `halves`' infinities and NaNs kept finite in place (`finiteHalf`): a pass of tests, a call for
 *  each one alone. */
function keepFinite(halves: Uint16Array) {
  for (let at = 0; at < halves.length; at++)
    if (unfinite(halves[at]!)) halves[at] = finiteHalf(halves[at]!)
}

/** Whether `bytes` of half floats are all finite: what goes up as the page gave it. */
function halvesFinite(bytes: Uint8Array) {
  const halves = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1)
  for (let at = 0; at < halves.length; at++) if (unfinite(halves[at]!)) return false
  return true
}

/** The bytes of `floats`, float32 texels of `channels` channels, as the half floats a half-float
 *  texture keeps of them, four channels a texel, a colour widened opaque (`storedHalf`: nearest,
 *  finite, a NaN zero), on the CPU into the band: what goes up into a chain of half floats from a
 *  page's floats, no texture of floats kept beside it. Rounded by the engine's `Float16Array` where
 *  it has one, the infinities and NaNs then kept finite; else a half at a time. A view of the band,
 *  good until the next band; no more rows than it holds (`bandRows`). */
function halvesOfFloats(floats: Uint8Array, channels: number) {
  const count = floats.byteLength >> 2,
    texels = count / channels
  const to = new Uint16Array(band!, 0, texels * 4)
  if (NativeHalves) {
    const from = new Float32Array(floats.buffer, floats.byteOffset, count)
    const halves = new NativeHalves(band!, 0, texels * 4)
    if (channels === 4) halves.set(from)
    else
      for (let texel = 0; texel < texels; texel++)
        for (let channel = 0; channel < 3; channel++)
          halves[texel * 4 + channel] = from[texel * 3 + channel]!
    keepFinite(to)
  } else {
    const bits = new Uint32Array(floats.buffer, floats.byteOffset, count)
    for (let texel = 0; texel < texels; texel++)
      for (let channel = 0; channel < channels; channel++)
        to[texel * 4 + channel] = storedHalf(bits[texel * channels + channel]!)
  }
  if (channels === 3) for (let texel = 0; texel < texels; texel++) to[texel * 4 + 3] = HALF_ONE
  return new Uint8Array(band!, 0, texels * 8)
}

/** The bytes of a page's half floats of `channels` channels as a half-float texture keeps them,
 *  four channels a texel, by the rule its floats are kept by (`finiteHalf`: an infinity the largest
 *  finite half, a NaN zero): the page's own where they are four and finite, nothing copied; else a
 *  copy so in the band, good until the next band — the page's left as it gave them, a colour widened
 *  opaque. No more rows than the band holds (`bandRows`). */
function finiteHalves(bytes: Uint8Array, channels: number) {
  if (channels === 4 && halvesFinite(bytes)) return bytes
  const from = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1),
    texels = from.length / channels
  const to = new Uint16Array(band!, 0, texels * 4)
  if (channels === 4) to.set(from)
  else widened(from, channels, texels, HALF_ONE, to)
  keepFinite(to)
  return new Uint8Array(band!, 0, texels * 8)
}

/** The bytes of a page's floats of three channels as floats of four, a colour widened opaque, into
 *  the band: what goes up into a chain of floats. */
function widenedFloats(bytes: Uint8Array, channels: number) {
  const from = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 2),
    texels = from.length / channels
  widened(from, channels, texels, 1, new Float32Array(band!, 0, texels * 4))
  return new Uint8Array(band!, 0, texels * 16)
}

/** Raw texels as they go up: their bytes, the size of a row, the format of a texel of four
 *  channels of their storage, and the channels a texel of theirs has. */
type GoingUp = {
  data: Uint8Array
  width: number
  format: GPUTextureFormat
  channels: number
}

/** How raw texels go up into a chain (`texelsGoingUp`): the format they are written in, and what
 *  makes them so on the CPU a band at a time — none where they go up as they are —, with whether
 *  rows go up as they are all the same (`asGiven`: half floats all finite, no band needed). */
type TexelsUp = {
  format: GPUTextureFormat
  made?: (bytes: Uint8Array, channels: number) => Uint8Array
  asGiven?: (bytes: Uint8Array) => boolean
}

/** How raw `texels` go up into a chain of `format`: floats bound for a chain of half floats made
 *  half floats (`halvesOfFloats`) — no texture of floats is kept beside the chain, nor turned whole
 *  at each write —, half floats kept finite by the same rule (`finiteHalves`), a colour of three
 *  channels widened opaque, any other as it is. */
export function texelsGoingUp(
  texels: Pick<GoingUp, 'format' | 'channels'>,
  format: GPUTextureFormat,
): TexelsUp {
  const { channels } = texels
  if (texels.format === 'rgba16float')
    return {
      format: texels.format,
      made: finiteHalves,
      ...(channels === 4 && { asGiven: halvesFinite }),
    }
  if (texels.format === 'rgba32float' && format === 'rgba16float')
    return { format, made: halvesOfFloats }
  return { format: texels.format, ...(channels !== 4 && { made: widenedFloats }) }
}

/** Rows `first` to `last` of raw `texels` written into `into` at their rows as they go up (`up`,
 *  `texelsGoingUp`), those rows alone: in one write where they go up as they are, or, made on the
 *  CPU, a band of rows a write through the module's band (`bandRows`) — never an array the size of
 *  the picture. */
export function writeRowsUp(
  queue: GPUQueue,
  into: GPUTexture,
  texels: GoingUp,
  up: TexelsUp,
  first: number,
  last: number,
) {
  const { data, width, channels } = texels,
    pitch = (texelBytesOf(texels.format) / 4) * channels * width,
    texelBytes = texelBytesOf(up.format)
  const rows = data.subarray(first * pitch, (last + 1) * pitch)
  if (!up.made || up.asGiven?.(rows))
    return writeTexels(queue, into, [0, first, 0], rows, width, last - first + 1, width, texelBytes)
  const step = bandRows(width * texelBytes)
  for (let row = first; row <= last; row += step) {
    const end = Math.min(row + step, last + 1),
      bytes = data.subarray(row * pitch, end * pitch)
    writeTexels(
      queue,
      into,
      [0, row, 0],
      up.made(bytes, channels),
      width,
      end - row,
      width,
      texelBytes,
    )
  }
}
