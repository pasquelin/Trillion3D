// What the probe cache holds of a view — its group, the identity of the grids it named, its
// stage — is forgotten by the traced reflections module's stop (`releaseProbeCacheStage`, from
// `releaseReflections`), which retires those grids: none is kept naming them, and the next image
// that reads the cache makes all again. Its kernels are swapped in (`programSwapped`): started after
// the session's first image, no frame waits for them, a page's read does, and their landing draws the
// view again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
  type LandingGate,
} from '../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { probeCacheKernels } from './kernels.ts'
import { probeCacheStage, releaseProbeCacheStage } from './stage.ts'

installGpuGlobals()

const NO_GATE: LandingGate = { resourcesChanged() {} }

/** A view that reads the probe cache on `device`, its landings told `gate`: the stage's arguments. */
function cacheView(device: GPUDevice, gate = NO_GATE) {
  const light = WORD_LIGHT_FORMAT
  const rt = {
    bounce: {
      probes: { cache: { views: { light, final: {}, raw: {}, sky: {} } }, uniform: {}, table: {} },
    },
    gpu: { viewProbes: { indirect: true, resources: { params: {} } } },
    run: { gate },
  } as unknown as WebgpuPagesRuntime
  const trace = {}
  const reflection = { device, grids: { rays: {}, tracing: {}, fresh: {} }, trace } as never
  const inputs = {
    flags: {},
    normals: {},
    lobes: {},
    lights: {},
    blue: {},
    fog: { cubemap: {}, sampler: {} },
  } as never
  const settings = { probeCache: true, enabled: true } as never
  return { trace, stage: () => probeCacheStage(rt, reflection, inputs, settings) }
}

test("the module's stop forgets the probe cache's group and stage of the view; the next image makes them again", async () => {
  const { device, land, bindGroups } = gatedDevice()
  const kernels = probeCacheKernels(device, WORD_LIGHT_FORMAT)
  for (let tries = 0; tries < 5 && !kernels.programs.ready; tries++) await land()
  assert.equal(kernels.programs.ready, true, 'the kernels landed')
  const { trace, stage: drawn } = cacheView(device)
  const stage = drawn()
  assert.ok(stage)
  const made = bindGroups.length
  assert.equal(drawn(), stage, 'kept image after image')
  assert.equal(bindGroups.length, made, 'its group kept')
  releaseProbeCacheStage(trace)
  const again = drawn()
  assert.notEqual(again, stage, 'forgotten by the stop: made again')
  assert.equal(bindGroups.length, made + 1, 'its group made again')
})

test("the probe cache's kernels, compiling after the first image, hold no frame: a page's read waits for them and their landing draws the view again", async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const told: number[] = []
  const { stage } = cacheView(device, { resourcesChanged: (cause) => void told.push(cause) })
  assert.equal(stage(), undefined, 'compiling: the image drawn without the cache')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  assert.ok(swapsSettled(device), "a page's read waits for them")
  for (let tries = 0; tries < 5 && told.length === 0; tries++) await land()
  assert.deepEqual(told, [CAUSE.programLanded], 'their landing draws the view again, once')
  assert.ok(stage(), 'landed: the image reads the cache')
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
})
