// The imprints' capture drawn on the kit's device through the engine's path — the views' table, the
// descent and the cull, the decode, the raster, the export — over a world the engine drew: every
// group the capture makes is checked as a device checks it, so one that names a binding its layout
// lacks is refused here. Defect this test catches: the raster's group of the imprints built with the
// camera's final depth (binding 17), which no program of the capture declares — the device of the
// GPU proofs was lost at the first image ("In entries[16], binding index 17 not present in the bind
// group layout"). Over captures in a row, each descent block is the main view's with the capture's
// own caps, its queue the one its flags' shape holds, and the bytes counted hold the descent's room
// of nodes whatever the counts before: a shape or a block written from what another capture or
// count left fails here. The groups the last capture made bind each the resource its pass named for
// that binding, the entries made of the names alone (`bound`).
import { setTimeout as pause } from 'node:timers/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { PAGE_SIZE } from '../../../../../sdk-core/src/lighting/surfaceAtlas/imprintResolution.ts'
import type { CapturePage } from '../../../../../sdk-core/src/lighting/surfaceAtlas/captures.ts'
import type { ImprintView } from '../../../../../sdk-core/src/lighting/surfaceAtlas/imprintViews.ts'
import { declareSurface } from '../../../geometry/pages/surfaceRecord.ts'
import { openWorld, world } from '../../../frame/prepare/sharedPages.fixture.ts'
import {
  firstImageShown,
  pipelinesCompiling,
  pipelinesSettled,
  swapsSettled,
} from '../../deferred/compileLedger.ts'
import { createGpuDecode } from '../../../visibility/decode/decode.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { MODE_DEPTH, MODE_ID, rasterEntry } from '../../../visibility/raster/contract.ts'
import { CAPTURE_FORMATS } from '../layout.ts'
import { imprintDescentPipes, imprintEndPipes, imprintRasterPipes } from './imprintPipes.ts'
import { DAG_BINDING } from '../../../geometry/dag/shader/bindings.ts'
import { imprintRasterBytes, createImprintRaster } from './imprintRaster.ts'
import { IMPRINT_DESCENT_SHAPE } from './imprintDescentWgsl.ts'
import { entryWords } from '../../../geometry/dag/shader/descentShape.ts'
import { flagShapeWords, VIEWS_NODE_ROOM } from '../../../geometry/dag/flagSections.ts'
import { viewWord } from '../../../geometry/dag/viewLayout.ts'
import {
  writtenBytes,
  type FakeWrite,
  layoutEntriesOf,
} from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { stepUntil } from '../../../../../../tests/kit/turns.ts'
import '../../../wasm/sdkWasm.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../../../math/src/matrix/matrix4.ts'

/** One page of the capture atlas, drawn whole from the identity's view of placement 0. */
const RECT = { minX: 0, minY: 0, maxX: PAGE_SIZE, maxY: PAGE_SIZE }
const PAGE = {
  imprint: 0,
  page: 0,
  placement: 0,
  captureRect: RECT,
  atlasRect: RECT,
  uv: [0, 0, 1, 1],
} as unknown as CapturePage
const VIEW: ImprintView = {
  anchor: [0, 0, 0],
  viewProjection: Float64Array.from(IDENTITY_MATRIX4),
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

/** What the capture reads of the session (`sessionOf`, `imprintRaster.ts`) that `rt` lacks. */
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

test('an imprint capture draws through the engine’s path, each group binding what its layout holds', async (t) => {
  // The kit's doubles run the world's kernels; the capture's buffers hold no cluster to replay.
  let capturing = false
  const gpu = fakeDevice({ kernel: () => (capturing ? () => {} : undefined) })
  const opened = await world(gpu, declareSurface({ family: 'standard' }))
  const { rt } = opened
  assert.deepEqual(lacking(rt), [], 'the world holds what a capture reads')
  const raster = createImprintRaster(rt, gpu.device, () => [0])
  // Its pipelines compile off the frame: it draws once they all landed.
  await stepUntil(() => raster.ready(0), 50, pause, 0)
  assert.equal(raster.failure, undefined, 'every pipeline of the capture compiles')
  assert.ok(raster.ready(0), 'the placement the cut holds can be drawn')
  // Compiled, its readiness reads its pipes no more, nor lists them (the list is made only to read
  // them): three frames asked, the raster's depth pipe, one of the list, never read.
  const depth = t.mock.getter(imprintRasterPipes(gpu.device).depth.prepared, 'ready')
  for (let frame = 0; frame < 3; frame++) raster.ready(0)
  const read = depth.mock.callCount()
  depth.mock.restore()
  assert.equal(read, 0, 'no pipe read, no list made, once all are compiled')

  capturing = true
  const encoder = gpu.device.createCommandEncoder()
  const image = raster.draw(encoder, targets(gpu.device), [PAGE], [VIEW])
  encoder.finish()
  assert.deepEqual(image?.pages, [0], 'the page is drawn')
  // The raster's group binds the bindings of its layout, the final depth none of them.
  const layout = imprintRasterPipes(gpu.device).depth.groups[0]!
  const group = gpu.bindGroups.find((made) => made.layout === layout)
  assert.ok(group, 'the raster’s group is made')
  const held = layoutEntriesOf(layout)
  assert.deepEqual(bindingsOf(group.entries), bindingsOf(held))
  // Both phases ran over it, in the raster's pass.
  const rasterPass = gpu.passDescriptors.findIndex(
    (pass) => pass?.label === 'Trillion3D imprint capture raster',
  )
  assert.deepEqual(
    gpu.dispatches.filter((d) => d.pass === rasterPass).map((d) => d.entryPoint),
    [rasterEntry(MODE_DEPTH), rasterEntry(MODE_ID)],
  )
  // Three captures more: each descent block is the main view's, with this capture's caps.
  let last = targets(gpu.device)
  for (let frame = 0; frame < 3; frame++) {
    const next = gpu.device.createCommandEncoder()
    raster.draw(next, (last = targets(gpu.device)), [PAGE], [VIEW])
    next.finish()
  }
  const main = rt.run.gpuSelection!.cutTables()!.descent.block
  const blocks = descentBlocks(gpu.writes)
  assert.equal(blocks.length, 4, 'a block a capture')
  for (const block of blocks) assertCaptureBlock(block, main)
  assertGroupsName(gpu, rt.run.gpuSelection!, last)
  raster.dispose()
  await opened.close()
})

/** What the last group made over `layout` binds, by binding: a buffer's binding by its buffer. */
function lastGroup(gpu: ReturnType<typeof fakeDevice>, layout: GPUBindGroupLayout) {
  const made = gpu.bindGroups.filter((group) => group.layout === layout).at(-1)
  assert.ok(made, 'the group is made')
  const named = (resource: GPUBindingResource): unknown =>
    'buffer' in resource ? resource.buffer : resource
  return new Map([...made.entries].map(({ binding, resource }) => [binding, named(resource)]))
}

/** The capture's groups bind, each binding, the resource its pass names for it: the cut's tables
 *  and the session's for the descent, the last capture's targets `last` for the clears and the
 *  export, one views' table for all three — a binding given another's resource fails here. */
function assertGroupsName(
  gpu: ReturnType<typeof fakeDevice>,
  cut: NonNullable<WebgpuPagesRuntime['run']['gpuSelection']>,
  last: ReturnType<typeof targets>,
) {
  const tables = cut.cutTables()!
  const descent = lastGroup(gpu, imprintDescentPipes(gpu.device).prepare.groups[0]!)
  const { nodes, worlds, frames, tree } = tables.views
  const B = DAG_BINDING
  const expected = [
    [B.clusters, tables.clusters],
    [B.nodes, nodes],
    [B.worlds, worlds],
    [B.frames, frames],
    [B.cold, tables.cold],
    [B.tree, tree],
    [B.previous, cut.previous],
    [B.info, cut.info],
  ] as const
  for (const [binding, resource] of expected)
    assert.equal(descent.get(binding), resource, `the descent's binding ${binding}`)
  const end = imprintEndPipes(gpu.device)
  const ids = lastGroup(gpu, end.clearIds.groups[0]!),
    surfaces = lastGroup(gpu, end.clearSurfaces.groups[0]!),
    exported = lastGroup(gpu, end.exportIds.groups[0]!)
  assert.ok(ids.get(2) === last.ids && ids.get(3) === last.depth, 'the clear of identifiers')
  assert.ok(
    surfaces.get(2) === last.albedo &&
      surfaces.get(3) === last.normal &&
      surfaces.get(4) === last.emissive,
    'the clear of surfaces',
  )
  assert.ok(exported.get(2) === last.ids && exported.get(3) === last.depth, 'the export')
  const table = exported.get(1)
  assert.ok(table && ids.get(1) === table && surfaces.get(1) === table, 'one views’ table')
}

/** The words of a capture's descent block that are its own, not the main view's. */
const CAPTURE_WORDS = [
  'listCap',
  'queueCap',
  'candCap',
  'nodeBudget',
  'occlusion',
  'cullOff',
  'filterBase',
  'treeTop',
  'alwaysCount',
  'worldCount',
] as const

/** The words of the capture descent's uniform blocks `writes` sent, in order. */
const descentBlocks = (writes: readonly FakeWrite[]) =>
  writes
    .filter(({ buffer }) => buffer.label === 'Trillion3D imprint capture descent uniform')
    .map((write) => {
      const bytes = writtenBytes(write)
      return new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
    })

/** A capture's descent block: the main view's `main` but for the capture's own words, its queue the
 *  one its views (one row) and node budget take. */
function assertCaptureBlock(block: Uint32Array, main: Uint32Array) {
  const W = viewWord
  const own = new Set(CAPTURE_WORDS.map((name) => W(name)))
  for (let k = 0; k < block.length; k++) if (!own.has(k)) assert.equal(block[k], main[k], `${k}`)
  const nodeBudget = block[W('nodeBudget')]!
  assert.ok(nodeBudget >= 1 && block[W('candCap')]! >= 1, 'caps of one at least')
  assert.equal(block[W('queueCap')], entryWords(IMPRINT_DESCENT_SHAPE) * (1 + nodeBudget))
}

test('an imprint capture made before the session’s first image holds no image on its pipes: started, a page’s read waits for them (#1677)', async () => {
  const gpu = fakeDevice()
  const opened = openWorld(gpu, declareSurface({ family: 'standard' }))
  await opened.backend.prepare()
  // The cut's decode, the session's draw path, which a session's prepare compiles with the passes beside its cut
  // (`askVisibleStages`) and the capture binds too: compiled, as the first image finds it.
  createGpuDecode(gpu.device)
  await pipelinesSettled(gpu.device, true)
  assert.equal(firstImageShown(gpu.device), false, 'prepared, no image shown yet')
  const raster = createImprintRaster(opened.rt, gpu.device, () => [0])
  assert.equal(raster.ready(0), false, 'its pipes compile')
  assert.equal(pipelinesCompiling(gpu.device), false, 'no image waits for them')
  assert.ok(swapsSettled(gpu.device), 'a page’s read waits for them')
  await stepUntil(() => raster.ready(0), 50, pause, 0)
  assert.equal(raster.failure, undefined, 'every pipeline of the capture compiles')
  await opened.close()
})

test('the bytes a capture holds count its descent’s room of nodes, alike in any order', () => {
  const room = (views: number) =>
    4 *
    flagShapeWords({
      queueWords: entryWords(IMPRINT_DESCENT_SHAPE) * (views + VIEWS_NODE_ROOM),
      candCap: 0,
      nodeBudget: VIEWS_NODE_ROOM,
    })
  const counts = [1, 4, 16]
  const first = counts.map((views) => imprintRasterBytes(64, views))
  counts.forEach((views, k) =>
    assert.ok(first[k]! > room(views), `${views} views: the room counted`),
  )
  assert.deepEqual(
    [...counts].reverse().map((views) => imprintRasterBytes(64, views)),
    [...first].reverse(),
    'each count read alike after another',
  )
})
