// The debug overlay both atlases draw through (`debugOverlay.ts`) answers its release from what it
// holds alone: a view whose pass never compiled made nothing, and its release says it held nothing;
// one released with no device left destroys its picture and buffers at once, where it kept them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import type { EngineCamera } from '../camera/engineCamera.ts'
import type { PreparedPipeline } from './deferred/fullscreen.ts'
import { pipelinesSettled } from './deferred/compileLedger.ts'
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

test('an overlay released with no device left destroys its picture and its buffers at once', async () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const ready = { ready: true, get: () => ({}) } as unknown as PreparedPipeline<GPUComputePipeline>
  const overlay = createDebugOverlay({
    label: 'test overlay',
    blitLabel: 'test overlay blit',
    program: () => ready,
  })
  const displayView = device
    .createTexture({
      size: [32, 32],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    })
    .createView()
  const rt = {
    gpu: { device, displayView, displaySize: [32, 32] },
  } as unknown as WebgpuPagesRuntime
  const cam = {
    eye: [0, 0, 0],
    viewProjectionRelative: new Float32Array(16),
  } as unknown as EngineCamera
  let buffer: GPUBuffer | undefined
  const draw = () =>
    overlay.encode(rt, device, device.createCommandEncoder(), cam, (context) => {
      context.picture({ x: 0, y: 0, width: 4, height: 4 })
      const words = context.upload('words', GPUBufferUsage.STORAGE, new Uint32Array(4))
      buffer = (words as GPUBufferBinding).buffer
      return { rows: [] }
    })
  draw() // asks the blit
  await pipelinesSettled(device)
  draw()
  const picture = gpu.textures.find((texture) => texture.label === 'test overlay')
  assert.ok(picture && buffer, 'its picture and a buffer made')
  ;(rt.gpu as { device?: GPUDevice }).device = undefined
  assert.equal(overlay.dispose(rt), true)
  assert.deepEqual(
    [gpu.destroyed.includes(picture), gpu.destroyed.includes(buffer)],
    [true, true],
    'nothing left on the device',
  )
  const text = gpu.buffers.filter((made) => made.label?.includes('debug lines'))
  assert.ok(text.length > 0, 'its text made its lines')
  assert.ok(
    text.every((made) => gpu.destroyed.includes(made)),
    'its text by the same rule: no device, given back at once',
  )
})
