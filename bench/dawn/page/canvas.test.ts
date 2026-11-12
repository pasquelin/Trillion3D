// A page that paints a canvas for a texture — a gradient sky — loads in the bench: the 2D context
// hands back the objects a browser's does, each holding nothing, and the canvas goes up as its
// blank pixels, where Dawn in Node copies no canvas.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FakeCanvas } from './canvas.ts'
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
