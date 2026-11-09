// A geometry whose pages are gone while the world's session opens — let go with it — is dropped
// from what the opening waits for, left out and said by name (`content-refused`): the session opens
// and draws the rest, and a mesh added later draws. Where one such page failed the whole opening,
// and every opening after it on the same page: the world stayed dead, the meshes added later never
// drawn (#1286). The engine's own opening on the mock device (`openMeasuredWorld`), not a stand-in.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Page } from '../../../../sdk-core/src/contracts/geometry.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createWorldNotices, worldNoticeListeners } from '../../diagnostic/world/worldNotices.ts'
import { served } from '../../geometry/streaming/served.ts'
import { openMeasuredWorld } from '../explorer.ts'
import type { Batch } from './batches.ts'
import { createWorldRuntime } from './runtime.ts'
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

/**
 * A world of three boxes on the engine's own session over the mock device, whose first opening
 * finds the pages of its first geometry gone — let go as the opening reads the scene
 * (`HELD_PAGE_RELEASED`): what each opening failed with, every geometry the session left out
 * (`content-refused`), and the pages that went.
 */
function goneAtOpening(t: TestContext) {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  // The scene's side files (`lights.json`) are none: a world built in code.
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND)
  const canvas = canvasOf(gpu.device)
  const said = { refused: [] as string[], failed: [] as string[], gone: [] as Page[], opens: 0 }
  t.after(
    worldNoticeListeners.subscribe(({ phase, context }) => {
      if (phase === 'content-refused') said.refused.push(`${context?.what}: ${context?.reason}`)
    }),
  )
  const open: typeof openMeasuredWorld = async (target, options, source) => {
    if (said.opens++ === 0) {
      const [first] = source!.metadata.primitives
      said.gone = first.pages
      served.release(first.pages.flatMap((page) => [page.url, page.geometry!.url]))
    }
    return openMeasuredWorld(target, { ...options, gpuDevice: gpu.device }, source)
  }
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  const runtime = createWorldRuntime({
    ...{ canvas, scene, open, ready: () => Promise.resolve() },
    camera: () => new Camera('perspective'),
    viewport: () => undefined,
    options: () => ({ manifestUrl: '', interactive: false }),
    ...{ opened() {}, frame() {}, drawn: () => false },
    display: () => ({ exposure: 1, toneMapping: 'filmic' }),
    modules: createWorldModules({ canvas, changed: () => {} }),
    diagnostic: {
      notices: createWorldNotices(),
      failed: (error) => void said.failed.push(String(error)),
      opening() {},
    },
  })
  t.after(() => runtime.dispose())
  const paint = material.meshStandard()
  scene.add(...[1, 2, 3].map((size) => object.mesh(geometry.box(size, size, size), paint)))
  return { scene, runtime, paint, said }
}

/** The meshes of `scene` that do not draw with every page of theirs resident, after up to twenty
 *  frames of `runtime`; each is named by whether its pages went (`gone`). */
async function undrawn(
  scene: Scene,
  runtime: ReturnType<typeof createWorldRuntime>,
  gone: readonly Page[],
) {
  const seatOf = (mesh: Mesh) => scene._link!.seat?.(mesh) as { batch: Batch; row: number } | null
  const drawn = (mesh: Mesh) => {
    const seat = seatOf(mesh)
    return !!seat && !!runtime.explorer?.sourceResident?.(seat.batch.rows!, seat.row)
  }
  const meshes = scene.children as Mesh[]
  for (let frame = 0; frame < 20 && !meshes.every(drawn); frame++) {
    await runtime.drawable()
    runtime.render()
    await new Promise((settle) => setTimeout(settle, 5))
  }
  const went = (mesh: Mesh) => seatOf(mesh)?.batch.cut.runtime.primitive.pages === gone
  return meshes.filter((mesh) => !drawn(mesh)).map((mesh) => (went(mesh) ? 'gone' : 'kept'))
}

test('a geometry whose pages are gone at the opening is left out and said: the session opens and draws the rest', async (t) => {
  const { scene, runtime, said } = goneAtOpening(t)
  assert.ok(await runtime.drawable(), 'a session draws')
  assert.deepEqual(said.failed, [], 'it opened')
  assert.equal(said.refused.length, 1, `the geometry left out said once: ${said.refused}`)
  assert.match(said.refused[0], /^the geometry of root page held:\d+.*HELD_PAGE_RELEASED/)
  assert.deepEqual(await undrawn(scene, runtime, said.gone), ['gone'], 'every other mesh draws')
  assert.equal(said.opens, 1)
})

test('a world whose opening met a geometry gone is not left dead: a mesh added later draws', async (t) => {
  const { scene, runtime, paint, said } = goneAtOpening(t)
  await runtime.drawable()
  const later = object.mesh(geometry.sphere(1, 12, 8), paint)
  scene.add(later)
  await runtime.drawable()
  assert.ok(runtime.explorer, `a session is open: ${said.failed}`)
  const left = await undrawn(scene, runtime, said.gone)
  assert.ok(!left.includes('kept'), `the mesh added later draws, and every mesh kept: ${left}`)
})
