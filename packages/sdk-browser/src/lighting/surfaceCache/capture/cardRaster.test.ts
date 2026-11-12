// The cards' capture drawn on the kit's device through the engine's path — the views' table, the
// descent and the cull, the decode, the raster, the export — over a world the engine drew: every
// group the capture makes is checked as a device checks it, so one that names a binding its layout
// lacks is refused here. Defect this test catches: the raster's group of the cards built with the
// camera's final depth (binding 17), which no program of the capture declares — the device of the
// GPU proofs was lost at the first image ("In entries[16], binding index 17 not present in the bind
// group layout").
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { PAGE_SIZE } from '../../../../../sdk-core/src/lighting/surfaceCache/cardResolution.ts'
import type { CapturePage } from '../../../../../sdk-core/src/lighting/surfaceCache/captures.ts'
import type { CardView } from '../../../../../sdk-core/src/lighting/surfaceCache/cardViews.ts'
import { declareSurface } from '../../../geometry/pages/surfaceRecord.ts'
import { world } from '../../../frame/prepare/sharedPages.fixture.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { MODE_DEPTH, MODE_ID, rasterEntry } from '../../../visibility/raster/contract.ts'
import { CAPTURE_FORMATS } from '../layout.ts'
import { cardRasterPipes } from './cardPipes.ts'
import { createCardRaster } from './cardRaster.ts'
import '../../../wasm/sdkWasm.fixture.ts'

/** One page of the capture atlas, drawn whole from the identity's view of placement 0. */
const RECT = { minX: 0, minY: 0, maxX: PAGE_SIZE, maxY: PAGE_SIZE }
const PAGE = {
  card: 0,
  page: 0,
  placement: 0,
  captureRect: RECT,
  atlasRect: RECT,
  uv: [0, 0, 1, 1],
} as unknown as CapturePage
const VIEW: CardView = {
  anchor: [0, 0, 0],
  viewProjection: Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1),
  rect: RECT,
}

/** The capture atlas's textures, of one page, the identifiers holding the view's row past it. */
function targets(device: GPUDevice) {
  const usage = GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING
  const view = (format: GPUTextureFormat, rows = 0) =>
    device.createTexture({ size: [PAGE_SIZE, PAGE_SIZE + rows], format, usage }).createView()
  return {
    side: PAGE_SIZE,
    viewRows: 1,
    ids: view(CAPTURE_FORMATS.ids, 1),
    depth: view(CAPTURE_FORMATS.depth),
    albedo: view(CAPTURE_FORMATS.albedo),
    normal: view(CAPTURE_FORMATS.normal),
    emissive: view(CAPTURE_FORMATS.emissive),
  }
}

/** What the capture reads of the session (`sessionOf`, `cardRaster.ts`) that `rt` lacks. */
const lacking = ({ run, vis, gpu, rootWorlds }: WebgpuPagesRuntime) =>
  Object.entries({
    cut: run.gpuSelection?.cutTables(),
    placements: vis.placementGpu,
    worlds: rootWorlds?.worlds,
    cache: gpu.cache,
    positions: vis.concatPos,
    uvs: vis.concatUv,
    normals: vis.concatNrm,
    textures: vis.textures,
    sampler: vis.mapsSampler,
    records: vis.materialTable.view,
  })
    .filter(([, held]) => !held)
    .map(([name]) => name)

/** The sorted bindings of a group's or a layout's entries. */
const bindingsOf = (entries: Iterable<{ binding: number }>) =>
  [...entries].map(({ binding }) => binding).sort((a, b) => a - b)

test('a card capture draws through the engine’s path, each group binding what its layout holds', async () => {
  // The kit's doubles run the world's kernels; the capture's buffers hold no cluster to replay.
  let capturing = false
  const gpu = fakeDevice({ kernel: () => (capturing ? () => {} : undefined) })
  const opened = await world(gpu, declareSurface({ family: 'standard' }))
  const { rt } = opened
  assert.deepEqual(lacking(rt), [], 'the world holds what a capture reads')
  const raster = createCardRaster(rt, gpu.device, () => [0])
  // Its pipelines compile off the frame: it draws once they all landed.
  for (let tick = 0; tick < 50 && !raster.ready(0); tick++)
    await new Promise((settle) => setTimeout(settle, 0))
  assert.equal(raster.failure, undefined, 'every pipeline of the capture compiles')
  assert.ok(raster.ready(0), 'the placement the cut holds can be drawn')

  capturing = true
  const encoder = gpu.device.createCommandEncoder()
  const image = raster.draw(encoder, targets(gpu.device), [PAGE], [VIEW])
  encoder.finish()
  assert.deepEqual(image?.pages, [0], 'the page is drawn')
  // The raster's group binds the bindings of its layout, the final depth none of them.
  const layout = cardRasterPipes(gpu.device).depth.groups[0]!
  const group = gpu.bindGroups.find((made) => made.layout === layout)
  assert.ok(group, 'the raster’s group is made')
  const held = (layout as unknown as { entries: GPUBindGroupLayoutEntry[] }).entries
  assert.deepEqual(bindingsOf(group.entries), bindingsOf(held))
  // Both phases ran over it, in the raster's pass.
  const rasterPass = gpu.passDescriptors.findIndex(
    (pass) => pass?.label === 'Trillion3D card capture raster',
  )
  assert.deepEqual(
    gpu.dispatches.filter((d) => d.pass === rasterPass).map((d) => d.entryPoint),
    [rasterEntry(MODE_DEPTH), rasterEntry(MODE_ID)],
  )
  raster.dispose()
  await opened.close()
})
