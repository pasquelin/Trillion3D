// A turn of the deformation module written while a session is prepared — after its geometry's
// step read the word — is followed at the preparation's end, before the session's first image:
// a stop gives back what the preparation made of the stage — a compute that lands after it never
// taken —, and its first image never draws the word the session was prepared under; a start is
// taken there — a scene that deforms is drawn at rest until its code and compute stand, by design.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { quadScene } from '../../frame/backend/testScenes.fixture.ts'
import { createWebgpuPagesRuntime, type WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { webgpuPagesEngine } from '../../frame/backend/pages.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { deformationStages } from './stages.ts'
import { families } from '../../session/host/families.ts'

/** The quad's session prepared under the word `drawn` — its node morphed where `morphs` —, turned
 *  once its step `at` comes (its textures' by default): whether it held the stage's code at that
 *  step, whether it held a compute once the material steps were over (`taken`, at the direct
 *  lights' step), and its deformation, code, compute and the device's stage once it is prepared. */
async function preparedUnder(drawn: boolean, morphs = false, at = 'textures') {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const scene = quadScene()
  const [mesh] = scene.associations.keys()
  if (morphs) Object.assign(mesh, { morphTargetInfluences: [0] })
  const gate = { drawn }
  let codeAtTurn = false,
    taken = false
  const turn = (step: string) => {
    if (step === 'direct lights') taken = !!rt.vis.deformationCompute
    if (step !== at) return
    codeAtTurn = !!rt.vis.deformationCode
    gate.drawn = !drawn
  }
  const context = {
    textureCaches: createTextureCaches(createPageCache()),
    maxResidentPages: 2,
    viewport: [32, 32] as [number, number],
    ...scene,
    gpuDevice: gpu.device,
    deformationGate: gate,
    preparationStep: turn,
  }
  const rt: WebgpuPagesRuntime = createWebgpuPagesRuntime(context)
  const backend = webgpuPagesEngine(context, rt)
  await backend.prepare()
  const { vis } = rt
  const held = {
    codeAtTurn,
    taken,
    still: (vis.deformation as { still: boolean }).still,
    code: vis.deformationCode,
    compute: vis.deformationCompute,
    stage: deformationStages.known(rt.gpu.device ?? gpu.device),
  }
  await backend.dispose()
  scene.geometry.dispose()
  scene.material.dispose()
  return held
}

test('a stop written while the session is prepared holds it at rest before its first image', async () => {
  assert.equal((await preparedUnder(true)).still, true)
})

test('a stop written while a deforming session is prepared gives back its code, compute and stage', async () => {
  const held = await preparedUnder(true, true)
  assert.equal(held.codeAtTurn, true, 'its preparation loaded the code')
  // Was: the compute that landed after the stop was taken, given back only at the preparation's end.
  assert.equal(held.taken, false, 'the compute that landed after the stop never taken')
  const { still, code, compute, stage } = held
  assert.deepEqual([still, code, compute, stage], [true, undefined, undefined, undefined])
})

test('a start written while the session is prepared is taken at its end', async () => {
  assert.equal((await preparedUnder(false)).still, false)
})

test('a stop written before the geometry is prepared lets go of the stage asked ahead', async () => {
  await families.deformation.load()
  // Past the programs' step: the stage the preparation's start asked ahead, its code here, built.
  const held = await preparedUnder(true, true, 'transparent compaction')
  assert.deepEqual([held.still, held.code, held.stage], [true, undefined, undefined])
})
