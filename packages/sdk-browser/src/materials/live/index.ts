import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { followVideoFrames } from './liveVideo.ts'
import { hearPictureLoad } from '../texture/imageExtent.ts'
import type { TexelFormat } from '../../../../sdk-core/src/texture/texelFormats.ts'

/** Pixels held in memory, with the size they span: what a data texture samples. */
export type PixelImage = {
  /** The pixel values, row after row. */
  data: ArrayBufferView
  /** Pixels in one row. */
  width: number
  /** Rows in one layer. */
  height: number
  /** Layers, for a stack of images. */
  depth?: number
}

/** A texture whose image is `image`, the sampling words left at their defaults. */
const of = (image: unknown, layout?: string, format?: string) => new Texture(image, layout, format)

/**
 * The `texture` family: an image and how it is sampled. Colour images are sRGB, data images are
 * linear; `needsUpdate` after writing the pixels makes the samplers read them again, copied in
 * place into the texture already on the GPU — only a new size builds it again. A video is live:
 * its frames arrive by themselves.
 */
export const texture = {
  /**
   * A colour texture from a picture in the page: an image, a bitmap or a video frame. An image
   * still loading is shown once it has loaded: its `load` sends it, as `needsUpdate` would; one
   * that fails is said by name where it is drawn.
   * @param source - An image, a bitmap or a video frame in the page.
   */
  image(source: TexImageSource) {
    const t = of(source)
    hearPictureLoad(t)
    return t
  },
  /**
   * A texture from raw pixels in memory. Bytes read from 0 to 1: plain numbers in a data map, a
   * picture's colours, decoded from sRGB, wherever it is a colour (a colour map, the sky module's
   * backdrop), whatever `colorSpace` says. Half floats and floats are linear light that keeps past
   * white, an HDR picture held in half floats as Unreal holds one (`PF_FloatRGBA`): a colour map
   * (`map`, `emissiveMap`, a sky material's) samples them filtered, as they are; floats are made
   * half floats on the CPU, the rows written alone, so `'rgba16f'` is sent as it is. Storage that is
   * not the format's is refused by name where the texture is filled.
   * @param pixels - The pixel values, row after row: bytes (`Uint8Array`) for `'r'`, `'rgb'` and
   *   `'rgba'`, half floats' bits (`Uint16Array`) for `'rgb16f'` and `'rgba16f'`, floats
   *   (`Float32Array`) for `'rgb32f'` and `'rgba32f'`.
   * @param width - Pixels in a row.
   * @param height - Rows.
   * @param format - Which channels each pixel has and how each is stored: `'r'` a grey, read
   *   (g, g, g, 1), and `'rgb'` a colour, read opaque, as Unreal reads a G8 and an RGB8 texture;
   *   `'rgba'` a colour and its alpha; `'rgb16f'`, `'rgba16f'` the same in half floats,
   *   `'rgb32f'`, `'rgba32f'` in floats, both held as half floats, as Unreal holds an HDR texture.
   */
  data(pixels: ArrayBufferView, width: number, height: number, format: TexelFormat = 'rgba') {
    const t = of({ data: pixels, width, height } satisfies PixelImage, 'data', format)
    t.colorSpace = 'linear'
    t.flipY = false
    return t
  },
  /**
   * A texture that shows what a canvas holds. After drawing on the canvas again, set
   * `needsUpdate`: the new pixels are copied into the texture already on the GPU, nothing rebuilt.
   * @param c - The canvas to show.
   */
  canvas: (c: HTMLCanvasElement | OffscreenCanvas) => of(c),
  /**
   * A texture that shows a playing video, or a camera stream played in a video. Each new frame is
   * copied into the texture already on the GPU by itself; a paused video costs nothing.
   * @param v - The video to show.
   */
  video(v: HTMLVideoElement) {
    const t = of(v)
    followVideoFrames(t, v)
    return t
  },
  /**
   * A texture that keeps depth instead of colour.
   * @param width - Pixels in a row.
   * @param height - Rows.
   */
  depth: (width: number, height: number) => of({ data: null, width, height }, 'depth', 'depth'),
  /**
   * A cube texture from six pictures already loaded, in the order `+x, -x, +y, -y, +z, -z`.
   * @param faces - The six pictures.
   */
  cube: (faces: TexImageSource[]) => of(faces, 'cube'),
  /**
   * A stack of same-size images in one texture, one layer each.
   * @param pixels - The pixel values of every layer, one after the other.
   * @param width - Pixels in a row.
   * @param height - Rows in a layer.
   * @param depth - Layers.
   */
  array: (pixels: ArrayBufferView, width: number, height: number, depth: number) =>
    of({ data: pixels, width, height, depth } satisfies PixelImage, 'array'),
  /**
   * A texture already compressed, with its smaller copies given by hand.
   * @param mipmaps - The compressed picture at each size, largest first.
   * @param width - Pixels in a row.
   * @param height - Rows.
   * @param format - The compression format.
   */
  compressed: (
    mipmaps: { data: ArrayBufferView; width: number; height: number }[],
    width: number,
    height: number,
    format: string,
  ) => of({ mipmaps, width, height }, 'compressed', format),
}

export { Texture }
