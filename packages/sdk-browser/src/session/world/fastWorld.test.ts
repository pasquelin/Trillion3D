// What a world reads each frame — its contents, cuts, poses, members, materials and lights, the
// runtime's handle and its session, the scene's link, each batch a mesh is drawn from and the world itself — keeps
// V8's fast properties, a second world's too: an object literal holding an accessor, or members
// given one by one, made each a dictionary, every call on it a lookup by name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { dictionaries } from '../../../../math/src/fastProperties.fixture.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { openMeasuredWorld } from '../explorer.ts'
import type { Seat } from './batches.ts'
import { createWorldContents } from './contents.ts'
import { createWorldLights } from './lights.ts'
import { createWorldMembers } from './members.ts'
import { createWorldMaterials } from './materials/materials.ts'
import { createWorldRuntime } from './runtime.ts'
import { createWorldModules } from './worldModules.ts'
import { createWorld } from './world.ts'
import { Scene } from './scene.ts'
import '../../wasm/sdkWasm.fixture.ts'

/** A canvas whose WebGPU context presents into a mock texture of `device`. */
const canvasOf = (device: GPUDevice) =>
  ({
    ...{ nodeName: 'CANVAS', width: 64, height: 64, clientWidth: 64, clientHeight: 64 },
    style: {},
    addEventListener() {},
    removeEventListener() {},
    getContext: (kind: string) =>
      kind === 'webgpu'
        ? {
            configure() {},
            unconfigure() {},
            getCurrentTexture: () =>
              device.createTexture({ size: [64, 64], format: 'bgra8unorm', usage: 16 }),
          }
        : null,
    ownerDocument: { defaultView: undefined },
  }) as unknown as HTMLCanvasElement

test("a world's contents and what they hold keep fast properties, a second world's too", () => {
  for (let made = 0; made < 2; made++) {
    const scene = new Scene(() => Promise.reject(new Error('no loader')))
    const contents = createWorldContents(scene, createWorldNotices())
    const { cuts, poses, assemblies } = contents
    const members = createWorldMembers(scene, () => {}),
      materials = createWorldMaterials(),
      lights = createWorldLights(scene)
    assert.deepEqual(
      dictionaries({ contents, cuts, poses, assemblies, members, materials, lights }),
      [],
      `world ${made}`,
    )
    contents.cuts.dispose()
    contents.dispose()
  }
})

test("a drawn world's runtime, link, batches and world keep fast properties", async (t) => {
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND)
  const canvas = canvasOf(gpu.device)
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  const runtime = createWorldRuntime({
    ...{ canvas, scene, ready: () => Promise.resolve() },
    open: (target, options, source) =>
      openMeasuredWorld(target, { ...options, gpuDevice: gpu.device }, source),
    camera: () => new Camera('perspective'),
    viewport: () => undefined,
    options: () => ({ manifestUrl: '', interactive: false }),
    drawing: () => true,
    simpleLights: () => [],
    ...{ opened() {}, frame() {}, drawn: () => false },
    display: () => ({ exposure: 1, toneMapping: 'filmic' }),
    modules: createWorldModules({ canvas, changed: () => {} }),
    diagnostic: { notices: createWorldNotices(), failed() {}, opening() {} },
  })
  t.after(() => runtime.dispose())
  const paint = material.meshStandard()
  for (const size of [1, 2]) scene.add(object.mesh(geometry.box(size, size, size), paint))
  assert.ok(await runtime.drawable(), 'a session draws')
  runtime.render()
  const seats = (scene.children as Mesh[]).map((mesh) => scene._link!.seat?.(mesh) as Seat)
  const world = createWorld(canvasOf(gpu.device), { interactive: false, device: gpu.device })
  t.after(() => world.dispose())
  assert.deepEqual(
    dictionaries({
      runtime,
      session: runtime.explorer!,
      link: scene._link!,
      batch: seats[0].batch,
      other: seats[1].batch,
      world,
      budget: world.budget,
      diagnostic: world.diagnostic,
      quality: world.quality,
    }),
    [],
  )
})
