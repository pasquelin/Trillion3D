// A page's listener of the content a session refuses (`MeasuredWorldOptions.onContentRefused`) that
// throws: the session guards it once, where it takes it (`engine.ts`), so each step that calls it
// ends as if it had returned, and the page's error is reported as an uncaught one is. One test a
// caller, each given the listener the session hands its engine.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { probeEngineContext } from './engine.fixture.ts'
import { reportsIn } from './thrown.fixture.ts'
import {
  backendOf,
  camera,
  disposeQuadRun,
  quadScene,
} from '../frame/backend/testScenes.fixture.ts'
import { mappedQuadRun } from '../frame/render/mappedQuad.fixture.ts'
import { failures, openWorld, picture, world } from '../frame/prepare/sharedPages.fixture.ts'
import { beforeEnsureLevels } from '../frame/io/textureCaches.fixture.ts'
import { askGuidePass } from '../frame/render/encodeGuides.ts'
import { createGuideSet } from '../modules/guides/engine.ts'
import { encodeImage } from '../modules/guides/kit.fixture.ts'
import { families } from './host/families.ts'
import { NO_GATE } from '../lighting/deferred/gatedDevice.fixture.ts'
import { pipelinesSettled } from '../lighting/deferred/compileLedger.ts'
import { installGpuDeviceLedger } from '../gpu/core/deviceLedger.ts'
import { askNodeRoom } from '../placement/growth/growthOf.ts'
import { startGrownCut } from '../placement/growth/grownCutStart.ts'
import { placedSession } from '../placement/growth/webgpuGrowth.fixture.ts'
import { disposeWebgpuPages } from '../frame/io/metrics.ts'
import { createPageCache } from '../geometry/streaming/pageCache.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import type { ClusterManifest } from '../../../sdk-core/src/contracts/geometry.ts'
import type { Engine } from './engine/types.ts'
import type { MeshFile } from '../lighting/meshFiles.ts'
import type { MeasuredWorldOptions } from './options.ts'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'

/** The refusals' listener the session opened on `options` hands its engine. */
async function handed(options: Pick<MeasuredWorldOptions, 'onContentRefused'>) {
  const streamer = { read: async () => undefined, reserve() {} }
  const pageSources = { indices: new Map(), streamer, pageCache: createPageCache() } as never
  const metadata = { primitives: [] } as unknown as ClusterManifest
  return (await probeEngineContext(metadata, pageSources, { options })).onContentRefused
}

/** What the session hands its engine for a page's listener that throws `error` at each content, the
 *  contents it heard, and `reported`, the errors the page's watcher heard. */
async function throwingListener(t: TestContext) {
  const { reported } = reportsIn(t),
    heard: string[] = [],
    error = new Error('the page failed')
  const onContentRefused = await handed({
    onContentRefused(what, reason) {
      heard.push(`${what}: ${reason}`)
      throw error
    },
  })
  /** The content of name `what` was heard once, and the page's error reported as it was thrown. */
  const once = (what: RegExp) => {
    assert.equal(heard.length, 1, JSON.stringify(heard))
    assert.match(heard[0]!, what)
    assert.deepEqual(reported, [error])
  }
  return { onContentRefused, once }
}

test('a session with no listener hands its engine none', async () => {
  assert.equal(await handed({}), undefined)
})

test('a root page left out: the preparation ends and the scene draws on', async (t) => {
  const { onContentRefused, once } = await throwingListener(t)
  installGpuGlobals()
  const fixture = quadScene()
  const backend = backendOf({
    ...fixture,
    indices: new Map(),
    readPage: () => Promise.reject(new Error('PAGE_STREAM_FAILED')),
    onContentRefused,
    gpuDevice: fakeDevice(BACKEND).device,
  })
  try {
    await backend.prepare()
    assert.equal(backend.metrics().coverageReady, true)
    backend.render(camera())
    await backend.flush()
    once(/^the geometry of root page /)
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

test('a texture left out as a session joins the pages of its device: the others are taken', async (t) => {
  const { onContentRefused, once } = await throwingListener(t)
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const held = await world(gpu, G.basicSurface({ color: 0xffffff, map: picture() }))
  const map = picture(),
    other = picture()
  let refused = false
  const joined = openWorld(gpu, G.standardSurface({ map, normalMap: other }), (rt) => {
    rt.context.onContentRefused = onContentRefused
    beforeEnsureLevels(rt.context.textureCaches, () => {
      if (refused) return
      refused = true
      throw new Error('its levels are unread')
    })
  })
  await joined.backend.prepare()
  await joined.draw()
  once(/^a texture: drawn without it: .*its levels are unread/)
  assert.equal(joined.slot(map), undefined)
  assert.notEqual(joined.rt.vis.dataLayer.get(other), undefined, 'the other took its slot')
  assert.equal(failures(joined), 0)
  await joined.close()
  await held.close()
})

test('a picture that grew past the device: its slot stands, and it takes another once it fits', async (t) => {
  const { onContentRefused, once } = await throwingListener(t)
  const map = G.dataTexture(new Uint8Array(4), 1, 1)
  const limits = { maxTextureDimension2D: 1024 }
  const { fixture, backend, resize } = await mappedQuadRun(map, { onContentRefused }, limits)
  const slot = () => (backend as Engine).appendTexture(map, 'color')
  try {
    const old = await slot()
    resize(1025)
    assert.equal(await slot(), old)
    once(/^a picture: it stays drawn as it was/)
    resize(2)
    assert.notEqual(await slot(), old)
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

test('a growth of the guides refused: the image draws those held, told once', async (t) => {
  const { onContentRefused, once } = await throwingListener(t)
  const gpu = fakeDevice()
  let limit = 2 ** 30
  installGpuDeviceLedger(gpu.device, { limit: () => limit })
  const guides = createGuideSet()
  const rt = {
    gpu: { device: gpu.device },
    run: { gate: NO_GATE },
    signal: new AbortController().signal,
    context: { guides, onContentRefused },
  } as unknown as WebgpuPagesRuntime
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  askGuidePass(rt, gpu.device)
  await families.guides.settled()
  await pipelinesSettled(gpu.device)
  const encoder = gpu.device.createCommandEncoder()
  const draw = () => encodeImage(rt.gpu.guides!, encoder, guides)
  draw()
  limit = 0
  guides.lines({ positions: Array.from({ length: 600 }, (_, i) => i % 7) })
  draw()
  draw()
  assert.deepEqual(
    gpu.draws.map((d) => d.instanceCount),
    [1, 1, 1],
  )
  once(/^guides: /)
})

test('a grown cut the device refuses: its making ends, and the running cut goes on', async (t) => {
  const { onContentRefused, once } = await throwingListener(t)
  const { rt } = await placedSession(64)
  try {
    rt.context.onContentRefused = onContentRefused
    const running = rt.run.gpuSelection,
      device = rt.gpu.device!
    // The device holds no buffer of a cut any more.
    const limits = { ...device.limits, maxStorageBufferBindingSize: 4 }
    Object.defineProperty(device, 'limits', { value: limits, configurable: true })
    askNodeRoom(rt)
    startGrownCut(rt)
    await rt.growth!.making
    assert.deepEqual([rt.growth!.making, rt.growth!.asked], [undefined, false])
    assert.equal(rt.run.gpuSelection, running)
    once(
      /^the rows the scene gained: the device refused the cut over them \(camera cut past the device limits\)$/,
    )
  } finally {
    disposeWebgpuPages(rt)
  }
})

test('a mesh file refused where the page hears nothing is said in the console, once', async (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const streamer = { read: async () => undefined, reserve() {} }
  const pageSources = { indices: new Map(), streamer, pageCache: createPageCache() } as never
  const metadata = { primitives: [] } as unknown as ClusterManifest
  const { meshFiles } = await probeEngineContext(metadata, pageSources, { options: {} })
  const unread = { base: 'joined/', offset: 1 } as MeshFile // No manifest: its files cannot be read.
  for (let image = 0; image < 2; image++) {
    meshFiles!.follow([unread])
    await new Promise(setImmediate)
  }
  assert.equal(warned.mock.callCount(), 1)
  assert.match(
    String(warned.mock.calls[0].arguments[0]),
    /the mesh fields and imprints of joined\//,
  )
})
