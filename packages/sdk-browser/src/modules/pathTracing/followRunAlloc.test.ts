// An image of the path tracer that continues its run (`followRun`): its settings, size, scene, lights, camera, sky and exposure written
// in place over the view's own inputs and compared with the run's copies field by field — an image makes nothing, measured as the
// optimiser compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first). It spread the camera's
// 32 numbers, joined the sky's uniform and the 37 settings that restart into strings and made the inputs at each image.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { PATH_TRACING_RULES } from '../../../../sdk-core/src/contracts/pathTracingOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { NO_SCENE_MASKS } from '../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { stateOn } from './frameState.ts'
import { followRun, type SettledImage } from './frameRun.ts'

test('an image that continues its run creates nothing', () => {
  const rt = {
    context: { pathTracing: true },
    gpu: { viewKey: {} },
    lights: { store: { epoch: 1, atmosphereVersion: 3 } },
    run: { gate: { revisions: { scene: 1 } } },
  } as unknown as WebgpuPagesRuntime
  const device = {} as GPUDevice
  const state = stateOn(rt, device)
  const cam = {
    world: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.5, 1.5, 2.5, 1]),
    projection: new Float64Array([1.2, 0, 0, 0, 0, 1.6, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0]),
  } as unknown as EngineCamera
  const settled = {
    state,
    settings: resolveSettings(PATH_TRACING_RULES, { pathTracing: true }),
    size: [640, 480],
    air: true,
    sky: false,
    clouds: undefined,
    rays: { sceneTrace: { cutoutRevision: () => 0, poseRevision: () => 0, stirRevision: () => 0 } },
  } as unknown as SettledImage
  const image = () => followRun(rt, cam, settled, NO_SCENE_MASKS)
  image()
  const run = state.run
  image()
  assert.equal(state.run, run, 'the run goes on')
  const bytes = grown(image, [image, followRun]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
  assert.equal(state.run, run)
})
