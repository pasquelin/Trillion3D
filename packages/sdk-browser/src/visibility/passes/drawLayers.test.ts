import { createGraphFrame } from '../../frame/render/graphFrame.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'
import { createPresentClasses, noteClass } from '../../gpu/core/presentClasses.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  BASE_SLOTS,
  BIN_FRONT,
  BIN_KIND,
  BIN_KINDS,
  CULL_BINS,
  MAX_DRAW_SLOTS,
  slotCount,
} from '../bins/contract.ts'
import type { WebgpuVisState } from '../../frame/backend/state/vis.ts'
import { createWebgpuVisState } from '../../frame/backend/state/visState.ts'
import { replayBundles } from '../../../../../tests/kit/fakeDevice/fakeBundles.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { drawVis } from './drawVis.ts'
import { visUniformSlots, writeWebgpuVisibilityUniforms } from './uniforms.ts'
import { VIS_UNIFORM, SHADE_UNIFORM } from '../shader/uniformLayout.ts'
import { createEngineCamera } from '../../camera/engineCamera.ts'
import { createWebgpuVisibilityShaders } from './shaders.ts'
import { NO_VIEW_SET } from '../../../../sdk-core/src/world/camera/viewSet.ts'
import { imageTimeMs, newGraphClocks, takeGraphClocks } from '../../materials/graph/clocks.ts'
import { SHADING } from '../../materials/surface/pixelModel.ts'
import { CLASS_FEATURE } from '../shader/classWords.ts'

// Follow-up of `../../frame/backend/layersState.test.ts`: the per-image draw modules, where the coplanar-
// layer lot was reapplied too. The layer a cluster carries is its record's, covered by
// `../../geometry/rows/page/pageRowDepthBias.test.ts`.

/** The resources drawVis binds into each slot's group, stand-ins alike for every session below. */
function boundResources() {
  return {
    visBindGroupLayout: {},
    concatPos: {},
    concatUv: {},
    // The float pool's normal atlas, which every slot's group binds (`VIS_BINDINGS.normals`).
    concatNrm: {},
    pageTable: {},
    visUniform: {},
    textures: { color: { views: [{}, {}, {}], pages: { buffer: {} } } },
    mapsSampler: {},
    zeroRows: {},
    gpuHiz: undefined,
    visSlotGroups: new Array(MAX_DRAW_SLOTS).fill(undefined),
    gpuBins: { indirectBuffer: {}, instanceBuffer: {}, slotOffsetBuffer: {} },
    presentClasses: createPresentClasses(),
  }
}

// drawVis.ts
test("drawVis draws each coplanar layer's slots by their own indirect command", () => {
  const drawCalls: number[] = []
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    drawIndirect(_buffer: unknown, offset: number) {
      drawCalls.push(offset)
    },
    executeBundles: (bundles: GPURenderBundle[]): void => replayBundles(pass, bundles),
  } as unknown as GPURenderPassEncoder
  const { device } = fakeDevice()
  const { visBundles, materialTable } = createWebgpuVisState()
  const rt = {
    vis: {
      drawLayerSlots: 2,
      visPipelineBack: {},
      visPipelineNone: {},
      visPipelineFront: {},
      ...boundResources(),
      gpuRaster: { hardwareGroup: {}, wide: true },
      visBundles,
      // The surfaces' records a slot's group binds (`../../materials/table/materialTable.ts`).
      materialTable,
      graphFrame: createGraphFrame(),
    },
    gpu: { cache: { buffer: {} }, device },
    run: { gpuDrawCalls: 0 },
    // Drawing the main view, with the session's pipelines (`drawnRaster`).
    setup: {},
    views: { active: { role: VIEW_ROLE.main } },
  } as unknown as WebgpuPagesRuntime

  drawVis(rt, device, pass, false)

  // The call count depends only on the slots: each layer's occluder half, its opaque then its
  // cutout bins, each at its own indirect offset. An empty slot draws zero instances, the GPU knows
  // that alone. No voxel cluster is held: the voxel bins are not walked; the software bins are the
  // software raster's.
  const half = Array.from({ length: BIN_KIND.VOXEL * CULL_BINS }, (_, bin) => bin)
  assert.deepEqual(
    drawCalls,
    [...half, ...half.map((bin) => BASE_SLOTS + bin)].map((slot) => slot * 16),
    'the slots of each layer are drawn in layer order',
  )
  assert.equal(rt.run.gpuDrawCalls, 2 * half.length)
})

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

// uniforms.ts
test('visUniformSlots grows the visibility uniform slot count with the scene’s coplanar layers', () => {
  assert.equal(visUniformSlots({ drawLayerSlots: 1 } as WebgpuVisState), slotCount(1) + 1)
  assert.equal(visUniformSlots({ drawLayerSlots: 1 } as WebgpuVisState), BASE_SLOTS + 1)
  assert.equal(visUniformSlots({ drawLayerSlots: 3 } as WebgpuVisState), slotCount(3) + 1)
})

// shaders.ts
test('createWebgpuVisibilityShaders sizes the visibility uniform buffer for the scene’s coplanar layer count', async () => {
  const { device } = fakeDevice()
  const uniformSlots = visUniformSlots({ drawLayerSlots: 3 } as WebgpuVisState)
  const shaders = await createWebgpuVisibilityShaders(device, uniformSlots)
  assert.equal(uniformSlots, 3 * BASE_SLOTS + 1)
  assert.equal((shaders.visUniform as unknown as { size: number }).size, uniformSlots * 256)
})

test('the image takes its clocks once from the world’s: a paused world freezes the graph’s time, the wall clock runs on', () => {
  const clocks = newGraphClocks()
  const worldClock = Float64Array.of(10)
  const taken = (now: number) => {
    takeGraphClocks(clocks, worldClock, now)
    return { ...clocks }
  }
  assert.deepEqual(taken(5000), { time: 10, realTime: 5 })
  // The world is paused: its clock holds, whatever the wall clock reads.
  assert.deepEqual(taken(7500), { time: 10, realTime: 7.5 })
  assert.deepEqual(taken(9000), { time: 10, realTime: 9 })
  worldClock[0] = 10.25
  assert.deepEqual(taken(9016), { time: 10.25, realTime: 9.016 })
  // An engine with no world (a bench, a test) runs on the wall clock alone.
  takeGraphClocks(clocks, undefined, 12000)
  assert.deepEqual({ ...clocks }, { time: 12, realTime: 12 })
})

test('the image’s own clock is the wall clock, or a world’s real seconds on a fixed time step', (t) => {
  t.mock.method(performance, 'now', () => 123_456)
  const realClock = Float64Array.of(2.5)
  assert.equal(imageTimeMs({ context: { realClock } }), 123_456)
  assert.equal(imageTimeMs({ context: { realClock, worldImageClock: true } }), 2500)
  realClock[0] = 2.75
  assert.equal(imageTimeMs({ context: { realClock, worldImageClock: true } }), 2750)
  // No world, no clock to follow: the wall clock still.
  assert.equal(imageTimeMs({ context: { worldImageClock: true } }), 123_456)
})

test('the visibility uniform carries the view’s plane where the project switch is on, and whether the cut routes what reaches behind it', () => {
  const { device } = fakeDevice(),
    cam = createEngineCamera(),
    slots = (rt: WebgpuPagesRuntime) => rt.vis.visUniPacked,
    main = { role: VIEW_ROLE.main }
  const rt = {
    vis: {
      drawLayerSlots: 1,
      visUniPacked: new Float32Array(0),
      shadeUniPacked: new Float32Array(SHADE_UNIFORM.words),
      materialTable: { displaced: { count: 0 } },
    },
    run: {
      diagnostic: 'beauty',
      gate: { cam: { near: 0.1, far: 100, perspective: 1 } },
      textureConverging: false,
      frame: 0,
      graphClocks: { time: 12.5, realTime: 340.25 },
      shading: new Float64Array(SHADING.length),
      diagnosticPixelError: 0,
    },
    gpu: { targetSize: [64, 32], displaySize: [64, 32], temporal: undefined },
    // The main view drawn: it clips as the session does, a mirror's view the device's way (`planeClipping`).
    views: { main, active: main },
    setup: {
      pixelRatio: () => 1,
      clipping: undefined as 'pixel' | undefined,
      planeClipping: 'pixel',
    },
    capture: { capturing: false },
    context: {},
  } as unknown as WebgpuPagesRuntime
  const U = VIS_UNIFORM.at,
    read = () => ({
      plane: Array.from(slots(rt).slice(U.clipPlane, U.clipPlane + 4)),
      route: new Uint32Array(slots(rt).buffer)[U.clipRoute],
    })
  const write = () => writeWebgpuVisibilityUniforms(rt, device, cam, 4)
  // A camera with a plane, the project switch off: nothing to clip, nothing to route.
  cam.viewSet = Object.freeze({ clipPlane: [0, 0, 1, 2], hidden: [], showOnly: null }) as never
  write()
  assert.deepEqual(read(), { plane: [0, 0, 0, 0], route: 0 })
  // The clocks a material graph reads are the image's, taken once (`WebgpuRun.graphClocks`): the
  // world's time, and the wall clock beside it.
  assert.equal(rt.vis.shadeUniPacked[SHADE_UNIFORM.at.time], 12.5)
  assert.equal(rt.vis.shadeUniPacked[SHADE_UNIFORM.at.realTime], 340.25)
  // On: the unit normal and the offset the other way round, the cut's cull routing it.
  rt.setup.clipping = 'pixel'
  write()
  assert.deepEqual(read(), { plane: [0, 0, 1, -2], route: 1 })
  Object.assign(rt.context, { cutClipPlaneCulling: false })
  write()
  assert.deepEqual(read(), { plane: [0, 0, 1, -2], route: 0 })
  // A view that has no plane holds zeros, whatever the switch.
  cam.viewSet = NO_VIEW_SET
  write()
  assert.deepEqual(read(), { plane: [0, 0, 0, 0], route: 0 })
})
