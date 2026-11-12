// A capture reads the image the page shows (`readbackImage`): targets made again — swapped in, or
// made at once — that no frame composed into yet hold no image (`freshDisplay`), are never
// presented, and are never read either: the image last read back before they came, which the
// canvas keeps showing, answers for the image in place, as long as none was drawn since and it has
// the display's size; a display a frame composed into is read. Before, a frame that took new
// targets and composed nothing — its cut held while its tables are made again, a source joining —
// had its capture read the new display's zeros: the class move proof's black image between the old
// class and the new one, which no canvas showed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readbackImage } from './flush.ts'
import { createWebgpuCaptureState, forgetCapturedImage } from '../backend/state/capture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'

installGpuGlobals()

/** A display one texel high and `width` wide, each texel `rgba`: what a read of it returns. */
const display = (width: number, rgba: readonly number[]) => ({
  pixels: Uint8Array.from({ length: width * 4 }, (_, at) => rgba[at % 4]),
})
type Display = ReturnType<typeof display>

/** The two pixels the last read gave, at image 3: the green quad. */
const shownPixels = () => display(2, [32, 255, 32, 255]).pixels

/** A display no frame composed into: zeros. The red ground, which a frame composed. */
const EMPTY = [0, 0, 0, 0]
const GROUND = [255, 32, 32, 255]

/** A staging buffer of `size` bytes, as the capture ring asks one (`captureRead`): mapped at once,
 *  its bytes `data`. */
function staging({ size }: { size: number }) {
  const data = new Uint8Array(size)
  return {
    size,
    data,
    mapAsync: async () => {},
    getMappedRange: (offset = 0, length = size - offset) =>
      data.buffer.slice(offset, offset + length),
    unmap() {},
    destroy() {},
  }
}

/** The device a read goes through: staging buffers, and an encoder whose copy of a display lands
 *  in one at the submit, its one row first; `copies`, the reads made of a display. */
function readingDevice() {
  const read = { copies: 0 }
  const createCommandEncoder = () => {
    const ops: (() => void)[] = []
    const copyTextureToBuffer = (
      { texture }: { texture: Display },
      { buffer }: { buffer: ReturnType<typeof staging> },
    ) => void ops.push(() => (read.copies++, buffer.data.set(texture.pixels)))
    return { copyTextureToBuffer, finish: () => ({ ops }) }
  }
  const queue = {
    submit: (done: { ops: (() => void)[] }[]) => {
      for (const { ops } of done) for (const op of ops) op()
    },
  }
  const device = { createBuffer: staging, createCommandEncoder, queue } as unknown as GPUDevice
  return { device, read }
}

/** A session at image `revision` whose last read gave `shownPixels` at image 3, then whose targets
 *  went (`forgetCapturedImage`): its display in place `shown`, composed into by a frame or not. */
function session(composed: boolean, shown: Display, revision = 3) {
  const capture = createWebgpuCaptureState()
  capture.capturedPixels = shownPixels()
  capture.capturedRevision = 3
  forgetCapturedImage(capture, 3)
  const gpu = {
    displaySize: [shown.pixels.length / 4, 1],
    displayTexture: shown,
    composedDisplay: composed ? shown : undefined,
  }
  const run = { imageRevision: revision, lost: false }
  return { run, gpu, capture } as unknown as WebgpuPagesRuntime
}

test('targets that hold no image yet are never read: the image the canvas keeps showing answers for the image in place', async () => {
  const { device, read } = readingDevice()
  const rt = session(false, display(2, EMPTY))
  assert.deepEqual(await readbackImage(rt, device), shownPixels(), 'the image shown, not zeros')
  assert.equal(read.copies, 0, 'the display holding no image was not read')
  assert.equal(rt.capture.capturedRevision, 3, 'answered for the image in place')
})

test('a display a frame composed into is read', async () => {
  const { device, read } = readingDevice()
  const ground = display(2, GROUND)
  assert.deepEqual(await readbackImage(session(true, ground), device), ground.pixels)
  assert.equal(read.copies, 1)
})

test('an image drawn since the targets came, or a display of another size, is no image they show: the display is read', async () => {
  const { device, read } = readingDevice()
  const drawn = display(2, GROUND),
    wider = display(3, GROUND)
  assert.deepEqual(await readbackImage(session(false, drawn, 4), device), drawn.pixels)
  assert.deepEqual(await readbackImage(session(false, wider), device), wider.pixels)
  assert.equal(read.copies, 2)
})
