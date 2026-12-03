// The debug overlay both atlases draw through (`debugOverlay.ts`) answers its release from what it
// holds alone: a view whose pass never compiled made nothing, and its release says it held nothing;
// one released with no device left destroys its picture and buffers at once, where it kept them.
// Its programs are swapped in, never asked: no frame waits for a debug view, the first included; the
// image is drawn without the overlay meanwhile, a page's read waits for them and their landing draws
// the view again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import type { EngineCamera } from '../camera/engineCamera.ts'
import { preparedComputePipeline, type PreparedPipeline } from './deferred/fullscreen.ts'
import { pipelinesCompiling, pipelinesSettled, swapsSettled } from './deferred/compileLedger.ts'
import { gatedDevice, NO_GATE } from './deferred/gatedDevice.fixture.ts'
import { CAUSE } from '../diagnostic/why/names.ts'
import { createDebugOverlay } from './debugOverlay.ts'

/** A pass that never compiles (refused, no compile in flight): the overlay makes nothing for it. */
const neverReady = {
  ready: false,
  pending: false,
  start: () => neverReady,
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
    run: { gate: NO_GATE },
  } as unknown as WebgpuPagesRuntime
  overlay.encode(rt, device, {} as GPUCommandEncoder, {} as EngineCamera, () => ({ rows: [] }))
  assert.equal(overlay.dispose(rt), false, 'nothing made, nothing held')
})

test('an overlay released with no device left destroys its picture and its buffers at once', async () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  // A compiled program: started as the overlay starts its own, read at once.
  const compiled = { ready: true, pending: false, get: () => ({}) }
  const ready = {
    ...compiled,
    start: () => compiled,
  } as unknown as PreparedPipeline<GPUComputePipeline>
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
    run: { gate: NO_GATE },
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
  draw() // starts the blit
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

test("an overlay whose programs compile holds no frame, the first included: the image is drawn without it, a page's read waits for them and their landing draws the view again", async () => {
  installGpuGlobals()
  const { device, land } = gatedDevice()
  const program = preparedComputePipeline(device, {
    label: 'test overlay pass',
    layout: device.createPipelineLayout({ bindGroupLayouts: [] }),
    compute: { module: device.createShaderModule({ code: '' }), entryPoint: 'mainCs' },
  })
  const overlay = createDebugOverlay({
    label: 'test overlay',
    blitLabel: 'test overlay blit',
    program: () => program,
  })
  const told: number[] = []
  const displayView = device
    .createTexture({
      size: [32, 32],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    })
    .createView()
  const rt = {
    gpu: { device, displayView, displaySize: [32, 32] },
    run: { gate: { resourcesChanged: (cause: number) => void told.push(cause) } },
  } as unknown as WebgpuPagesRuntime
  const cam = {
    eye: [0, 0, 0],
    viewProjectionRelative: new Float32Array(16),
  } as unknown as EngineCamera
  let drawn = 0
  const draw = () =>
    overlay.encode(rt, device, device.createCommandEncoder(), cam, () => (drawn++, { rows: [] }))
  draw()
  assert.equal(drawn, 0, 'compiling: the image drawn without the overlay')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it, the first image included')
  assert.ok(swapsSettled(device), "a page's read waits for its programs")
  draw()
  assert.equal(
    pipelinesCompiling(device),
    false,
    'asked again by the next image: still no frame held',
  )
  for (let tries = 0; tries < 5 && !program.ready; tries++) await land()
  await land()
  assert.ok(program.ready, 'the pass landed')
  assert.ok(told.length > 0, 'their landing draws the view again')
  assert.ok(
    told.every((cause) => cause === CAUSE.programLanded),
    'told as programs landed',
  )
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
  draw()
  assert.equal(drawn, 1, 'landed: the overlay drawn')
})
