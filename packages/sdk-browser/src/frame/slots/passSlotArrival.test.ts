// T3, the ambient occlusion's code arriving in a session (`./run.ts`, `askPassSlots`), its family served
// by the test behind a gate: a session that wants it from its opening ends its preparation once the
// code arrived, its first images drawn with it; a view that comes to want it later is held, showing the
// image before, never drawn without it, until the code arrives, then draws it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { SUN } from '../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'
import { SHADOW_LIMITS, disposeQuadRun, quadBackend } from '../backend/testScenes.fixture.ts'
import { cameraAt } from '../backend/twoPlaces.fixture.ts'
import { servedOcclusion } from './passSlot.fixture.ts'

/** A session of the lit quad under the sun, the bounce off, on a device roomy enough for its shadows,
 *  and the commands its device recorded of the occlusion's passes. */
function litSession() {
  installGpuGlobals()
  const gpu = fakeDevice({ ...BACKEND, limits: SHADOW_LIMITS })
  const sceneLights = createSceneLightStore()
  sceneLights.add(SUN)
  const { fixture, backend } = quadBackend(gpu.device, { sceneLights, bounce: false })
  const occlusionPasses = () =>
    gpu.commands.filter((command) => command.includes('ambient occlusion')).length
  return { gpu, backend, occlusionPasses, close: () => disposeQuadRun(backend, fixture) }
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
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(prepared, false, 'the preparation waits for the code')
    assert.ok(heldCompiles(session.gpu.device).includes('ambientOcclusion code'))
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
    assert.ok(heldCompiles(session.gpu.device).includes('ambientOcclusion code'))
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
