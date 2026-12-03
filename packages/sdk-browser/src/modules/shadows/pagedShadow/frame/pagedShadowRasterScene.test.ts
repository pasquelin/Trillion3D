// The scene of a frame of the shadow raster (`pagedShadowRasterScene`), held by its set and written again at
// each frame (`pagedShadowRasterHeld`): the same scene, descent, descent's tables, camera, world, decode and
// draw distances from frame to frame, each field the frame's — the cut's new reading, the camera,
// the settings —, the diagnostic variant's descent a copy without the tree, the cut's reading left
// whole. Its edge (`PagedShadowRenderScene.hardwareEdge`, which every view pass's parameters carry:
// `renderParams.test.ts`) is `hardwareRasterEdgePixels` held to the widest box the software raster's
// triangle setup keeps, 64 pixels, as the camera's rule holds it (`softwareEdgePixels`); none while
// the software raster or the paged shadows are off. The descent's peak actions are the set's,
// made once: the redraw invalidates its cache and says the cause, the overflow is said as a list's.
// Defect this test catches: a scene, an object in it or a peak action made anew each frame, a field
// left from the frame before, the variant writing into the cut's reading, or the shadow views
// reading the edge as written (a setting above 64 sends clusters of wider triangles to a raster
// that draws none of their pixels past the 64th).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  pagedShadowRasterHeld,
  pagedShadowRasterScene,
  type PagedShadowRasterCasters,
} from './pagedShadowRasterScene.ts'
import { resolveSettingsStamped } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import {
  SHADOW_RULES,
  type ShadowValues,
} from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { createEngineCamera, type EngineCamera } from '../../../../camera/engineCamera.ts'
import { NO_RASTERS } from '../../../../materials/graph/graphRasters.ts'
import { MAX_SPAN } from '../../../../visibility/raster/contract.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { CutTables } from '../../../../geometry/dag/cut/cutReaders.ts'
import type { PagedShadowRenderScene } from '../render/renderPass.ts'
import type { EnginePagedShadow } from './enginePagedShadow.ts'
import { CAUSE } from '../../../../diagnostic/why/names.ts'
import type { ListOverflow } from '../../../../geometry/dag/lists/listFeedback.ts'

const view = () => ({}) as GPUTextureView
const PLAN = { tiers: [] } as unknown as NonNullable<EnginePagedShadow['plan']>

/** A reading of the cut's tables: only what the scene reads of it. */
const tablesOf = () =>
  ({
    pages: 1,
    views: { nodes: view(), frames: view(), worlds: view(), tree: view() },
    cold: view(),
    clusters: view(),
    descent: { tree: { cells: 1, groups: 4 }, listCap: 1 },
  }) as unknown as CutTables

/** The casters of a frame over `tables`: only what the scene reads of them. */
const castersOf = (tables: CutTables, drawDistances = false) =>
  ({
    cut: {
      ...{ previous: view(), poses: { kept: { marks: [], count: 0 } } },
      ...{ drawDistances, holdFilter: () => undefined },
    },
    tables,
    feed: {},
    rows: 1,
    candidates: 1,
    room: 1,
    records: 1,
  }) as unknown as PagedShadowRasterCasters

/** A runtime of the settings `context`. */
const runtimeOf = (context: Record<string, unknown>) =>
  ({
    context,
    gpu: {},
    vis: { rasters: NO_RASTERS },
    run: { gate: { pixelError: 1 }, selectionUniforms: {} },
    services: { residency: { qualityScale: 1 } },
  }) as unknown as WebgpuPagesRuntime

/** The scene of a frame of the set `pagedShadow` on `rt` over `casters`, seen from `cam`. */
function sceneOf(
  rt: WebgpuPagesRuntime,
  pagedShadow: EnginePagedShadow,
  casters: PagedShadowRasterCasters,
  cam: EngineCamera = createEngineCamera(),
) {
  const held = pagedShadowRasterHeld(pagedShadow, rt)
  Object.assign(held.casters, casters)
  const shadows = resolveSettingsStamped(SHADOW_RULES, rt.context, {} as ShadowValues)
  return pagedShadowRasterScene(rt, held, cam, PLAN, undefined, shadows)
}

/** The scene's edge under the settings `context`. */
const edgeOf = (context: Record<string, unknown>) =>
  sceneOf(runtimeOf(context), {} as EnginePagedShadow, castersOf(tablesOf())).hardwareEdge

/** The objects a scene holds. */
const partsOf = (s: PagedShadowRenderScene) => [
  s,
  s.descent,
  s.descent.tables,
  s.camera,
  s.world,
  s.decode,
]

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

test('a set’s raster writes its one scene and the objects in it again at each frame', () => {
  const context: Record<string, unknown> = {},
    rt = runtimeOf(context),
    pagedShadow = {} as EnginePagedShadow
  const first = sceneOf(rt, pagedShadow, castersOf(tablesOf()))
  const parts = partsOf(first)
  // The next frame: the cut's new reading, another camera, the edge moved, a draw distance named.
  const next = tablesOf(),
    cam = createEngineCamera()
  context.hardwareRasterEdgePixels = 16
  const second = sceneOf(rt, pagedShadow, castersOf(next, true), cam)
  partsOf(second).forEach((part, i) => assert.equal(part, parts[i], `part ${i} written again`))
  assert.equal(second.descent.tables.nodes, next.views.nodes, 'the new reading’s views')
  assert.equal(second.descent.tables.cold, next.cold)
  assert.equal(second.descent.info, next.descent)
  assert.equal(second.world.frames, next.views.frames)
  assert.equal(second.camera.eye, cam.eye)
  assert.equal(second.hardwareEdge, 16)
  const distance = second.drawDistance
  assert.deepEqual(distance, { scale: 1, instances: true })
  assert.equal(
    sceneOf(rt, pagedShadow, castersOf(next, true)).drawDistance,
    distance,
    'written again',
  )
  assert.equal(
    sceneOf(rt, pagedShadow, castersOf(next)).drawDistance,
    undefined,
    'none named, none',
  )
  assert.notEqual(
    sceneOf(rt, {} as EnginePagedShadow, castersOf(next)),
    first,
    'another set, its own',
  )
  // The diagnostic variant draws the descent without its tree, from a copy of its own.
  context.diagnosticGpuVariant = 'descent-cells-untested'
  const untested = sceneOf(rt, pagedShadow, castersOf(next)).descent.info
  assert.notEqual(untested, next.descent)
  assert.equal(untested.tree, undefined, 'no tree under the variant')
  assert.equal(untested.listCap, next.descent.listCap)
  assert.ok(next.descent.tree, 'the cut’s reading keeps its tree')
  assert.equal(
    sceneOf(rt, pagedShadow, castersOf(next)).descent.info,
    untested,
    'the copy written again',
  )
})

test('a set’s raster holds its descent’s peak actions, made once, each reading the set when called', () => {
  let invalidated = 0
  const changed: unknown[] = [],
    said: unknown[] = []
  const pagedShadow = {
    state: { cache: { invalidate: () => void invalidated++ } },
  } as unknown as EnginePagedShadow
  const rt = {
    run: { gate: { resourcesChanged: (cause: unknown) => void changed.push(cause) } },
    diag: {
      engineDiagnostic: (code: string, _message: string, details: unknown) =>
        void said.push([code, details]),
    },
  } as unknown as WebgpuPagesRuntime
  const { peak } = pagedShadowRasterHeld(pagedShadow, rt)
  assert.equal(
    pagedShadowRasterHeld(pagedShadow, rt).peak,
    peak,
    'the next frame hands the same actions',
  )
  peak.redraw()
  assert.deepEqual([invalidated, changed], [1, [CAUSE.shadowNodes]], 'its pages drawn again')
  const overflow: ListOverflow = {
    list: 'nodes',
    peak: 9,
    cap: 4,
    highWater: 9,
    setting: 'cutMaxNodes',
  }
  peak.say(overflow)
  assert.deepEqual(said, [['gpu-cut-lists', { kind: 'warning', ...overflow }]], 'said as a list')
})
