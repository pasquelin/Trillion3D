import { createGraphFrame } from '../../frame/render/graphFrame.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'
import { noteClass } from '../../gpu/core/presentClasses.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { BIN_FRONT, BIN_KIND, BIN_KINDS, CULL_BINS } from '../bins/contract.ts'
import { createWebgpuVisState } from '../../frame/backend/state/visState.ts'
import { replayBundles } from '../../../../../tests/kit/fakeDevice/fakeBundles.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { drawVis } from './drawVis.ts'
import { CLASS_FEATURE } from '../shader/classWords.ts'
import { boundResources } from './drawLayers.fixture.ts'

// The twins a slot draws with, in the main view and a planar mirror's: the follow-up of
// `drawLayers.test.ts` for `drawVis.ts`'s raster walk.

/** A set of the raster's pipelines named `name`, on a device without the 64-bit word: each face
 *  mode's pipeline with its twins by kind, the own-depth ones of layer 0 past them (`twinOf`), and
 *  its voxel twin, landed (`voxelTwinOf`); the twin a slot of `bin` on layer `layer` draws with,
 *  and the own-depth twins among them. */
function twinnedSet(name: string) {
  const ownDepth = new Set<object>()
  const twins = new Map<object, { kinds: object[]; voxel: object }>()
  const voxels = new Map<object, object>()
  const pipelines = ['back', 'none', 'front'].map((cull) => {
    const pipeline = { name, cull }
    const kinds = Array.from({ length: 2 * BIN_KINDS }, (_, k) => ({ name, cull, k }))
    kinds.slice(BIN_KINDS).forEach((twin) => ownDepth.add(twin))
    const voxel = { name, cull, voxel: true }
    voxels.set(pipeline, voxel)
    twins.set(pipeline, { kinds, voxel: { start: () => ({ ready: true }), get: () => voxel } })
    return pipeline
  })
  const [visPipelineBack, visPipelineNone, visPipelineFront] = pipelines
  const twinAt = (layer: number, bin: number) =>
    Math.floor(bin / CULL_BINS) === BIN_KIND.VOXEL
      ? voxels.get(pipelines[bin % CULL_BINS])
      : twins.get(pipelines[bin % CULL_BINS])!.kinds[
          (layer === 0 ? BIN_KINDS : 0) + Math.floor(bin / CULL_BINS)
        ]
  return {
    set: { visPipelineBack, visPipelineNone, visPipelineFront, raster: { twins } },
    twinAt,
    ownDepth,
  }
}

/** A session drawing with `twinnedSet('session')`, `vis` and `setup` laid over it, in the main
 *  view; `draw` runs drawVis on the main pass's half and gives the pipelines it set. */
function twinnedSession(vis: object, setup: object = {}) {
  const set: unknown[] = []
  const pass = {
    setPipeline: (pipeline: unknown) => void set.push(pipeline),
    setBindGroup() {},
    drawIndirect() {},
    executeBundles: (bundles: GPURenderBundle[]): void => replayBundles(pass, bundles),
  } as unknown as GPURenderPassEncoder
  const { device, bundles } = fakeDevice()
  const { visBundles, materialTable } = createWebgpuVisState()
  const session = twinnedSet('session')
  const rt = {
    vis: {
      ...session.set,
      ...vis,
      ...boundResources(),
      gpuRaster: { hardwareGroup: {}, wide: false },
      visBundles,
      materialTable,
      graphFrame: createGraphFrame(),
    },
    gpu: { cache: { buffer: {} }, device },
    run: { gpuDrawCalls: 0 },
    setup,
    // Drawing the main view, with the session's pipelines (`drawnRaster`).
    views: { active: { role: VIEW_ROLE.main } },
  } as unknown as WebgpuPagesRuntime
  const draw = () => {
    set.length = 0
    drawVis(rt, device, pass, false)
    return [...set]
  }
  return { rt, bundles, session, draw }
}

/** The pipelines drawVis sets over a session of one granted coplanar layer (`twinnedSession`), its
 *  detector's placements lifted as deep as `deepest`; and the own-depth twins among them. */
function drawnOnOneLayer(deepest: number) {
  const { session, draw } = twinnedSession({ drawLayerSlots: 1, coplanar: { layers: { deepest } } })
  const set = draw()
  return { set, ownDepth: set.filter((pipeline) => session.ownDepth.has(pipeline as object)) }
}

test('while a lifted placement waits for its slots, layer 0 draws with the twins that write each row its key', () => {
  // No placement lifted: layer 0 holds rows of no coplanar units, drawn by the rasterizer's depth.
  assert.ok(drawnOnOneLayer(0).ownDepth.length > 0, 'layer 0 draws with its own-depth twins')
  // A placement lifted one layer, its slots not granted yet (`grantDepthLayers`): its rows are
  // binned in layer 0 (`slotOf` caps them), and the rasterizer's depth would drop their coplanar
  // units — the two faces in one plane fighting. They draw with the twins that write the key.
  const lifted = drawnOnOneLayer(1)
  assert.ok(lifted.set.length > 0, 'the slots drawn')
  assert.deepEqual(lifted.ownDepth, [], 'no row drawn without its coplanar units')
})

test("a planar mirror's view draws with its own set's twins, its bundles under keys of their own", () => {
  const mirror = twinnedSet('mirror')
  const { rt, bundles, session, draw } = twinnedSession(
    {
      drawLayerSlots: 2,
      // The set made apart for a view that cuts at its plane while the session's do not
      // (`drawnRaster`, `viewClipping`).
      clipped: { clipping: 'pixel', made: mirror.set },
    },
    // The session's programs do not cut at a view's plane (no `clipping`); a planar mirror's view
    // does.
    { planeClipping: 'pixel' },
  )
  // Each layer's opaque then cutout slots: layer 0 with its own-depth twins, layer 1 with the
  // others.
  const half = Array.from({ length: BIN_KIND.VOXEL * CULL_BINS }, (_, bin) => bin)
  const expected = (raster: ReturnType<typeof twinnedSet>) =>
    [0, 1].flatMap((layer) => half.map((bin) => raster.twinAt(layer, bin)))
  assert.deepEqual(draw(), expected(session), "the main view draws with the session's twins")
  const recorded = bundles.length
  rt.views.active = { role: VIEW_ROLE.planarReflection } as typeof rt.views.active
  assert.deepEqual(draw(), expected(mirror), "the mirror's view draws with its own set's twins")
  assert.equal(bundles.length, recorded + 1, "the mirror's view records under a key of its own")
  // The main view's bundle kept beside it: replayed, nothing recorded again.
  rt.views.active = { role: VIEW_ROLE.main } as typeof rt.views.active
  assert.deepEqual(draw(), expected(session), "the main view draws with the session's twins again")
  assert.equal(bundles.length, recorded + 1, "the main view's bundle kept beside the mirror's")
})

test("a planar mirror's view draws its voxel slots with its own set's voxel twins", () => {
  const mirror = twinnedSet('mirror')
  const { rt, bundles, session, draw } = twinnedSession(
    { drawLayerSlots: 1 },
    { planeClipping: 'pixel' },
  )
  // The mirror's set holding the session's own pipelines, as the device's cache hands one pipeline
  // to every set of its descriptor (`../../gpu/core/pipelineCache.ts`), each with the mirror's
  // twins: only its raster tells it apart, in the walk and in the key.
  const { visPipelineBack, visPipelineNone, visPipelineFront } = session.set
  const shared = [visPipelineBack, visPipelineNone, visPipelineFront]
  const mirrored = [
    mirror.set.visPipelineBack,
    mirror.set.visPipelineNone,
    mirror.set.visPipelineFront,
  ]
  const twins = new Map(shared.map((p, i) => [p, mirror.set.raster.twins.get(mirrored[i])!]))
  const made = { visPipelineBack, visPipelineNone, visPipelineFront, raster: { twins } }
  Object.assign(rt.vis, { clipped: { clipping: 'pixel', made } })
  // The scene holds a voxel cluster: the voxel bins are walked, but the two-sided one.
  noteClass(rt.vis.presentClasses, CLASS_FEATURE.VOXEL, 1)
  const bins = [
    ...Array.from({ length: BIN_KIND.VOXEL * CULL_BINS }, (_, bin) => bin),
    BIN_KIND.VOXEL * CULL_BINS,
    BIN_KIND.VOXEL * CULL_BINS + BIN_FRONT,
  ]
  const expected = (raster: ReturnType<typeof twinnedSet>) =>
    bins.map((bin) => raster.twinAt(0, bin))
  assert.deepEqual(draw(), expected(session), "the main view draws the session's voxel twins")
  const recorded = bundles.length
  rt.views.active = { role: VIEW_ROLE.planarReflection } as typeof rt.views.active
  assert.deepEqual(draw(), expected(mirror), "the mirror's view draws its own set's voxel twins")
  assert.equal(bundles.length, recorded + 1, "the mirror's view records under a key of its own")
})
