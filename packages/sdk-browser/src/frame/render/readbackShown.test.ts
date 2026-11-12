// A capture reads the image the page shows (`readbackImage`): targets made again — swapped in, or
// made at once — that no frame composed into yet hold no image (`freshDisplay`), are never
// presented, and are never read either: the display the targets before held, which the canvas
// keeps showing, is kept at the display's size and read in their place (`keepShownDisplay`) — made
// again twice at one image too —, until a frame that composed into the new ones is submitted
// (`letShownDisplayGo`); at another display size none is kept, and nothing is read. Before, a read
// of the new display's zeros answered where the image before had not been read back, or where the
// targets were made again twice at one image: the class move proof's black image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readbackImage } from './flush.ts'
import { createWebgpuCaptureState } from '../backend/state/capture.ts'
import { keepShownDisplay, letShownDisplayGo, shownDisplay } from '../io/displayRead.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'

installGpuGlobals()

/** A display one texel high and two wide, each texel `rgba`: what a read of it returns, and
 *  whether it was destroyed. */
function display(rgba: readonly number[]) {
  const made = {
    pixels: Uint8Array.from({ length: 8 }, (_, at) => rgba[at % 4]),
    destroyed: false,
    destroy: () => void (made.destroyed = true),
  }
  return made
}
type Display = ReturnType<typeof display>

/** A display no frame composed into: zeros. The green quad the canvas shows; the red ground. */
const EMPTY = [0, 0, 0, 0]
const SHOWN = [32, 255, 32, 255]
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

/** A session whose display `shown`, two pixels wide, a frame composed into, never read back. */
function session(shown: Display) {
  const gpu = { displaySize: [2, 1], displayTexture: shown, composedDisplay: shown }
  const run = { imageRevision: 3, lost: false }
  return { run, gpu, capture: createWebgpuCaptureState() } as unknown as WebgpuPagesRuntime
}

/** The targets in place go for others, as their release does — at the display's size, or at
 *  another (`sameSize`) —, the display made with them, `next`, holding no image. */
function madeAgain(rt: WebgpuPagesRuntime, next: Display, sameSize = true) {
  keepShownDisplay(rt, sameSize)
  Object.assign(rt.gpu, { displayTexture: next, composedDisplay: undefined })
}

test('targets made again at the display’s size are never read before a frame composed into them: the display before is, which the canvas shows', async () => {
  const { device, read } = readingDevice()
  const before = display(SHOWN)
  const rt = session(before)
  madeAgain(rt, display(EMPTY))
  // A frame submitted that composed nothing: its cut held, say.
  letShownDisplayGo(rt.gpu)
  assert.equal(shownDisplay(rt), before)
  assert.deepEqual(await readbackImage(rt, device), before.pixels, 'the image shown, not zeros')
  assert.equal(read.copies, 1)
  assert.equal(before.destroyed, false, 'kept')
})

test('targets made again twice at one image: the display holding it is still the one read', async () => {
  const { device } = readingDevice()
  const before = display(SHOWN)
  const rt = session(before)
  madeAgain(rt, display(EMPTY))
  madeAgain(rt, display(EMPTY))
  assert.deepEqual(await readbackImage(rt, device), before.pixels, 'the image shown, not zeros')
})

test('a frame composed into the new targets is read, never the image before; submitted, the display before goes', async () => {
  const { device } = readingDevice()
  const before = display(SHOWN),
    drawn = display(GROUND)
  const rt = session(before)
  madeAgain(rt, drawn)
  rt.gpu.composedDisplay = drawn as unknown as GPUTexture
  assert.deepEqual(await readbackImage(rt, device), drawn.pixels, 'the image composed')
  letShownDisplayGo(rt.gpu)
  assert.equal(rt.gpu.shownDisplay, undefined)
  assert.equal(before.destroyed, true, 'let go once the frame that composed was submitted')
})

test('targets made at another display size keep none: no image of that size to read until a frame composes one', () => {
  const { device, read } = readingDevice()
  const before = display(SHOWN)
  const rt = session(before)
  madeAgain(rt, display(EMPTY))
  madeAgain(rt, display(EMPTY), false)
  assert.equal(before.destroyed, true, 'let go')
  assert.equal(readbackImage(rt, device), undefined, 'nothing read')
  assert.equal(read.copies, 0)
})
