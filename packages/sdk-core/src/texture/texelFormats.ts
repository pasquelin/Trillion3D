/**
 * THE RAW TEXELS A PAGE GIVES (`texture.data`), by the name of their format: the channels a texel
 * has and how one is stored — a byte read as a number from 0 to 1, a half float (IEEE binary16,
 * the bits in a `Uint16Array`) or a float (a `Float32Array`). Unreal's G8, RGB8 and RGBA8, its
 * `PF_FloatRGBA` (half floats) and `PF_A32B32G32R32F` (floats): an HDR picture keeps its light past
 * white. A grey or a colour is read opaque, widened to four channels where it is stored.
 */
const TEXEL_FORMATS = {
  r: { channels: 1, storage: 'byte' },
  rgb: { channels: 3, storage: 'byte' },
  rgba: { channels: 4, storage: 'byte' },
  rgb16f: { channels: 3, storage: 'half' },
  rgba16f: { channels: 4, storage: 'half' },
  rgb32f: { channels: 3, storage: 'float' },
  rgba32f: { channels: 4, storage: 'float' },
} as const

/** The name of a format of raw texels a page gives (`texture.data`): `'r'`, `'rgb'` and `'rgba'`
 *  bytes, `'rgb16f'` and `'rgba16f'` half floats, `'rgb32f'` and `'rgba32f'` floats. The engine's
 *  pools hold them as kinds of their own, four channels a texel (`TexelKind`: `'rgba8'`,
 *  `'rgba16'`, `'rgba32'`). */
export type TexelFormat = keyof typeof TEXEL_FORMATS

/** The format named `name`, none for a name no format has. */
export const texelFormatOf = (name: string) =>
  Object.hasOwn(TEXEL_FORMATS, name) ? TEXEL_FORMATS[name as TexelFormat] : undefined

/** The typed array each storage is given in, and what a refusal calls it. */
const STORAGE_ARRAYS = {
  byte: {
    holds: (data: unknown) => data instanceof Uint8Array || data instanceof Uint8ClampedArray,
    named: 'bytes (a Uint8Array)',
  },
  half: {
    holds: (data: unknown) => data instanceof Uint16Array,
    named: 'half floats (a Uint16Array)',
  },
  float: {
    holds: (data: unknown) => data instanceof Float32Array,
    named: 'floats (a Float32Array)',
  },
} as const

/**
 * Why `data` cannot be `width` × `height` texels of format `name`, or nothing when it can: a name
 * no format has, a typed array of another storage, or another count of values. The refusal names
 * the format and what it takes, never draws the texels wrong.
 */
export function texelsReason(name: string, data: unknown, width: number, height: number) {
  const format = texelFormatOf(name)
  const label = name.toUpperCase()
  if (!format)
    return `texel format ${name} is unsupported: ${Object.keys(TEXEL_FORMATS).join(', ')} only`
  const storage = STORAGE_ARRAYS[format.storage]
  if (!storage.holds(data)) return `texel storage is unsupported: ${label} takes ${storage.named}`
  const values = (data as ArrayLike<number>).length,
    wanted = width * height * format.channels
  if (values !== wanted)
    return `texel storage holds ${values} values, not ${width}×${height} ${label}`
}
