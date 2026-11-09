/**
 * THE PICTURES AN EXPORT EMBEDS: a texture's pixels read as 8-bit rows, top row first, and encoded
 * as PNG — one header, one deflated image block, one end, each chunk with its CRC-32.
 *
 * The engine holds no picture's file bytes (`loader.texture` keeps the decoded bitmap alone), so
 * every picture is encoded again, losslessly from what the texture holds:
 * - pixels in memory (`texture.data`, an `ImageData`) as they are, 1, 2, 3 or 4 bytes a pixel;
 * - any picture the browser draws (a bitmap, an image, a canvas) through an `OffscreenCanvas`,
 *   whose 2D context stores colour premultiplied by alpha: an opaque pixel reads back exactly, a
 *   see-through one's colour to the precision its alpha leaves, a fully transparent one's not at
 *   all.
 * A texture the engine samples flipped (`flipY`, a page's pictures) is written with its rows
 * turned, so glTF's top-left origin samples the same texel at the same coordinates: the rows are
 * read bottom first by the pass that filters them, never copied turned.
 */
import type { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { crc32 } from '../../../../../sdk-core/src/runtime/crc32.ts'

/** A picture's 8-bit pixels, `channels` bytes each, top row first — bottom row first where
 *  `bottomUp`, which the encoding turns. */
export interface Pixels {
  data: Uint8Array
  width: number
  height: number
  channels: 1 | 3 | 4
  bottomUp?: boolean
}

/** The bytes a pixel takes in memory for each texture format the `texture` family writes. */
const FORMAT_CHANNELS: Record<string, number> = { r: 1, rg: 2, rgb: 3, rgba: 4 }
/** The PNG colour type of each channel count: grey, RGB, RGBA. */
const COLOUR_TYPE = { 1: 0, 3: 2, 4: 6 } as const
const SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Pixels in memory, 8 bits a channel, widened to RGB when they hold two channels (a grey and
 *  alpha PNG would read the second channel as alpha). */
function memoryPixels(image: { data: unknown; width: number; height: number }, format: string) {
  const { data, width, height } = image
  const stored = FORMAT_CHANNELS[format]
  if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray) || !stored) return null
  if (data.length < width * height * stored) return null
  const bytes = new Uint8Array(data.buffer, data.byteOffset, width * height * stored)
  if (stored !== 2) return { data: bytes, width, height, channels: stored as 1 | 3 | 4 }
  const rgb = new Uint8Array(width * height * 3)
  for (let i = 0; i < width * height; i++) {
    rgb[i * 3] = bytes[i * 2]
    rgb[i * 3 + 1] = bytes[i * 2 + 1]
  }
  return { data: rgb, width, height, channels: 3 as const }
}

/** A picture the browser draws, read through a 2D canvas: `null` where there is none. */
function drawnPixels(image: CanvasImageSource, width: number, height: number): Pixels | null {
  if (typeof OffscreenCanvas === 'undefined' || !(width > 0 && height > 0)) return null
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.drawImage(image, 0, 0, width, height)
  const read = context.getImageData(0, 0, width, height).data
  return { data: new Uint8Array(read.buffer), width, height, channels: 4 }
}

/** `texture`'s pixels as glTF reads them — bottom row first for one sampled flipped, which the
 *  encoding turns —, or `null` when they cannot be read here: a cube, a stack, depth, compressed or
 *  floating point texels, a video. */
export function texturePixels(texture: Texture): Pixels | null {
  if (texture.layout !== '2d' && texture.layout !== 'data') return null
  const image = texture.image as { data?: unknown; width?: number; height?: number } | null
  if (!image || (typeof HTMLVideoElement !== 'undefined' && image instanceof HTMLVideoElement))
    return null
  const width = image.width ?? 0,
    height = image.height ?? 0
  const pixels =
    'data' in image
      ? memoryPixels({ data: image.data, width, height }, texture.format)
      : drawnPixels(image as CanvasImageSource, width, height)
  return pixels && texture.flipY ? { ...pixels, bottomUp: true } : pixels
}

/** One PNG chunk: its length, its type, its data and the CRC-32 of type and data. */
function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.byteLength)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.byteLength)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.byteLength, crc32(out.subarray(4, 8 + data.byteLength)))
  return out
}

/** The rows of `pixels`, top first — read from the bottom where they are held `bottomUp` —, each
 *  led by its filter byte: the first row as it is (0), every other one less the row above it (2,
 *  "up"), which a picture's smooth rows compress well under. */
function filteredRows({ data, width, height, channels, bottomUp }: Pixels) {
  const row = width * channels,
    out = new Uint8Array(height * (row + 1))
  const start = (y: number) => (bottomUp ? height - 1 - y : y) * row
  for (let y = 0; y < height; y++) {
    const at = y * (row + 1),
      from = start(y)
    if (!y) {
      out.set(data.subarray(from, from + row), at + 1)
      continue
    }
    const above = start(y - 1)
    out[at] = 2
    for (let x = 0; x < row; x++) out[at + 1 + x] = data[from + x] - data[above + x]
  }
  return out
}

/** `bytes` deflated in a zlib stream, as a PNG's image data is. */
async function deflate(bytes: Uint8Array<ArrayBuffer>) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** `pixels` as a PNG file: 8 bits a channel, no interlacing. */
export async function encodePng(pixels: Pixels) {
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, pixels.width)
  view.setUint32(4, pixels.height)
  header[8] = 8
  header[9] = COLOUR_TYPE[pixels.channels]
  const parts = [
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', await deflate(filteredRows(pixels))),
    chunk('IEND', new Uint8Array(0)),
  ]
  return new Uint8Array(await new Blob(parts).arrayBuffer())
}
