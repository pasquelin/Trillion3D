// What the probe cache holds of a view — its group, the identity of the grids it named, its
// stage — is forgotten by the traced reflections module's stop (`releaseProbeCacheStage`, from
// `releaseReflections`), which retires those grids: none is kept naming them, and the next image
// that reads the cache makes all again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { probeCacheKernels } from './kernels.ts'
import { probeCacheStage, releaseProbeCacheStage } from './stage.ts'

installGpuGlobals()

test("the module's stop forgets the probe cache's group and stage of the view; the next image makes them again", async () => {
  const { device, land, bindGroups } = gatedDevice()
  const light = WORD_LIGHT_FORMAT
  const kernels = probeCacheKernels(device, light)
  for (let tries = 0; tries < 5 && !kernels.ready; tries++) await land()
  assert.equal(kernels.ready, true, 'the kernels landed')
  const rt = {
    bounce: {
      probes: { cache: { views: { light, final: {}, raw: {}, sky: {} } }, uniform: {}, table: {} },
    },
    gpu: { viewProbes: { indirect: true, resources: { params: {} } } },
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
  const stage = probeCacheStage(rt, reflection, inputs, settings)
  assert.ok(stage)
  const made = bindGroups.length
  assert.equal(
    probeCacheStage(rt, reflection, inputs, settings),
    stage,
    'kept image after image',
  )
  assert.equal(bindGroups.length, made, 'its group kept')
  releaseProbeCacheStage(trace)
  const again = probeCacheStage(rt, reflection, inputs, settings)
  assert.notEqual(again, stage, 'forgotten by the stop: made again')
  assert.equal(bindGroups.length, made + 1, 'its group made again')
})
