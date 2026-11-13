// The shadow maps' raster and its software half of a session's graph outputs (`GraphRasters`) are
// held by those outputs: asked image after image while the session names them, they are made once,
// whatever the collector ran between — a raster made again holds the image on its compile —;
// outputs an edit gave the session make their own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { gcOf } from '../../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { NO_RASTERS, type GraphRasters } from '../../../../materials/graph/graphRasters.ts'
import { shadowPageLayout } from '../../casters/pageGroup.ts'
import { SUNS_LAYOUT } from '../layout.fixture.ts'
import { vsmRasterPipe, vsmSoftwarePipes } from './renderPipes.ts'

test("a session's shadow raster and software half are made once while it names its outputs; others make their own", async () => {
  const limits = { maxStorageBufferBindingSize: 1 << 27, maxBufferSize: 1 << 27 }
  const { device } = fakeDevice({ limits })
  let modules = 0
  const make = device.createShaderModule.bind(device)
  device.createShaderModule = (descriptor) => (modules++, make(descriptor))
  const pages = shadowPageLayout(device)
  const ask = (held: GraphRasters) => {
    void vsmRasterPipe(device, SUNS_LAYOUT, pages, held)
    void vsmSoftwarePipes(device, SUNS_LAYOUT, held)
  }
  const named: GraphRasters = { ...NO_RASTERS }
  ask(named)
  const first = modules
  assert.ok(first > 0)
  const gc = gcOf()
  for (let turn = 0; turn < 3; turn++) {
    await new Promise((resolve) => setImmediate(resolve))
    gc()
  }
  ask(named)
  assert.equal(modules, first, 'the outputs the session names hold their raster')
  ask({ ...NO_RASTERS })
  assert.equal(modules, 2 * first, 'other outputs, another raster')
})
