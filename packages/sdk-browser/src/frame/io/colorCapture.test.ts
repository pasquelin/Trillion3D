// A capture of a view aside (`captureColorView`) wider or taller than a texture the device makes,
// or read back through a buffer larger than one it makes, is refused by name (`INVALID_CAPTURE`),
// before a view is made or anything drawn: never a raw validation error of the device, nor an
// allocation of the size asked.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { captureColorView } from './colorCapture.ts'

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
