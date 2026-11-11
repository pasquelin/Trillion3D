import type { Texture } from '../../../../../sdk-core/src/texture/contract.ts'
import { holdsFloats } from '../../../materials/texture/rawTexels.ts'
import { sourceSize } from '../../../materials/texture/pictureSize.ts'
import { createTileScratch, type TileScratch } from '../../../materials/virtual/scratch.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'

/**
 * THE BACKDROP'S PICTURE ON THE DEVICE: the page's texture (`BackdropPart.map`) held whole, its
 * chain built, by the one way a page's picture goes up (`createTileScratch`): an image, a canvas, a
 * video's frame or raw texels — bytes, half floats, floats —, turned as the texture says. Filled
 * again in place when the texture's version moves (`needsUpdate`, a video's new frame), its rows
 * alone where only rows were written (`writeRows`); another texture, size or storage is another
 * picture (`picturesFit`), which its holder shows in the place of this one once it is built. Its
 * chain is built once the programs that build it are compiled (`TileScratch.ready`), asked at its
 * first look: until then it is not `built`, and nothing reads it.
 */
export interface BackdropPicture {
  readonly map: Texture
  readonly scratch: TileScratch
  /** Its whole chain, read in linear light: decoded from sRGB where it holds bytes. */
  readonly view: GPUTextureView
  readonly format: GPUTextureFormat
  readonly width: number
  readonly height: number
  /** The version of the texture it went up at, and whether its chain is built of it. */
  sent: number
  built: boolean
}

/** The format the picture of `map` is held in, by the rule of a material's colour map: half floats
 *  and floats as half floats, as Unreal holds an HDR picture (`PF_FloatRGBA`), linear light; bytes
 *  as a picture's colours, decoded from sRGB, whatever the texture's `colorSpace` — the colour
 *  atlas decodes every colour map's bytes so (`../../../materials/texture/blockFormats.ts`), and
 *  the same bytes read alike behind the surfaces and on a sky material's dome. */
const backdropFormat = (map: Texture): GPUTextureFormat =>
  holdsFloats(map) ? 'rgba16float' : 'rgba8unorm-srgb'

/** The label the picture's textures are counted by on the device (`gpuAllocatedByLabel`): its
 *  bytes, mips included, apart from the atlases' working textures. */
const BACKDROP_PICTURE_LABEL = 'Trillion3D sky backdrop'

/** Whether `held` holds `map` as it stands: the same texture, of the same size and storage. */
export function picturesFit(held: BackdropPicture, map: Texture) {
  const [width, height] = sourceSize(map)
  return (
    held.map === map &&
    held.width === width &&
    held.height === height &&
    held.format === backdropFormat(map)
  )
}

/** The picture of `map` gone up in a working texture of its format, its chain not built; throws what
 *  refuses it — a side past the device's, texels of another storage, by name —, nothing held. */
export function makeBackdropPicture(device: GPUDevice, map: Texture): BackdropPicture {
  const [width, height] = sourceSize(map),
    format = backdropFormat(map)
  const most = device.limits.maxTextureDimension2D
  if (width > most || height > most)
    throw new Error(
      `SKY_BACKDROP_PICTURE_TOO_LARGE: ${width}×${height}, past this device's ${most}`,
    )
  const scratch = createTileScratch(device, {
    map,
    width,
    height,
    format,
    errorCode: 'SKY_BACKDROP_PICTURE_UNAVAILABLE',
    label: BACKDROP_PICTURE_LABEL,
  })
  // A picture of bytes in sRGB is stored as bytes, read through its sRGB view (`materialMipTexture`).
  const view = scratch.texture.createView({ format, usage: GPUTextureUsage.TEXTURE_BINDING })
  return { map, scratch, view, format, width, height, sent: map.version, built: false }
}

/** `held`'s chain built of the texture's version now, where its programs are compiled: gone up
 *  again where the version moved, else reduced from what went up; a static picture lets go of its
 *  raw texels after its first build, a live one keeps them (`TileScratch.settle`). Throws what
 *  refuses a new picture of it, by name. */
export function buildBackdropPicture(held: BackdropPicture) {
  const { scratch, map } = held
  if (!scratch.ready()) return
  if (held.sent !== map.version) scratch.fill()
  else if (!held.built) scratch.reduce()
  else return
  if (!held.built) scratch.settle()
  held.sent = map.version
  held.built = true
}

/** Gives back the picture's working texture, after the frames that read it. */
export function releaseBackdropPicture(device: GPUDevice, picture: BackdropPicture) {
  retire(device, picture.scratch)
}
