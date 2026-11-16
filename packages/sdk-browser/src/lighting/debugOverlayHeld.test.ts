// The debug overlay both atlases draw through (`debugOverlay.ts`) answers its release from what it
// holds alone: a view whose pass never compiled made nothing, and its release says it held nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import type { EngineCamera } from '../camera/engineCamera.ts'
import type { PreparedPipeline } from './deferred/fullscreen.ts'
import { createDebugOverlay } from './debugOverlay.ts'

/** A pass that never compiles: the overlay makes nothing for it. */
const neverReady = {
  ready: false,
  get: () => undefined,
} as unknown as PreparedPipeline<GPUComputePipeline>

test('an overlay whose pass never compiled held nothing, and says so', () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const overlay = createDebugOverlay({
    label: 'test overlay',
    blitLabel: 'test overlay blit',
    program: () => neverReady,
  })
  const rt = {
    gpu: { device, displayView: {}, displaySize: [32, 32] },
  } as unknown as WebgpuPagesRuntime
  overlay.encode(rt, device, {} as GPUCommandEncoder, {} as EngineCamera, () => ({ rows: [] }))
  assert.equal(overlay.dispose(rt), false, 'nothing made, nothing held')
})
