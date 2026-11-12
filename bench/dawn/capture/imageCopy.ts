// `copyExternalImageToTexture` for the bench's decoded images (`images.ts`): Dawn in Node copies no
// browser image, so a bench bitmap's region is written with `writeTexture` — straight from the
// bitmap's own rows when it is taken as it is, which a browser's copy costs the CPU nothing either,
// else from its rows flipped, premultiplied or swapped once per bitmap. A bench canvas, whose 2D
// context draws nothing (`../page/canvas.ts`), goes up as its blank pixels; one a `webgpu` context
// draws is refused, its image never sent blank.
import { BenchBitmap, shapedPixels } from './images.ts'
import { FakeCanvas } from '../page/canvas.ts'

/** A bench canvas's pixels as a bitmap: transparent black of its size now, one a canvas, made
 *  again when the canvas is resized. */
const blanks = new WeakMap<FakeCanvas, BenchBitmap>()
function blankOf(canvas: FakeCanvas) {
  const { width, height } = canvas
  const held = blanks.get(canvas)
  if (held?.width === width && held.height === height) return held
  const blank = new BenchBitmap(width, height, new Uint8Array(width * height * 4))
  blanks.set(canvas, blank)
  return blank
}

const pair = (origin: GPUOrigin2D | undefined): [number, number] =>
  Array.isArray(origin)
    ? [origin[0] ?? 0, origin[1] ?? 0]
    : [(origin as GPUOrigin2DDict)?.x ?? 0, (origin as GPUOrigin2DDict)?.y ?? 0]

/** Patches `queue`'s prototype: a bench bitmap or canvas goes through `writeTexture`, anything else
 *  to Dawn. A canvas a `webgpu` context draws is refused by name: its image is no blank. */
export function writeBitmap(queue: GPUQueue) {
  const original = queue.copyExternalImageToTexture
  queue.copyExternalImageToTexture = function (this: GPUQueue, source, destination, size) {
    const canvas = source.source instanceof FakeCanvas ? source.source : null
    if (canvas?.drawnOnGpu)
      throw new Error('BENCH_IMAGE_COPY: a canvas a webgpu context draws is not copied')
    const bitmap = canvas ? blankOf(canvas) : source.source
    if (!(bitmap instanceof BenchBitmap)) return original.call(this, source, destination, size)
    const extent = size as GPUExtent3DDict
    const [width, height = 1] = Array.isArray(size) ? size : [extent.width, extent.height ?? 1]
    const format = destination.texture.format
    if (!/^(rgba|bgra)8unorm(-srgb)?$/.test(format))
      throw new Error(`BENCH_IMAGE_COPY: an image into ${format} is not handled`)
    const pixels = shapedPixels(
      bitmap,
      source.flipY === true,
      destination.premultipliedAlpha === true,
      format.startsWith('bgra'),
    )
    const [x, y] = pair(source.origin)
    // The region is read in place: its first texel's offset, the bitmap's own row pitch. `origin`
    // names the region in the image as it is; flipped, its rows lie mirrored, its last row first.
    const top = source.flipY === true ? bitmap.height - y - height : y
    this.writeTexture(
      destination,
      pixels as Uint8Array<ArrayBuffer>,
      { offset: (top * bitmap.width + x) * 4, bytesPerRow: bitmap.width * 4, rowsPerImage: height },
      [width, height, 1],
    )
  }
}
