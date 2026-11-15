// T3, the ambient occlusion's code arriving in a session (`./run.ts`, `askPassSlots`), its family served
// by the test behind a gate: a session that wants it from its opening ends its preparation once the
// code arrived, its first images drawn with it; a view that comes to want it later draws on without it,
// no frame held, and draws it the frame after the code arrived; a code refused keeps the view drawing,
// the refusal told once per round; a view that never wants it runs its frames and never loads it. What waits is
// read on the compile ledger of the session's own handle of the device (`claimGpuDevice`), the one
// its frame gate reads.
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
import { servedOcclusion, turn } from './passSlot.fixture.ts'
import { loadOcclusionCode } from '../../lighting/ao/kit.fixture.ts'
import { stillClock } from './censusHold.fixture.ts'
import { HTTP_ATTEMPTS } from '../../geometry/cluster/checked.ts'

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
  // The images composed: one an image drawn (`Trillion3D HDR composition`).
  const drawnImages = () => gpu.commands.filter((command) => command.includes('composition')).length
  // The images rastered, a capture's included: one a visibility pass.
  const rastered = () =>
    gpu.commands.filter((command) => command.includes('visibility primary')).length
  return {
    backend,
    occlusionPasses,
    drawnImages,
    rastered,
    waitedFor,
    close: () => disposeQuadRun(backend, fixture),
  }
}

/** `count` images drawn and flushed, the camera sliding along X: none of them a still view's. */
async function draw(backend: ReturnType<typeof litSession>['backend'], count: number) {
  for (let image = 0; image < count; image++) {
    backend.render(cameraAt(image * 0.02, 5))
    await backend.flush()
  }
}

test('a session that wants the occlusion ends its preparation once its code arrived, and draws it', async () => {
  const served = servedOcclusion(loadOcclusionCode)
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

test('a view that comes to want the occlusion draws on without it, never held, and a read waits for its code and reads it drawn', async () => {
  const served = servedOcclusion(loadOcclusionCode)
  const session = litSession()
  try {
    // A raw view wants none: the preparation ends with no code asked.
    session.backend.setDiagnostic('clusters')
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.equal(served.tries(), 0)
    session.backend.setDiagnostic('beauty')
    for (let image = 0; image < 2; image++) session.backend.render(cameraAt(0.1 + image * 0.02, 5))
    assert.equal(session.waitedFor().includes('ambientOcclusion code'), false, 'no frame waits')
    assert.equal(session.occlusionPasses(), 0, 'drawn without it while it is on its way')
    // A page's read (a flush, as before a capture of the canvas) waits for the code swapped in.
    let read = false
    const reading = session.backend.flush().then(() => void (read = true))
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(read, false, 'the read waits for the code')
    served.open()
    await reading
    assert.ok(session.occlusionPasses() > 0, 'the image read is drawn with the occlusion')
  } finally {
    session.close()
    served.restore()
  }
})

test('a code refused keeps the view drawing without it, the refusal told once per round, no round asked in its pause', async () => {
  // Every load of the first round refused (`HTTP_ATTEMPTS`); the clock held within the family's
  // pause (`RETRY_AFTER_CAP_MS`): the frames below ask no new round, and nothing waits for one.
  const served = servedOcclusion(() => new Promise(() => {}), HTTP_ATTEMPTS)
  served.open()
  const session = litSession()
  const before = stillClock(1000)
  try {
    session.backend.setDiagnostic('clusters')
    await session.backend.prepare()
    session.backend.setDiagnostic('beauty')
    // The first frame that wants the code asks its first round, refused whole.
    session.backend.render(cameraAt(0.1, 5))
    await served.demand.settled()
    assert.equal(served.refusals(), 1)
    const drawn = session.drawnImages()
    await draw(session.backend, 3)
    assert.equal(served.demand.arrived, false)
    assert.equal(served.tries(), HTTP_ATTEMPTS, 'no round asked while its pause runs')
    assert.equal(served.refusals(), 1, 'told once for its round, not at each frame')
    assert.equal(session.waitedFor().includes('ambientOcclusion code'), false, 'no frame waits')
    assert.equal(session.occlusionPasses(), 0)
    assert.ok(session.drawnImages() > drawn, 'the view draws on after the refusal')
  } finally {
    before()
    session.close()
    served.restore()
  }
})

test('a view that never wants the occlusion runs its frames and never loads its code', async () => {
  const served = servedOcclusion(loadOcclusionCode)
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

test('a capture of a view that wants the occlusion waits for its code, and its images are drawn with it', async () => {
  const served = servedOcclusion(loadOcclusionCode)
  const session = litSession()
  try {
    // The page's own view is raw: it wants none, and nothing has fetched the code.
    session.backend.setDiagnostic('clusters')
    await session.backend.prepare()
    await draw(session.backend, 2)
    const rastered = session.rastered()
    // A surface capture draws the lit image: its view wants the occlusion.
    const capturing = session.backend.captureSurfaceView(cameraAt(0, 5), { width: 16, height: 16 })
    for (let waited = 0; waited < 2000 && !served.asked(); waited++) await turn()
    assert.ok(served.asked() > 0, 'the capture asks the code')
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(
      session.rastered(),
      rastered,
      'no image of the capture drawn while it is on its way',
    )
    served.open()
    await capturing
    assert.ok(session.occlusionPasses() > 0, "the capture's images are drawn with the occlusion")
  } finally {
    session.close()
    served.restore()
  }
})
