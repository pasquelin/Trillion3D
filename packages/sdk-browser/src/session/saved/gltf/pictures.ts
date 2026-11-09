/**
 * THE PICTURES AN EXPORT WRITES, each the pixels a texture holds (`texturePixels`) or a picture
 * made from them where glTF reads a slot otherwise than the engine:
 * - a normal map with its green turned (255 less it), where a reader bends its second axis the
 *   other way (`normalMaps.ts`);
 * - the metal-rough picture of a metalness map and a roughness map that are not one picture:
 *   glTF reads the roughness in the green, the metalness in the blue of one image, as the engine
 *   reads each of its two maps (`ormRoughness`, `ormMetalness`), so the two are packed in one, a
 *   map not held white there, its factor alone holding it.
 * Each is keyed among the export's images by what it is made of, so it is encoded once however
 * many slots show it.
 */
import type { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { rankOf, type ExportContext } from './context.ts'
import { texturePixels, type Pixels } from './png.ts'

/** A picture as an export writes it: its key among the export's images, the textures it is made
 *  of (told, `texture-image`, where it cannot be read), and its pixels as glTF reads them, `null`
 *  where one of them cannot be read here. */
export interface Picture {
  readonly key: string
  readonly sources: readonly Texture[]
  readonly pixels: () => Pixels | null
}

/** The picture `texture` shows, as the engine samples it: one per picture and orientation. */
export const shownPicture = (context: ExportContext, texture: Texture): Picture => ({
  key: `${rankOf(context, texture.image as object)} ${texture.flipY}`,
  sources: [texture],
  pixels: () => texturePixels(texture),
})

/** Channel `c` (0 red, 1 green, 2 blue, 3 alpha) of pixel `i` of `p`, a grey one's grey whatever
 *  the colour channel, as a PNG reader reads it. */
const channel = (p: Pixels, i: number, c: number) =>
  p.channels === 1 ? p.data[i] : p.data[i * p.channels + c]

/** The rank of the pixel at column `x`, row `y` from the top, of `p`, whichever way it is held. */
const pixelAt = (p: Pixels, x: number, y: number) =>
  (p.bottomUp ? p.height - 1 - y : y) * p.width + x

/** `p` with its green turned, held as it is held, a grey picture widened to RGB. */
function greenTurned(p: Pixels): Pixels {
  const channels = p.channels === 1 ? 3 : p.channels
  const data = new Uint8Array(p.width * p.height * channels)
  for (let i = 0; i < p.width * p.height; i++) {
    for (let c = 0; c < channels; c++) data[i * channels + c] = channel(p, i, c)
    data[i * channels + 1] = 255 - data[i * channels + 1]
  }
  return { ...p, data, channels }
}

/** The picture `texture` shows, its green turned. */
export const turnedPicture = (context: ExportContext, texture: Texture): Picture => {
  const shown = shownPicture(context, texture)
  return {
    key: `${shown.key} green turned`,
    sources: shown.sources,
    pixels: () => {
      const pixels = shown.pixels()
      return pixels && greenTurned(pixels)
    },
  }
}

/** The metal-rough pixels of `rough`'s green and `metal`'s blue, of one size, top row first: a map
 *  not given (`undefined`) white there, as is the red glTF does not read. */
function packed(rough: Pixels | undefined, metal: Pixels | undefined): Pixels {
  const { width, height } = (rough ?? metal)!
  const data = new Uint8Array(width * height * 3).fill(255)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 3
      if (rough) data[at + 1] = channel(rough, pixelAt(rough, x, y), 1)
      if (metal) data[at + 2] = channel(metal, pixelAt(metal, x, y), 2)
    }
  return { data, width, height, channels: 3 }
}

/** The metal-rough picture of `rough` and `metal`, one of them at least, of one size when both. */
export function metalRoughPicture(
  context: ExportContext,
  rough: Texture | undefined,
  metal: Texture | undefined,
): Picture {
  const keyOf = (t: Texture | undefined) => (t ? shownPicture(context, t).key : '-')
  return {
    key: `metal-rough ${keyOf(rough)} ${keyOf(metal)}`,
    sources: [rough, metal].filter((t) => t !== undefined),
    pixels: () => {
      const r = rough && texturePixels(rough),
        m = metal && texturePixels(metal)
      return r === null || m === null ? null : packed(r, m)
    },
  }
}
