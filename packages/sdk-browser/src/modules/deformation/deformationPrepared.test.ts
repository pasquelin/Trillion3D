// A turn of the deformation module written while a session is prepared — after its geometry's
// step read the word — is followed at the preparation's end, before the session's first image:
// its first image never draws the word the session was prepared under.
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

/** The quad's session prepared under the word `drawn`, turned once its textures' step comes:
 *  whether its deformation stands at rest once it is prepared. */
async function preparedUnder(drawn: boolean) {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const scene = quadScene()
  const gate = { drawn }
  const context = {
    textureCaches: createTextureCaches(createPageCache()),
    maxResidentPages: 2,
    viewport: [32, 32] as [number, number],
    ...scene,
    gpuDevice: gpu.device,
    deformationGate: gate,
    preparationStep: (step: string) => void (step === 'textures' && (gate.drawn = !drawn)),
  }
  const rt: WebgpuPagesRuntime = createWebgpuPagesRuntime(context)
  const backend = webgpuPagesEngine(context, rt)
  await backend.prepare()
  const still = (rt.vis.deformation as { still: boolean }).still
  await backend.dispose()
  scene.geometry.dispose()
  scene.material.dispose()
  return still
}

test('a stop written while the session is prepared holds it at rest before its first image', async () => {
  assert.equal(await preparedUnder(true), true)
})

test('a start written while the session is prepared deforms it before its first image', async () => {
  assert.equal(await preparedUnder(false), false)
})
