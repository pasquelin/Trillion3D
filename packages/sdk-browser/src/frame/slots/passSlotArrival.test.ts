// T3, the ambient occlusion's code arriving in a session (`./run.ts`, `askPassSlots`), its family served
// by the test behind a gate: a session that wants it from its opening ends its preparation once the
// code arrived, its first images drawn with it; a view that comes to want it later is held, showing the
// image before, never drawn without it, until the code arrives, then draws it; a view that never wants
// it runs its frames and never loads it. The frames wait on the compile ledger of the session's own
// handle of the device (`claimGpuDevice`), the one its frame gate reads: what a test reads too.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { SUN } from '../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'
import { SHADOW_LIMITS, disposeQuadRun, quadScene } from '../backend/testScenes.fixture.ts'
import { cameraAt } from '../backend/twoPlaces.fixture.ts'
import { createWebgpuPagesRuntime } from '../backend/runtime.ts'
import { webgpuPagesEngine } from '../backend/pages.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { servedOcclusion } from './passSlot.fixture.ts'

/** A session of the lit quad under the sun, the bounce off, on a device roomy enough for its shadows;
 *  the commands its device recorded of the occlusion's passes, and the compiles its frames wait for
 *  on its own handle of the device (`rt.gpu.device`, made at its preparation). */
function litSession() {
  installGpuGlobals()
  const gpu = fakeDevice({ ...BACKEND, limits: SHADOW_LIMITS })
  const sceneLights = createSceneLightStore()
  sceneLights.add(SUN)
  const fixture = quadScene()
  const context = {
    textureCaches: createTextureCaches(createPageCache()),
    maxResidentPages: 2,
    viewport: [32, 32],
    ...fixture,
    gpuDevice: gpu.device,
    sceneLights,
    bounce: false,
  } as EngineContext
  const rt = createWebgpuPagesRuntime(context)
  const backend = webgpuPagesEngine(context, rt)
  const occlusionPasses = () =>
    gpu.commands.filter((command) => command.includes('ambient occlusion')).length
  const waitedFor = () => heldCompiles(rt.gpu.device)
  return { backend, occlusionPasses, waitedFor, close: () => disposeQuadRun(backend, fixture) }
}

/** `count` images drawn and flushed, the camera sliding along X: none of them a still view's. */
async function draw(backend: ReturnType<typeof litSession>['backend'], count: number) {
  for (let image = 0; image < count; image++) {
    backend.render(cameraAt(image * 0.02, 5))
    await backend.flush()
  }
}

/** One turn of the event loop. */
const turn = () => new Promise<void>((done) => setImmediate(done))

test('a session that wants the occlusion ends its preparation once its code arrived, and draws it', async () => {
  const served = servedOcclusion(() => import('../../lighting/ao/aoCode.ts'))
  const session = litSession()
  try {
    let prepared = false
    const preparing = session.backend.prepare().then(() => void (prepared = true))
    // The preparation reaches the frame's asks (`finishPreparation`) after its earlier steps.
    const asked = () => session.waitedFor().includes('ambientOcclusion code')
    for (let waited = 0; waited < 2000 && !asked(); waited++) await turn()
    assert.ok(asked(), 'the frames wait for the code')
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(prepared, false, 'the preparation waits for the code')
    served.open()
    await preparing
    await draw(session.backend, 3)
    assert.ok(session.occlusionPasses() > 0, 'the occlusion is drawn')
  } finally {
    session.close()
    served.restore()
  }
})

test('a view that comes to want the occlusion is held until its code arrives, then draws it', async () => {
  const served = servedOcclusion(() => import('../../lighting/ao/aoCode.ts'))
  const session = litSession()
  try {
    // A raw view wants none: the preparation ends with no code asked.
    session.backend.setDiagnostic('clusters')
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.equal(served.tries(), 0)
    session.backend.setDiagnostic('beauty')
    session.backend.render(cameraAt(0.1, 5))
    assert.equal(session.backend.metrics().frameVerdict, 'heldOnAnswer')
    assert.ok(session.waitedFor().includes('ambientOcclusion code'))
    assert.equal(session.occlusionPasses(), 0, 'never drawn without its code')
    served.open()
    await served.demand.load()
    await draw(session.backend, 3)
    assert.ok(session.occlusionPasses() > 0, 'drawn once the code arrived')
  } finally {
    session.close()
    served.restore()
  }
})

test('a view that never wants the occlusion runs its frames and never loads its code', async () => {
  const served = servedOcclusion(() => import('../../lighting/ao/aoCode.ts'))
  served.open()
  const session = litSession()
  try {
    session.backend.setDiagnostic('clusters')
    await session.backend.prepare()
    await draw(session.backend, 3)
    assert.equal(served.tries(), 0, 'its family never loaded')
    assert.equal(served.demand.arrived, false)
    assert.equal(session.occlusionPasses(), 0)
  } finally {
    session.close()
    served.restore()
  }
})
