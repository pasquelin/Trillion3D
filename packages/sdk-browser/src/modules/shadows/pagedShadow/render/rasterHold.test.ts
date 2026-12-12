// The shadow maps' raster and its software half of a session's graph outputs (`GraphRasters`) are
// held by those outputs: asked image after image while the session names them, they are made once,
// whatever the collector ran between — a raster made again holds the image on its compile —;
// outputs an edit gave the session make their own, and sessions of no output share the device's.
import '../../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { gcOf } from '../../../../../../sdk-core/src/runtime/collect.fixture.ts'
import {
  graphRastersOf,
  NO_RASTERS,
  type GraphRasters,
} from '../../../../materials/graph/graphRasters.ts'
import { shadowPageLayout } from '../../../../lighting/shadows/casters/pageGroup.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import { pagedShadowRasterPipe, pagedShadowSoftwarePipes } from './renderPipes.ts'
import { cutOut } from '../../../../frame/loop/framePipelines.fixture.ts'
import { turns } from '../../../../../../../tests/kit/turns.ts'

/** The outputs of a session whose one surface is cut in stripes by its graph. */
const cutOutputs = () => graphRastersOf([{ graph: cutOut(4) }])

test("a session's shadow raster and software half are made once while it names its outputs; others make their own, none share the device's", async () => {
  const limits = { maxStorageBufferBindingSize: 1 << 27, maxBufferSize: 1 << 27 }
  const { device } = fakeDevice({ limits })
  let modules = 0
  const make = device.createShaderModule.bind(device)
  device.createShaderModule = (descriptor) => (modules++, make(descriptor))
  const pages = shadowPageLayout(device)
  /** The modules asking `held`'s raster and software half made. */
  const ask = (held: GraphRasters) => {
    const before = modules
    void pagedShadowRasterPipe(device, SUNS_LAYOUT, pages, held)
    void pagedShadowSoftwarePipes(device, SUNS_LAYOUT, held)
    return modules - before
  }
  const named = cutOutputs()
  assert.ok(named.pixelPrograms.length > 0)
  assert.ok(ask(named) > 0)
  const gc = gcOf()
  for (let turn = 0; turn < 3; turn++) {
    await turns(1)
    gc()
  }
  assert.equal(ask(named), 0, 'the outputs the session names hold their raster')
  assert.ok(ask(cutOutputs()) > 0, 'other outputs, another raster')
  ask({ ...NO_RASTERS })
  assert.equal(ask({ ...NO_RASTERS }), 0, 'sessions of no output share the raster')
})
