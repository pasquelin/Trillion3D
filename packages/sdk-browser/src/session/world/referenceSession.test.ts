// Reference mode through the engine's own opening on the mock device (`openMeasuredWorld`), not a
// stand-in: a world's option reaches its session, the session's mode is what the world reads, read
// only, and its capture is the reference's, drawn on the main view the engine stands for it.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { openMeasuredWorld } from '../explorer.ts'
import type { ReferenceOptions } from '../../frame/reference/referenceMode.ts'
import { createWorldRuntime } from './runtime.ts'
import { sessionOptions } from './options.ts'
import { createWorldModules } from './worldModules.ts'
import { Scene } from './scene.ts'
import '../../wasm/sdkWasm.fixture.ts'

/** A canvas whose WebGPU context presents into a mock texture of `device`. */
function canvasOf(device: GPUDevice) {
  const context = {
    configure() {},
    unconfigure() {},
    getCurrentTexture: () =>
      device.createTexture({ size: [64, 64], format: 'bgra8unorm', usage: 16 }),
  }
  return {
    ...{ nodeName: 'CANVAS', width: 64, height: 64, clientWidth: 64, clientHeight: 64 },
    style: {},
    addEventListener() {},
    removeEventListener() {},
    getContext: (kind: string) => (kind === 'webgpu' ? context : null),
    ownerDocument: { defaultView: undefined },
  } as unknown as HTMLCanvasElement
}

/** A world of a box whose options are a page's `asked`, handed to its session as a world hands
 *  them (`sessionOptions`), on the engine's own opening over the mock device. */
async function worldAsking(t: TestContext, asked: { reference?: ReferenceOptions }) {
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND)
  const canvas = canvasOf(gpu.device)
  const failed: string[] = []
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  const runtime = createWorldRuntime({
    ...{ canvas, scene, ready: () => Promise.resolve() },
    open: (target, options, source) =>
      openMeasuredWorld(target, { ...options, gpuDevice: gpu.device }, source),
    camera: () => new Camera('perspective'),
    viewport: () => undefined,
    options: () => sessionOptions({ ...asked, interactive: false }, {}),
    ...{ opened() {}, frame() {}, drawn: () => false },
    display: () => ({ exposure: 1, toneMapping: 'filmic' }),
    modules: createWorldModules({ canvas, changed: () => {} }),
    diagnostic: {
      notices: createWorldNotices(),
      failed: (error) => void failed.push(String(error)),
      opening() {},
    },
  })
  t.after(() => runtime.dispose())
  scene.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
  assert.ok(await runtime.drawable(), `a session draws: ${failed}`)
  return runtime.explorer!
}

test('a world asked for reference mode opens its session in it: the mode the world reads is the session’s, read only', async (t) => {
  const session = await worldAsking(t, { reference: { factor: 2, holdFrames: 30 } })
  const mode = session.reference!
  assert.deepEqual([mode.factor, mode.samples, mode.holdFrames, mode.last], [2, 4, 30, null])
  assert.ok(Object.isFrozen(mode))
  assert.throws(() => Object.assign(mode, { factor: 8 }), TypeError)
  assert.equal(typeof (session.capture as { busy?: unknown }).busy, 'function', 'the reference’s')
})

test('its capture is the reference’s, drawn on the engine’s frames: refused by name where the view never holds, a capture aside refused meanwhile', async (t) => {
  const session = await worldAsking(t, { reference: { factor: 2, holdFrames: 12 } })
  const drawn = session.capture()
  // The reference draws the main view's frames: a view drawn aside meanwhile is refused by name.
  await assert.rejects(session.captureView(4, 4), { code: 'REFERENCE_CAPTURE_BUSY' })
  // The mock device brings no readback back, so its surface cache never lands: the view never holds.
  await assert.rejects(drawn, (error: { code?: string; details?: Record<string, unknown> }) => {
    assert.equal(error.code, 'REFERENCE_NOT_HELD')
    assert.equal(error.details?.frames, 12)
    assert.equal(typeof error.details?.reason, 'string', 'the reason it was still drawn for')
    return true
  })
  assert.equal(session.reference!.last, null, 'no capture recorded')
})

test('a world that asks nothing has no mode, and its capture is the engine’s own', async (t) => {
  const session = await worldAsking(t, {})
  assert.equal(session.reference, null)
  assert.equal((session.capture as { busy?: unknown }).busy, undefined)
})
