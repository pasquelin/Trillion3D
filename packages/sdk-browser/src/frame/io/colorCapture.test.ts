// A capture of a view aside (`captureColorView`) wider or taller than a texture the device makes,
// or read back through a buffer larger than one it makes, is refused by name (`INVALID_CAPTURE`),
// before a view is made or anything drawn: never a raw validation error of the device, nor an
// allocation of the size asked. A session closed while it reads back ends it as it ends a read of
// the image (`captureImage`); closed while a capture aside waits to draw — for the device, or for a
// code its view wants —, it ends it abandoned at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { captureColorView } from './colorCapture.ts'
import { captureImage } from './hostApi.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { disposeSession } from '../backend/backendApi.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'
import { captureAside } from './captureAside.ts'
import { captureSurfaceView } from './surfaceCapture.ts'
import { servedFamily } from '../slots/passSlot.fixture.ts'
import { eventually } from '../../geometry/streaming/eventually.fixture.ts'

const SIZE = { width: 16, height: 16 }

/** A runtime ready to capture — its main view drew an image, no capture under way — on a device
 *  whose textures are at most 8192 a side and whose buffers at most `maxBufferSize` bytes:
 *  WebGPU's guaranteed limits by default. */
const ready = (maxBufferSize = 268_435_456) =>
  ({
    run: { lastCamera: camera() },
    capture: {},
    gpu: { device: { limits: { maxTextureDimension2D: 8192, maxBufferSize } } },
    context: {},
  }) as unknown as WebgpuPagesRuntime

/** `size` captured on `rt` refused by name, no capture begun. */
async function refused(rt: WebgpuPagesRuntime, size: { width: number; height: number }) {
  await assert.rejects(
    captureColorView(rt, camera(), size),
    { code: 'INVALID_CAPTURE' },
    JSON.stringify(size),
  )
  assert.equal(rt.capture.capturing, undefined, 'no capture begun')
}

test('a capture wider or taller than a texture the device makes is refused by name, no view made', async () => {
  for (const size of [
    { width: 8193, height: 4 },
    { width: 4, height: 8193 },
    { width: 1e9, height: 1 },
  ])
    await refused(ready(), size)
})

test('a capture read back through a buffer larger than the device makes is refused by name, no view made', async () => {
  // 1000 pixels a row are 4000 bytes, padded to 4096: 256 rows fill a buffer of 1 MiB, 257 are
  // past it, though at 4000 bytes a row they would not be.
  await refused(ready(1 << 20), { width: 1000, height: 257 })
})

/** What `read` of a drawn quad's runtime ends with when its session is closed as its read back
 *  maps: the mapping lands as the close lets the capture ring go, nothing read. */
async function closedWhileRead(read: (rt: WebgpuPagesRuntime) => Promise<unknown>) {
  const { rt, gpu } = await drawnQuad()
  let closed = false
  // The ring's buffers its flushes made already, and any it makes for the read.
  const closing = (buffer: GPUBuffer) => {
    if (buffer.label !== 'Trillion3D explicit capture') return buffer
    const map = buffer.mapAsync.bind(buffer)
    return Object.assign(buffer, {
      mapAsync: async (...args: Parameters<GPUBuffer['mapAsync']>) => {
        await map(...args)
        closed = true
        await disposeSession(rt, {}).catch(() => undefined)
      },
    })
  }
  for (const buffer of gpu.buffers) closing(buffer as unknown as GPUBuffer)
  const make = gpu.device.createBuffer.bind(gpu.device)
  gpu.device.createBuffer = (descriptor) => closing(make(descriptor))
  // No image read back for the revision drawn: the read draws on the device.
  rt.capture.capturedRevision = -1
  const ended = await read(rt).then(
    () => undefined,
    (error: unknown) => error,
  )
  assert.ok(closed, 'closed as it read back')
  return ended
}

test('a capture of a view closed with its session as it reads back ends as a read of the image does', async () => {
  const image = await closedWhileRead((rt) => captureImage(rt, (at) => renderWebgpuPages(rt, at)))
  const view = await closedWhileRead((rt) => captureColorView(rt, camera(), SIZE))
  assert.ok(image, 'the read of the image is refused')
  assert.equal(view, image, 'the same refusal')
})

test('a capture aside whose session closes while it waits to draw ends abandoned, nothing drawn', async () => {
  for (const capture of [
    (rt: WebgpuPagesRuntime) => captureAside(rt, SIZE, async () => 'drawn'),
    (rt: WebgpuPagesRuntime) => captureSurfaceView(rt, camera(), SIZE),
  ]) {
    const { rt } = await drawnQuad()
    const ended = capture(rt).then(
      () => 'drawn',
      (error: unknown) => error,
    )
    // The close lands as the capture waits for the device: its first wait.
    const closed = disposeSession(rt, {})
    assert.equal(await ended, ABANDONED, 'refused as a closed read of the image is')
    await closed
  }
})

test('a capture aside whose session closes while a code its view wants still loads ends abandoned at once', async () => {
  const { rt } = await drawnQuad()
  // The automatic exposure's code, which the lit quad's view wants, loading again and never served.
  const served = servedFamily('autoExposure', () => new Promise(() => {}))
  try {
    const ended = captureAside(rt, SIZE, async () => 'drawn').then(
      () => 'drawn',
      (error: unknown) => error,
    )
    // The capture's view made active: it waits for the code, its last wait before drawing.
    await eventually(() => rt.views.active !== rt.views.main)
    const closed = disposeSession(rt, {})
    let stall: ReturnType<typeof setTimeout> | undefined
    const late = new Promise((still) => (stall = setTimeout(() => still('still waiting'), 1000)))
    try {
      assert.equal(await Promise.race([ended, late]), ABANDONED, 'its slot let go at the close')
    } finally {
      clearTimeout(stall)
    }
    await closed
  } finally {
    served.restore()
  }
})
