// The edge from which the shadow views hand a caster's cluster to the hardware raster
// (`VsmRenderScene.hardwareEdge`, which every view pass's parameters carry: `renderParams.test.ts`),
// read off the settings by the scene of the frame (`vsmRasterScene`): `hardwareRasterEdgePixels` held
// to the widest box the software raster's triangle setup keeps, 64 pixels, as the camera's rule
// holds it (`softwareEdgePixels`); none while the software raster or the virtual shadows are off.
// Defect this test catches: the shadow views reading the setting as written, so that a setting
// above 64 sends clusters of wider triangles to a raster that draws none of their pixels past the
// 64th.
import test from 'node:test'
import assert from 'node:assert/strict'
import { vsmRasterScene } from './vsmRasterScene.ts'
import { createEngineCamera } from '../../../../camera/engineCamera.ts'
import { NO_RASTERS } from '../../../../materials/graph/graphRasters.ts'
import { MAX_SPAN } from '../../../../visibility/raster/contract.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { EngineVsm } from './engineVsm.ts'

type Casters = Parameters<typeof vsmRasterScene>[3]

const view = {} as GPUTextureView
/** The casters of a frame: only what the scene reads of them. */
const casters = {
  cut: { previous: view, drawDistances: false, holdFilter: () => undefined },
  tables: { pages: 1, views: { nodes: view, frames: view, worlds: view, tree: view }, cold: view },
  feed: {},
  rows: 1,
  candidates: 1,
  room: 1,
  records: 1,
} as unknown as Casters

/** The scene's edge under the settings `context`. */
const edgeOf = (context: Record<string, unknown>) => {
  const rt = {
    context,
    vis: { rasters: NO_RASTERS },
    run: { gate: { pixelError: 1 }, selectionUniforms: {} },
    services: { residency: { qualityScale: 1 } },
  } as unknown as WebgpuPagesRuntime
  const plan = { tiers: [] } as unknown as NonNullable<EngineVsm['plan']>
  return vsmRasterScene(rt, createEngineCamera(), plan, casters, undefined).hardwareEdge
}

test('the shadow views hand a cluster to the hardware raster at the camera’s edge, held to 64 pixels', () => {
  const widest = MAX_SPAN + 1
  assert.equal(widest, 64)
  assert.equal(edgeOf({}), 32, 'the default')
  for (const pixels of [1, 32, 63.5, 64])
    assert.equal(edgeOf({ hardwareRasterEdgePixels: pixels }), pixels)
  for (const pixels of [65, 100, 4096])
    assert.equal(edgeOf({ hardwareRasterEdgePixels: pixels }), widest, `${pixels} draws as 64`)
  // No software raster in the maps' views: every cluster the hardware's.
  assert.equal(edgeOf({ hardwareRasterEdgePixels: 100, softwareRaster: false }), 0)
  assert.equal(edgeOf({ hardwareRasterEdgePixels: 100, shadowVirtualEnable: false }), 0)
})
