// The front stage the traced reflections' front layer is drawn with is no program the first image
// waits for (#1677): prepare starts it once the programs the first image binds landed
// (`askTraceFrontStage`, `startProgramsAhead`), so the first image of a session holding a
// transparent is drawn, never held on its compile, its reflections read untraced until it landed;
// a page's read (the flush) waits for it, and the view is drawn again with it.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { pipelinesCompiling, swapsSettled } from '../../lighting/deferred/compileLedger.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { camera, quadScene } from '../backend/testScenes.fixture.ts'
import { createWebgpuPagesRuntime } from '../backend/runtime.ts'
import { webgpuPagesEngine } from '../backend/pages.ts'

test('the first image of a session holding a transparent is drawn without waiting for its front stage, a flush waiting for it', async () => {
  installGpuGlobals()
  const fixture = quadScene(),
    { device } = fakeDevice(BACKEND)
  fixture.material.transparent = true
  G.sided(fixture.material, G.DOUBLE_SIDE)
  fixture.material.twoSidedPasses = true
  const context = {
    textureCaches: createTextureCaches(createPageCache()),
    maxResidentPages: 2,
    viewport: [32, 32],
    ...fixture,
    gpuDevice: device,
  } as EngineContext
  const rt = createWebgpuPagesRuntime(context)
  const backend = webgpuPagesEngine(context, rt)
  try {
    await backend.prepare()
    assert.equal(pipelinesCompiling(rt.gpu.device), false, 'no frame waits for a compile')
    backend.render(camera())
    assert.equal(backend.metrics().imagesHeldEmpty, 0, 'the first image is drawn')
    await backend.flush()
    assert.equal(swapsSettled(rt.gpu.device), undefined, 'the flush waited for the front stage')
    assert.equal(backend.metrics().imagesHeldEmpty, 0, 'no image held empty')
  } finally {
    await backend.dispose()
    fixture.geometry.dispose()
    fixture.material.dispose()
  }
})
