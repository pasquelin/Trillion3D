// A diagnostic view written as the one the engine shows — an editor's view menu applying its mode
// again — keeps the temporal history and the held image: nothing rebuilt, nothing drawn. Another
// view drops the history and moves the scene once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { quadScene } from './testScenes.fixture.ts'
import { createWebgpuPagesRuntime } from './runtime.ts'
import { webgpuPagesEngine } from './pages.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import type { EngineContext } from '../../session/engine/types.ts'

test('a diagnostic view written as the one shown keeps its history and its held image; another moves the scene once', () => {
  installGpuGlobals()
  const gpu = fakeDevice({ ...BACKEND })
  const context = {
    textureCaches: createTextureCaches(createPageCache()),
    maxResidentPages: 2,
    viewport: [32, 32],
    ...quadScene(),
    gpuDevice: gpu.device,
  } as EngineContext
  const rt = createWebgpuPagesRuntime(context)
  const engine = webgpuPagesEngine(context, rt)
  // A history accumulated over some images.
  const frame = { hasHistory: true, sample: 5, accumulated: 5, ring: { accumulated: 5, last: 3 } }
  Object.assign(rt.gpu, { temporal: { frame } })
  const { revisions } = rt.run.gate
  const scene = revisions.scene
  engine.setDiagnostic('beauty')
  assert.equal(revisions.scene, scene, 'the view shown: nothing rebuilt, the held image stands')
  assert.equal(frame.hasHistory, true, 'the view shown: its history kept')
  engine.setDiagnostic('clusters')
  assert.notEqual(revisions.scene, scene, 'another view: the scene is rebuilt')
  assert.equal(frame.hasHistory, false, 'another view: the history of the one before dropped')
  const moved = revisions.scene
  frame.hasHistory = true
  engine.setDiagnostic('clusters')
  assert.equal(revisions.scene, moved, 'written again as it is: nothing rebuilt')
  assert.equal(frame.hasHistory, true, 'written again as it is: its history kept')
})
