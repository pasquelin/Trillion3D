// Each occluder pipeline has a twin of the same states but for its fragment stage, the one
// that neither reads the page nor cuts (`visOpaque.test.ts`: the same image), made with it at
// preparation; none under a diagnostic variant of the raster stage. On a device without the 64-bit
// word, the slots of coplanar layer 0 have twins of their own, the stage that writes no depth
// (`tests/gpu/visibility/own-depth.gpu.ts`: the same identifiers, the depth within one unit in the
// last place): the opaque one, and the cutout one where no surface of the module moves its depth.
// `drawVis` draws each half's opaque slots with the twin, then its cutout slots with the pipeline that cuts — both halves and every coplanar layer
// with the same pipelines, layer 0 with its own-depth twins —, and its voxel slots only on a frame
// whose table holds a voxel cluster. Their modules cut at a view's clip plane only where the project
// switch is on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createPresentClasses } from '../../gpu/core/presentClasses.ts'
import { DEPTH_COMPARE_OR_EQUAL } from '../../camera/depthConvention.ts'
import { BASE_SLOTS, BIN_KIND, CULL_BINS, HALF_SLOTS } from '../bins/contract.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { askVoxelTwin, createWebgpuVisibilityRasterPipelines, twinOf } from './pipelines.ts'
import { VIS_OWN_DEPTH_FRAGMENT } from '../shader/visWgsl.ts'
import { createWebgpuVisibilityShaders } from './shaders.ts'
import { drawVis } from './drawVis.ts'
import { encodeXray } from './xray.ts'
import { createWebgpuVisState } from '../../frame/backend/state/vis.ts'
import { replayBundles } from '../../../../../tests/kit/fakeDevice/fakeBundles.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { graphRastersOf } from '../../materials/graph/graphRasters.ts'
import { voxelWpo } from '../shader/wpoSets.ts'
import { FEATURE } from '../../gpu/core/gpuCaps.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { claimGpuDevice } from '../../gpu/core/deviceOwners.ts'
import { deviceOwner } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'

type Made = GPURenderPipelineDescriptor & GPURenderPipeline
const build = async (variant?: 'geometry-flat', wide = false, depthMoves = false) => {
  const { device } = fakeDevice({ features: wide ? [FEATURE.wideAtomics] : [] })
  const [module, layout] = [{} as GPUShaderModule, {} as GPUBindGroupLayout]
  const raster = await createWebgpuVisibilityRasterPipelines(
    device,
    module,
    layout,
    variant,
    undefined,
    undefined,
    depthMoves,
  )
  const { visPipelineBack, visPipelineNone, visPipelineFront } = raster
  return { device, raster, all: [visPipelineBack, visPipelineNone, visPipelineFront] as Made[] }
}

test("an occluder's twin is itself but for the opaque fragment stage", async () => {
  for (const wide of [false, true]) {
    const { all } = await build(undefined, wide)
    for (const pipeline of all) {
      const twin = twinOf(pipeline, BIN_KIND.OPAQUE) as Made
      assert.deepEqual(twin.fragment, { ...pipeline.fragment!, constants: { MASKED: 0 } })
      assert.deepEqual({ ...twin, fragment: pipeline.fragment }, pipeline)
    }
  }
})

test('a layer-0 slot’s twin is its kind’s but for the stage that writes no depth, on a device without the 64-bit word', async () => {
  const own = (fragment: GPUFragmentState) => ({ ...fragment, entryPoint: VIS_OWN_DEPTH_FRAGMENT })
  for (const depthMoves of [false, true]) {
    const { all } = await build(undefined, false, depthMoves)
    for (const pipeline of all) {
      const opaque = twinOf(pipeline, BIN_KIND.OPAQUE) as Made
      const ownOpaque = twinOf(pipeline, BIN_KIND.OPAQUE, true) as Made
      assert.deepEqual(ownOpaque.fragment, own(opaque.fragment!))
      assert.deepEqual({ ...ownOpaque, fragment: opaque.fragment }, opaque)
      // Above layer 0 a cutout slot draws with the pipeline itself, as on layer 0 where a surface
      // moves its depth: a `pixelDepthOffset` row draws there and writes its own.
      assert.equal(twinOf(pipeline, BIN_KIND.CUTOUT), undefined)
      const ownCutout = twinOf(pipeline, BIN_KIND.CUTOUT, true) as Made | undefined
      if (depthMoves) assert.equal(ownCutout, undefined)
      else {
        assert.deepEqual(ownCutout!.fragment, own(pipeline.fragment!))
        assert.deepEqual({ ...ownCutout, fragment: pipeline.fragment }, pipeline)
      }
    }
  }
  // With the 64-bit word no stage writes a depth: no own-depth twin.
  for (const pipeline of (await build(undefined, true)).all) {
    assert.equal(twinOf(pipeline, BIN_KIND.OPAQUE, true), twinOf(pipeline, BIN_KIND.OPAQUE))
    assert.equal(twinOf(pipeline, BIN_KIND.CUTOUT, true), undefined)
  }
})

test('the hardware raster draws once: into the depth test and the identifiers without the 64-bit word, into its word with it', async () => {
  const [split, wide] = [await build(), await build(undefined, true)]
  for (const pipeline of split.all) {
    assert.deepEqual(pipeline.fragment?.targets, [{ format: 'r32uint' }])
    assert.deepEqual(
      [pipeline.depthStencil?.depthWriteEnabled, pipeline.depthStencil?.depthCompare],
      [true, DEPTH_COMPARE_OR_EQUAL],
    )
    assert.equal(
      (pipeline.layout as unknown as { bindGroupLayouts: unknown[] }).bindGroupLayouts.length,
      1,
    )
  }
  for (const pipeline of wide.all) {
    assert.deepEqual([...(pipeline.fragment?.targets ?? [])], [])
    assert.equal(pipeline.depthStencil?.depthWriteEnabled, false)
    assert.equal(
      (pipeline.layout as unknown as { bindGroupLayouts: unknown[] }).bindGroupLayouts.length,
      2,
    )
  }
})

test('a diagnostic raster stage imposes itself: no twin', async () => {
  const { all } = await build('geometry-flat')
  for (const firstLayer of [false, true])
    for (const kind of [BIN_KIND.OPAQUE, BIN_KIND.CUTOUT])
      assert.ok(all.every((pipeline) => !twinOf(pipeline, kind, firstLayer)))
})

/** The pipelines `drawVis` sets and the indirect offsets it draws. */
async function drawn(rest: boolean) {
  const { device, raster } = await build()
  const set: Made[] = [],
    offsets: number[] = []
  const pass = {
    setPipeline: (pipeline: Made) => set.push(pipeline),
    setBindGroup() {},
    draw() {},
    drawIndirect: (_: unknown, offset: number) => offsets.push(offset),
    executeBundles: (bundles: GPURenderBundle[]): void => replayBundles(pass, bundles),
  } as unknown as GPURenderPassEncoder
  const rt = {
    vis: {
      ...raster,
      drawLayerSlots: 2,
      visBindGroupLayout: {},
      zeroRows: {},
      visSlotGroups: new Array(2 * BASE_SLOTS).fill({}),
      gpuBins: { indirectBuffer: {} },
      // No voxel cluster: the voxel slots are not walked.
      presentClasses: createPresentClasses(),
      gpuRaster: { wide: false },
      visBundles: createWebgpuVisState().visBundles,
    },
    run: { gpuDrawCalls: 0 },
  } as unknown as WebgpuPagesRuntime
  drawVis(rt, device, pass, rest)
  const stage = ({ fragment }: GPURenderPipelineDescriptor) =>
    `${fragment!.entryPoint === VIS_OWN_DEPTH_FRAGMENT ? 'own ' : ''}${fragment!.constants?.MASKED === 0 ? 'unmasked' : 'cut'}`
  return { set: set.map(stage), offsets }
}

test('each half draws its opaque slots with the twin, then its cutout slots with the cut, layer 0 with its own-depth twins', async () => {
  // Two layers: each its three opaque slots, then its three cutout ones, at their own offsets.
  const half = [0, 1, 2, 3, 4, 5],
    slots = [...half, ...half.map((s) => BASE_SLOTS + s)]
  const kinds = (prefix: string) =>
    [0, 1, 2].map(() => `${prefix}unmasked`).concat([0, 1, 2].map(() => `${prefix}cut`))
  const layers = [...kinds('own '), ...kinds('')]
  const occluders = await drawn(false)
  assert.deepEqual(occluders.set, layers)
  assert.deepEqual(
    occluders.offsets,
    slots.map((s) => s * 16),
  )
  assert.equal(CULL_BINS, 3)
  // The tested half draws with the same pipelines, their twins included.
  const tested = await drawn(true)
  assert.deepEqual(tested.set, layers)
  assert.deepEqual(
    tested.offsets,
    slots.map((s) => (s + HALF_SLOTS) * 16),
  )
})

test('the project switch picks the raster’s modules once: the voxel twins’ text and the surface’s alike', async () => {
  const modules = async (clipping?: 'pixel' | 'distance') => {
    const kit = fakeDevice(),
      codes: string[] = []
    const make = kit.device.createShaderModule.bind(kit.device)
    kit.device.createShaderModule = (d) => (codes.push(d.code), make(d))
    const shaders = await createWebgpuVisibilityShaders(kit.device, 7, undefined, clipping)
    const raster = await createWebgpuVisibilityRasterPipelines(
      kit.device,
      shaders.visModule,
      shaders.visBindGroupLayout,
      undefined,
      clipping,
    )
    // The voxel twins' module is made at the first ask.
    askVoxelTwin(raster.voxelTwins, raster.visPipelineFront)
    await new Promise((resolve) => setImmediate(resolve))
    return codes.filter((code) => code.includes('vis_vs') || code.includes('VisVoxelIn'))
  }
  const [off, pixel, distance] = [
    await modules(),
    await modules('pixel'),
    await modules('distance'),
  ]
  // The raster's module and the voxel bricks': one each, whatever the switch.
  assert.deepEqual([off.length, pixel.length, distance.length], [2, 2, 2])
  assert.ok(
    off.every((code) => !code.includes('uni.clipPlane') && !code.includes('clip_distances')),
  )
  assert.ok(pixel.every((code) => code.includes('planeDistance(')))
  assert.ok(distance.every((code) => code.includes('planeDistance(')))
  assert.ok(distance.some((code) => code.includes('enable clip_distances;')))
  assert.ok(pixel.every((code) => !code.includes('clip_distances')))
})

test('the x-ray view’s module follows the project switch the way the raster’s does', () => {
  // The kit's globals hold no colour-write masks, which the x-ray's target names.
  Object.assign(globalThis, { GPUColorWrite: { RED: 1, GREEN: 2, BLUE: 4, ALPHA: 8, ALL: 15 } })
  const xray = (clipping?: 'pixel' | 'distance') => {
    const kit = fakeDevice(),
      codes: string[] = []
    const make = kit.device.createShaderModule.bind(kit.device)
    kit.device.createShaderModule = (d) => (codes.push(d.code), make(d))
    const rt = {
      run: { diagnostic: 'xray', depthDrawn: true },
      gpu: { hdrView: {} },
      vis: { visBindGroupLayout: {} },
      setup: { clipping },
    } as unknown as WebgpuPagesRuntime
    encodeXray(rt, kit.device, kit.device.createCommandEncoder())
    return codes.filter((code) => code.includes('vis_xray_vs'))
  }
  const [off, pixel, distance] = [xray(), xray('pixel'), xray('distance')]
  assert.deepEqual([off.length, pixel.length, distance.length], [1, 1, 1])
  assert.ok(!off[0].includes('uni.clipPlane') && !off[0].includes('clip_distances'))
  assert.ok(pixel[0].includes('if(in.clip<0.0){discard;}') && !pixel[0].includes('clip_distances'))
  assert.ok(distance[0].includes('enable clip_distances;'))
})

test('the voxel twins’ module holds the offsets of the session’s surfaces, and a session with none the plain module', async () => {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  g.output('worldPositionOffset', g.multiply(g.time(), g.constant(1, 0, 0)))
  const voxelModule = async (wpo?: ReturnType<typeof voxelWpo>) => {
    const kit = fakeDevice(),
      codes: string[] = []
    const make = kit.device.createShaderModule.bind(kit.device)
    kit.device.createShaderModule = (d) => (codes.push(d.code), make(d))
    const raster = await createWebgpuVisibilityRasterPipelines(
      kit.device,
      {} as GPUShaderModule,
      {} as GPUBindGroupLayout,
      undefined,
      undefined,
      wpo,
    )
    askVoxelTwin(raster.voxelTwins, raster.visPipelineFront)
    await new Promise((resolve) => setImmediate(resolve))
    return codes.find((code) => code.includes('VisVoxelIn'))!
  }
  const moved = await voxelModule(voxelWpo(graphRastersOf([{ graph: g }])))
  assert.match(moved, /let word=materialGraphWord\(page\.material\);/)
  assert.match(moved, /@binding\(\d+\) var<storage, read> uvs/)
  const plain = await voxelModule()
  assert.ok(!plain.includes('materialGraphWord(page.material)') && !plain.includes('graphFrame'))
})

test("a session's voxel recipes go with it, though the pipeline they twin is the device's", async () => {
  const kit = fakeDevice()
  const { pipeline, surfaces } = await (async () => {
    const g = material.graph('surface')
    g.output('baseColor', g.constant(1, 0, 0))
    g.output('worldPositionOffset', g.multiply(g.time(), g.constant(1, 0, 0)))
    const wpo = voxelWpo(graphRastersOf([{ graph: g }]))
    const raster = await createWebgpuVisibilityRasterPipelines(
      kit.device,
      {} as GPUShaderModule,
      {} as GPUBindGroupLayout,
      undefined,
      undefined,
      wpo,
    )
    // The device keeps the pipeline for the next session; the session's state goes.
    return { pipeline: raster.visPipelineFront, surfaces: new WeakRef(wpo) }
  })()
  assert.ok(await collectUntil(() => !surfaces.deref()), "its surfaces' offsets let go")
  assert.ok(pipeline, 'the pipeline itself kept')
})

test('two sessions drawing one module on one device each keep their own voxel twin', async () => {
  const { device } = fakeDevice()
  const session = async () => {
    const own = claimGpuDevice(device, deviceOwner()).device
    const shaders = await createWebgpuVisibilityShaders(own, 7)
    return createWebgpuVisibilityRasterPipelines(own, shaders.visModule, shaders.visBindGroupLayout)
  }
  const turns = async () => {
    for (let turn = 0; turn < 4; turn++) await new Promise((resolve) => setImmediate(resolve))
  }
  const first = await session()
  askVoxelTwin(first.voxelTwins, first.visPipelineFront)
  await turns()
  const twin = askVoxelTwin(first.voxelTwins, first.visPipelineFront)
  assert.ok(twin, "the first session's twin landed")
  const second = await session()
  assert.equal(second.visPipelineFront, first.visPipelineFront, "the device's one pipeline")
  assert.equal(
    askVoxelTwin(first.voxelTwins, first.visPipelineFront),
    twin,
    'the first keeps its twin',
  )
  assert.equal(
    askVoxelTwin(second.voxelTwins, second.visPipelineFront),
    undefined,
    'the second asks its own',
  )
  await turns()
  assert.ok(
    askVoxelTwin(second.voxelTwins, second.visPipelineFront),
    'and draws with it once landed',
  )
})
