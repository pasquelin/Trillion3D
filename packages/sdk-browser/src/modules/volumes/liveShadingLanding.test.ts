// A volume's pipelines are asked off the frame and land later: each that lands while the scene's
// part stands is written into its program and draws the image again; one that lands once that part
// was dropped — the module stopped, the device replaced — is written nowhere and draws nothing.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { compiled as volumeGraph } from '../../gpu/core/engineShaders.heterogeneousVolumes.fixture.ts'
import { composeOf, programOf, type SceneState, type State } from './liveShadingState.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'

// The layouts and the composition read the stage, usage and colour-write words a page gets from
// the browser.
installGpuGlobals()
;(globalThis as { GPUColorWrite?: object }).GPUColorWrite ??= {
  RED: 1,
  GREEN: 2,
  BLUE: 4,
  ALPHA: 8,
  ALL: 15,
}

/** A device whose pipelines land when the test says (`landAll`), a runtime counting the images its
 *  landings ask, and a view's state over a scene's part of its own. */
function landingWorld() {
  const landings: ((pipeline: object) => void)[] = []
  const later = () => new Promise((resolve) => landings.push(resolve))
  const device = {
    // Room for the graph's two sparse volumes beside the march's own textures (`sparseAllowed`):
    // under it, the program is made with no pipeline at all, and nothing would land.
    limits: { maxSampledTexturesPerShaderStage: 32 },
    createBindGroupLayout: () => ({}),
    createShaderModule: () => ({}),
    createPipelineLayout: () => ({}),
    createComputePipelineAsync: later,
    createRenderPipelineAsync: later,
  } as unknown as GPUDevice
  let images = 0
  const rt = {
    run: { gate: { resourcesChanged: () => void images++ } },
    diag: { diagnosticFailure() {} },
  } as unknown as WebgpuPagesRuntime
  const scene = { programs: new WeakMap(), closed: false } as unknown as SceneState
  const held = { scene } as unknown as State
  const program = programOf(held, rt, device, volumeGraph, 'rgba16float', false)
  const compose = composeOf(held, rt, device, 'rgba16float')
  const landAll = async () => {
    for (const land of landings) land({})
    await new Promise<void>((done) => setImmediate(done))
  }
  return { scene, program, compose, landAll, landings: landings.length, images: () => images }
}

test('pipelines landing while the scene stands are written and draw the image again', async () => {
  const world = landingWorld()
  await world.landAll()
  assert.ok(world.landings > 0)
  assert.equal(world.images(), world.landings)
  assert.ok(world.program.cache && world.compose.pipeline, 'written into their program')
})

test('pipelines landing once the scene was dropped are written nowhere and draw nothing', async () => {
  const world = landingWorld()
  world.scene.closed = true
  await world.landAll()
  assert.equal(world.images(), 0, 'no image drawn for them')
  assert.deepEqual([world.program.cache, world.compose.pipeline], [undefined, undefined])
})
