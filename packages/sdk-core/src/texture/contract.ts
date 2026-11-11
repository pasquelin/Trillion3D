import { clamp } from '../../../math/src/scalar/reals.ts'
import type { ColorSpace } from '../world/constants/index.ts'
/**
 * The engine's texture: the image the compiler imported and the sampler state declared beside it,
 * in the engine's own words. No rendering-library object — a texture reaches a pool, an atlas lane
 * or a wrap word as this record and nothing else.
 *
 * The addressing and filtering words are the engine's enums, not a library's integers: the
 * rules that read them (`packages/sdk-browser/src/visibility/wrapModes.ts`) compute on the name,
 * and the WebGPU tile pool's
 * sampling word (`packages/sdk-browser/src/materials/texture/sampling.ts`) is the only place that turns one
 * into the shader's bits.
 */

/** How a coordinate outside `[0, 1]` is brought back: the three modes glTF declares. */
export type WrapMode = 'clamp' | 'repeat' | 'mirror'

/** Sampling rule of a texture: the base filter, and the mip rule when the sampler minifies. */
export type TextureFilter =
  | 'nearest'
  | 'linear'
  | 'nearestMipNearest'
  | 'nearestMipLinear'
  | 'linearMipNearest'
  | 'linearMipLinear'

/** The rows `texture` moved since a holder sent it at version `sent`, `[first, last]` into `out`;
 *  null when one of the writes since moved more than rows, or is no longer kept: the whole picture
 *  is to be sent. O(writes kept). */
export function rowsSince(texture: Texture, sent: number, out: [number, number]) {
  const rows = texture.rows
  if (!rows?.length || rows[0].version > sent + 1) return null
  out[0] = Infinity
  out[1] = -Infinity
  for (const write of rows)
    if (write.version > sent) {
      out[0] = Math.min(out[0], write.first)
      out[1] = Math.max(out[1], write.last)
    }
  return out
}

/** Whether `value` is a texture (`Texture.isTexture`, the world's record): what a field that takes
 *  a picture, a key or a save tells one apart by. */
export const isTexture = (value: unknown): value is Texture =>
  !!(value as { isTexture?: unknown } | null | undefined)?.isTexture

/** One imported texture, held by identity: an atlas layer, a preview rank or a wrap nibble is
 *  addressed by the record itself, so one source texture is one record for the session. */
export interface Texture {
  /** Identity of the texture in the imported scene: what a cache key and a message name it by. */
  readonly id: string
  /** Name the source file gave it, empty when it gave none; read by messages only. */
  readonly name: string
  /** Bumped whenever the texels change: what an upload compares to skip a re-copy. */
  readonly version: number
  /** The last writes of rows of raw texels in place (`writeRows`), oldest first, each at the
   *  `version` it made: a holder that sent the picture at a version they all follow, or the one
   *  before the oldest, sends their rows alone (`rowsSince`). Emptied by any other write. */
  readonly rows?: readonly {
    /** The version the write made. */
    readonly version: number
    /** Its first row and its last. */
    readonly first: number
    readonly last: number
  }[]
  /** Bumped when the addressing, the filters or the anisotropy move: the sampler set again. */
  readonly sampling: number
  /** Bumped when `transform` moves: the placement written again, nothing uploaded. */
  readonly placement: number
  /** The decoded image. Its container stays `unknown`: only the boundary that uploads it knows. */
  readonly image: unknown
  /** UV set the sampler reads, `KHR_texture_transform`'s `texCoord`; the engine samples 0 to 7, the sets a page carries (`MAX_UV_SETS`). */
  readonly channel: number
  /** Repeat across. */
  readonly wrapS: WrapMode
  /** Repeat up. */
  readonly wrapT: WrapMode
  /** Filter when bigger. */
  readonly magFilter: TextureFilter
  /** Filter when smaller. */
  readonly minFilter: TextureFilter
  /** Sharpness at a slant. */
  readonly anisotropy: number
  /** Whether rows are flipped. */
  readonly flipY: boolean
  /** Whether colour is pre-multiplied. */
  readonly premultiplyAlpha: boolean
  /** How its numbers are read. */
  readonly colorSpace: ColorSpace
  /** What the image holds beyond its pixels: `'data'` for raw texels `{ data, width, height }`. */
  readonly layout: string
  /** How each raw texel is stored (`TexelFormat`, `./texelFormats.ts`): `'rgba'`, `'rgb'`, `'r'` in
   *  bytes, `'rgba16f'`, `'rgb16f'` in half floats, `'rgba32f'`, `'rgb32f'` in floats. */
  readonly format: string
  /** UV transform of the sampler, `KHR_texture_transform` composed into a 3 × 3 matrix stored
   *  column-major: entries 0 to 2 the first column, 6 and 7 the translation. */
  readonly transform: ArrayLike<number>
}

/** Entries of `Texture.transform` (three columns of three) its affine 2 × 3 part is made of: the
 *  part every reader of the transform applies. */
export const AFFINE = [0, 1, 3, 4, 6, 7] as const
/** The values of `AFFINE`'s entries in the transform that moves nothing. */
const IDENTITY_AFFINE = [1, 0, 0, 1, 0, 0] as const

/** True when a UV transform (`Texture.transform`) moves the coordinate: the only case it is
 *  applied, on the CPU twins and on the GPU. */
export function uvTransformed(m: ArrayLike<number>) {
  return AFFINE.some((entry, k) => m[entry] !== IDENTITY_AFFINE[k])
}

/**
 * Anisotropy a texture is sampled with: a linear magnification over a chain mixed across levels —
 * every minification but `*MipNearest`, a filter without `mip` mixing the levels as the default
 * read does — takes it, clamped to `ceiling`; any other filter reads one tap.
 */
export function grantedAnisotropy(texture: Texture, ceiling: number) {
  if (texture.magFilter === 'nearest' || texture.minFilter.endsWith('MipNearest')) return 1
  return clamp(texture.anisotropy, 1, ceiling)
}
