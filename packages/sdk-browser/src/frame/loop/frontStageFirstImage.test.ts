// The front stage the traced reflections' front layer is drawn with is a program the first image
// binds: the preparation asks it and waits for it (`askTraceFrontStage`), so the first image of a
// session holding a transparent is drawn, never held on its compile, and a still second image is
// still — no layers' motion drawn for resources that moved after a held first image. Mutant: the
// ask taken out of the frame's entry, the stage first asked by the trace's readiness after the
// preparation's wait, holds the first image empty.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { installGpuGlobals, layerMotionDraws } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { camera, quadScene } from '../backend/testScenes.fixture.ts'
import { createWebgpuPagesRuntime } from '../backend/runtime.ts'
import { webgpuPagesEngine } from '../backend/pages.ts'

test('the first image of a session holding a transparent is drawn with its front stage, never held on it', async () => {
  installGpuGlobals()
  const fixture = quadScene(),
    { device, draws } = fakeDevice(BACKEND)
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
    assert.equal(pipelinesCompiling(rt.gpu.device), false, 'the preparation waited for them all')
    backend.render(camera())
    assert.equal(backend.metrics().imagesHeldEmpty, 0, 'the first image is drawn')
    await backend.flush()
    draws.length = 0
    backend.render(camera())
    assert.equal(layerMotionDraws(draws).length, 0, 'the still second image draws no motion')
    assert.equal(backend.metrics().transparentDrawCalls, 1, 'one draw of the transparent')
  } finally {
    await backend.dispose()
    fixture.geometry.dispose()
    fixture.material.dispose()
  }
})
