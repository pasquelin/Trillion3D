// A capture reads the image the page shows (`readbackImage`): targets made again — swapped in, or
// made at once — that no image was submitted into yet hold none (`freshDisplay`), are never
// presented, and are never read either: the display the targets before held, which the canvas
// keeps showing, is kept at the display's size and read in their place (`keepShownDisplay`) — made
// again twice at one image too —, until an image composed for the new ones is submitted
// (`displaySubmitted`), and goes once a read of it under way is done; at another display size none
// is kept, and nothing is read. Before, a read of the new display's zeros answered where the image
// before had not been read back, or where the targets were made again twice at one image: the
// class move proof's black image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readbackImage } from './flush.ts'
import { createWebgpuCaptureState } from '../backend/state/capture.ts'
import { displaySubmitted, keepShownDisplay, shownDisplay } from '../io/displayRead.ts'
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
 *  in one at the submit, its one row first; `copies`, the reads made of a display, `ofDestroyed`
 *  those of one destroyed — a command buffer the device refuses. */
function readingDevice() {
  const read = { copies: 0, ofDestroyed: 0 }
  const createCommandEncoder = () => {
    const ops: (() => void)[] = []
    const copyTextureToBuffer = (
      { texture }: { texture: Display },
      { buffer }: { buffer: ReturnType<typeof staging> },
    ) =>
      void ops.push(() => {
        read.copies++
        if (texture.destroyed) read.ofDestroyed++
        buffer.data.set(texture.pixels)
      })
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

/** A session whose display `shown`, two pixels wide, an image was submitted into, never read
 *  back. */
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

test('targets made again at the display’s size are never read before an image composed for them is submitted: the display before is, which the canvas shows', async () => {
  const { device, read } = readingDevice()
  const before = display(SHOWN)
  const rt = session(before)
  madeAgain(rt, display(EMPTY))
  // An image submitted that composed nothing for the display.
  displaySubmitted(rt)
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

test('an image composed for the new targets is read once submitted, never before; submitted, the display before goes', async () => {
  const { device } = readingDevice()
  const before = display(SHOWN),
    drawn = display(GROUND)
  const rt = session(before)
  madeAgain(rt, drawn)
  // Composed, not submitted yet: the display does not hold it.
  rt.gpu.composingDisplay = drawn as unknown as GPUTexture
  assert.equal(shownDisplay(rt), before)
  displaySubmitted(rt)
  assert.equal(rt.gpu.composedDisplay, drawn)
  assert.deepEqual(await readbackImage(rt, device), drawn.pixels, 'the image submitted')
  assert.equal(rt.gpu.shownDisplay, undefined)
  assert.equal(
    before.destroyed,
    true,
    'let go once the image composed for the new one was submitted',
  )
})

test('a read of the display kept, under way as it is let go — an image submitted for the new targets, or targets made at another size —, keeps it until the read is done', async () => {
  for (const letGo of ['submitted', 'another size'] as const) {
    const { device, read } = readingDevice()
    const before = display(SHOWN)
    const rt = session(before)
    madeAgain(rt, display(GROUND))
    const reading = readbackImage(rt, device)
    if (letGo === 'submitted') {
      rt.gpu.composingDisplay = rt.gpu.displayTexture
      displaySubmitted(rt)
    } else madeAgain(rt, display(EMPTY), false)
    assert.equal(rt.gpu.shownDisplay, undefined, `${letGo}: no longer read in their place`)
    assert.equal(before.destroyed, false, `${letGo}: the read under way still copies it`)
    assert.deepEqual(await reading, before.pixels)
    await new Promise((settle) => setTimeout(settle))
    assert.equal(before.destroyed, true, `${letGo}: let go once the read is done`)
    assert.equal(read.ofDestroyed, 0, `${letGo}: no copy of a destroyed display`)
  }
})

test('targets made at another display size keep none: no image of that size to read until one is submitted', () => {
  const { device, read } = readingDevice()
  const before = display(SHOWN)
  const rt = session(before)
  madeAgain(rt, display(EMPTY))
  madeAgain(rt, display(EMPTY), false)
  assert.equal(before.destroyed, true, 'let go')
  assert.equal(readbackImage(rt, device), undefined, 'nothing read')
  assert.equal(read.copies, 0)
})
