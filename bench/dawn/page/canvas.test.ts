// The bench's canvas as a page finds it. A page that paints a canvas for a texture — a gradient
// sky — loads in the bench: the 2D context hands back the objects a browser's does, each holding
// nothing, and the canvas goes up as its blank pixels, where Dawn in Node copies no canvas. Its
// `webgpu` context keeps one texture across animation frames — what every bench play and proof
// draws on —, and, asked to hand it as a browser does (`freshTextureEachFrame`), a new one at the
// first take of each frame of the browser's frame pump, the same one at the later takes of that
// frame.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FakeCanvas } from './canvas.ts'
import { installBrowser } from './dom.ts'
import { writeBitmap } from '../capture/imageCopy.ts'

/** A bench canvas of `width` × `height` image pixels, as a page sizes one it paints. */
const canvasOf = (width: number, height: number) =>
  Object.assign(new FakeCanvas({}, { width: 1, height: 1 }, 1), { width, height })

test('a 2D context hands back the gradients, patterns and pixels a browser’s does, each holding nothing', () => {
  const brush = canvasOf(16, 512).getContext('2d') as CanvasRenderingContext2D
  const air = brush.createLinearGradient(0, 0, 0, 256)
  air.addColorStop(0, '#3f78c8')
  brush.fillStyle = air
  brush.fillRect(0, 0, 16, 256)
  assert.equal(brush.fillStyle, air)
  brush.createRadialGradient(0, 0, 1, 0, 0, 2).addColorStop(1, '#dfe9f2')
  brush.createConicGradient(0, 0, 0).addColorStop(1, '#dfe9f2')
  brush.createPattern(canvasOf(2, 2) as unknown as HTMLCanvasElement, 'repeat')!.setTransform()
  const read = brush.getImageData(0, 0, 4, 2)
  assert.deepEqual(
    [read.width, read.height, read.data.length, read.data.some(Boolean)],
    [4, 2, 32, false],
  )
  assert.equal(brush.createImageData(3, 5).data.length, 60)
  assert.equal(brush.createImageData(read).data.length, 32)
  // One number alone is no `ImageData`: a browser refuses it.
  const lone = brush.createImageData as unknown as (width: number) => ImageData
  assert.throws(() => lone.call(brush, 3), TypeError)
  assert.equal(brush.measureText('sky').width, 0)
})

test('a canvas made a texture goes up as its blank pixels, of its size now; any other source goes to Dawn', () => {
  const writes: unknown[] = []
  const queue = {
    copyExternalImageToTexture() {
      throw new Error('Dawn copies no canvas')
    },
    writeTexture(_to: unknown, data: Uint8Array, layout: { bytesPerRow: number }, size: unknown) {
      writes.push([data.byteLength, data.some(Boolean), layout.bytesPerRow, size])
    },
  } as unknown as GPUQueue
  writeBitmap(queue)
  const into = { texture: { format: 'rgba8unorm' } } as unknown as GPUCopyExternalImageDestInfo
  const copy = (source: unknown, size: [number, number]) =>
    queue.copyExternalImageToTexture({ source: source as ImageBitmap, flipY: true }, into, size)
  const sky = canvasOf(16, 512)
  copy(sky, [16, 512])
  sky.height = 256
  copy(sky, [16, 256])
  assert.deepEqual(writes, [
    [16 * 512 * 4, false, 64, [16, 512, 1]],
    [16 * 256 * 4, false, 64, [16, 256, 1]],
  ])
  assert.throws(() => copy({ width: 1, height: 1 }, [1, 1]), /Dawn copies no canvas/)
  // A canvas the engine draws holds its image in a GPU texture: refused by name, never sent blank.
  const drawn = canvasOf(4, 4)
  drawn.getContext('webgpu')
  assert.throws(() => copy(drawn, [4, 4]), /BENCH_IMAGE_COPY: a canvas a webgpu context draws/)
  assert.equal(writes.length, 2)
})

/** A texture the device made: its size, and whether it was given back. */
type Made = { width: number; height: number; destroyed: boolean; destroy(): void }

/** The page's browser holding one canvas of 4 × 4 pixels, `options` set on it (none: its
 *  defaults), its `webgpu` context configured on a device that lists every texture it makes. */
function page(options: { freshTextureEachFrame?: boolean } = {}) {
  const browser = installBrowser({ width: 4, height: 4, ratio: 1 }, 'file:///page/', ['view'], [])
  const canvas = Object.assign(browser.canvases[0]!, options)
  const made: Made[] = []
  const createTexture = ({ size }: { size: [number, number] }) => {
    const texture: Made = {
      width: size[0],
      height: size[1],
      destroyed: false,
      destroy: () => void (texture.destroyed = true),
    }
    made.push(texture)
    return texture
  }
  const context = canvas.getContext('webgpu') as GPUCanvasContext & { current: unknown }
  // A usage of its own: making a texture then reads none of WebGPU's globals, which this process
  // does not hold.
  context.configure({
    device: { createTexture },
    format: 'rgba8unorm',
    usage: 16,
  } as unknown as GPUCanvasConfiguration)
  return { context, made, frame: () => browser.frame(performance.now()) }
}

test('the canvas keeps one texture across animation frames by default', () => {
  const { context, made, frame } = page()
  const first = context.getCurrentTexture()
  frame()
  assert.equal(context.getCurrentTexture(), first, 'the next frame: the same texture')
  assert.equal(made.length, 1)
})

test('a canvas that hands its texture as a browser does: a new one at the first take of each animation frame, the same at its later takes, the one before given back', () => {
  const { context, made, frame } = page({ freshTextureEachFrame: true })
  const first = context.getCurrentTexture()
  assert.equal(context.getCurrentTexture(), first, 'a second take in the frame: the same texture')
  frame()
  const second = context.getCurrentTexture()
  assert.notEqual(second, first, 'the next frame: another texture')
  assert.deepEqual(
    made.map(({ destroyed }) => destroyed),
    [true, false],
    'made anew, the one before given back',
  )
  frame()
  assert.equal(context.current, second, 'a frame that takes none: the canvas shows the last')
  assert.equal(made.length, 2, 'and nothing is made')
})

test('the page’s document holds the location its window holds, as a browser gives them', () => {
  installBrowser({ width: 4, height: 4, ratio: 1 }, 'file:///page/?capture', ['view'], [])
  const { document, location } = globalThis as unknown as {
    document: { location?: URL }
    location: URL
  }
  assert.equal(document.location, location)
  assert.equal(document.location?.search, '?capture')
})
