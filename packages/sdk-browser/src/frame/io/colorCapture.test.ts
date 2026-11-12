// A capture of a view aside (`captureColorView`) wider or taller than a texture the device makes is
// refused by name (`INVALID_CAPTURE`), before a view is made or anything drawn: never a raw
// validation error of the device, nor an allocation of the size asked.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { captureColorView } from './colorCapture.ts'

/** A runtime ready to capture — its main view drew an image, no capture under way — on a device
 *  whose textures are at most 8192 a side, WebGPU's guaranteed limit. */
const ready = () =>
  ({
    run: { lastCamera: camera() },
    capture: {},
    gpu: { device: { limits: { maxTextureDimension2D: 8192 } } },
    context: {},
  }) as unknown as WebgpuPagesRuntime

test('a capture wider or taller than a texture the device makes is refused by name, no view made', async () => {
  for (const size of [
    { width: 8193, height: 4 },
    { width: 4, height: 8193 },
    { width: 1e9, height: 1 },
  ]) {
    const rt = ready()
    await assert.rejects(
      captureColorView(rt, camera(), size),
      { code: 'INVALID_CAPTURE' },
      JSON.stringify(size),
    )
    assert.equal(rt.capture.capturing, undefined, 'no capture begun')
  }
})
