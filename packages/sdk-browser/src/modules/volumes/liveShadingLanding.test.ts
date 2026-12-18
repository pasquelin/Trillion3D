// A volume's pipelines are asked off the frame and land later: each that lands while the scene's
// part stands is written into its program and draws the image again; one that lands once that part
// was dropped — the module stopped, the device replaced — is written nowhere and draws nothing.
// They are compiled the engine's one way (`landedInto`): followed in the compile ledger, a refusal
// said there and as the volumes' own.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { compiled as volumeGraph } from '../../gpu/core/engineShaders.densityVolumes.fixture.ts'
import {
  composeOf,
  landedInto,
  programOf,
  type SceneState,
  type State,
} from './liveShadingState.ts'
import type { PreparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { pipelinesSettled, takeRefusals } from '../../lighting/deferred/compileLedger.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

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

/** A device whose pipelines land when the test says (`landAll`) — or are refused for good where
 *  `refused` says so (a creation the device cannot start) —, a runtime counting the images its
 *  landings ask and the volumes' refusals it hears, and a view's state over a scene's part of its own. */
function landingWorld(refused = false) {
  const landings: ((pipeline: object) => void)[] = []
  const later = () =>
    refused
      ? Promise.reject(new TypeError('not supported'))
      : new Promise((resolve) => landings.push(resolve))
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
  const failures: string[] = []
  const rt = {
    run: { gate: { resourcesChanged: () => void images++ } },
    diag: { diagnosticFailure: (code: string) => void failures.push(code) },
  } as unknown as WebgpuPagesRuntime
  const scene = { programs: new WeakMap(), closed: false } as unknown as SceneState
  const held = { scene } as unknown as State
  const program = programOf(held, rt, device, volumeGraph, 'rgba16float', false)
  const compose = composeOf(held, rt, device, 'rgba16float')
  const settle = () => turns(1)
  const landAll = () => {
    for (const land of landings) land({})
    return settle()
  }
  return {
    device,
    scene,
    program,
    compose,
    landAll,
    settle,
    failures,
    landings: landings.length,
    images: () => images,
  }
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

test('the pipelines are followed in the compile ledger until they land', async () => {
  const world = landingWorld()
  assert.ok(pipelinesSettled(world.device), 'their compiles in flight in the ledger')
  await world.landAll()
  assert.equal(pipelinesSettled(world.device), undefined, 'none left once they landed')
})

test('a pipeline refused for good is said once as the volumes’ and by the ledger, written nowhere', async () => {
  const world = landingWorld(true)
  await world.settle()
  const refused = takeRefusals(world.device) ?? []
  assert.ok(refused.includes('Trillion3D density volume cache'), 'the kernel named by the ledger')
  assert.ok(refused.includes('Trillion3D density volume compose'), 'the composition too')
  assert.equal(world.failures.length, refused.length, 'each said once as the volumes’ own')
  assert.ok(world.failures.every((code) => code === 'density-volume-program-failed'))
  assert.equal(world.images(), 0, 'no image drawn for them')
  assert.deepEqual([world.program.cache, world.compose.pipeline], [undefined, undefined])
})

test('a refusal that may pass heard once the scene was dropped asks no further compile', async () => {
  let asks = 0
  let refuse!: (error: unknown) => void
  // A stage refused in a way that may pass: never `unavailable`, each `prepare` an ask.
  const stage = {
    unavailable: false,
    prepare: () => {
      asks++
      return new Promise<void>((_, reject) => (refuse = reject))
    },
    get: () => undefined,
  } as unknown as PreparedPipeline<object>
  const failures: string[] = []
  const rt = {
    diag: { diagnosticFailure: (code: string) => void failures.push(code) },
  } as unknown as WebgpuPagesRuntime
  const scene = { closed: false }
  landedInto(rt, scene, stage, () => assert.fail('written for a dropped scene'))
  scene.closed = true
  refuse(new DOMException('memory short'))
  await turns(1)
  assert.equal(asks, 1, 'no retry kept for the dropped scene')
  assert.deepEqual(failures, ['density-volume-program-failed'], 'the refusal still said')
})
