// A session's visibility raster holds its pipelines in the device's cache while the session draws
// with it (`VisRaster`): a session closed while its raster compiles keeps none — the raster that
// lands after its close is let go, and the device compiles them again for the next session.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { deviceOwner } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { claimGpuDevice } from '../../gpu/core/deviceOwners.ts'
import { graphRastersOf } from '../../materials/graph/graphRasters.ts'
import { createWebgpuVisibilityShaders } from '../../visibility/passes/shaders.ts'
import type { VisRaster } from '../../visibility/passes/pipelines.ts'
import { prepareRasterPipelines } from './visibilitySteps.ts'

/** A session's runtime as the raster's step reads it, ended by `signal`. */
const session = (signal: AbortSignal) => ({
  vis: { rasters: graphRastersOf([]), raster: undefined as VisRaster | undefined },
  setup: {},
  signal,
})

test("a session closed while its raster compiles keeps none of its pipelines: the device's cache lets them go", async () => {
  const { device } = fakeDevice()
  let compiles = 0
  const [made, madeLater] = [device.createRenderPipeline, device.createRenderPipelineAsync]
  device.createRenderPipeline = (d) => (compiles++, made.call(device, d))
  if (madeLater) device.createRenderPipelineAsync = (d) => (compiles++, madeLater.call(device, d))
  const own = claimGpuDevice(device, deviceOwner()).device
  const shaders = await createWebgpuVisibilityShaders(own, 7)
  const ending = new AbortController()
  const closed = session(ending.signal)
  const preparing = prepareRasterPipelines(closed as never, own, shaders, undefined, false)
  // Closed while it compiles: its close has nothing of the raster to let go yet.
  ending.abort()
  await preparing.catch(() => {})
  assert.equal(closed.vis.raster, undefined, 'the closed session keeps no raster')
  const once = compiles
  assert.ok(once > 0)
  await prepareRasterPipelines(
    session(new AbortController().signal) as never,
    own,
    shaders,
    undefined,
    false,
  )
  assert.equal(compiles, 2 * once, 'compiled again for the next session: nothing kept them')
})
