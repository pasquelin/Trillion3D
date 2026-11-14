// The lit front layer's five targets take 40 colour bytes a sample (`FRONT_OUTPUTS[3]`), past the 32 a
// device at WebGPU's defaults holds: such a device refused its stage, and the whole front pass stopped
// every frame (no covering depth, no fold into the depth pyramid, no front reflections, no sampled
// lighting of the layer). It draws the layer in two passes of one module instead (`frontStage.ts`,
// `encodeFrontRuns`): the surface, its lobes and the lit tiles, its depth tested near or equal and
// written, then the base colour alone over that depth, tested equal and not written — over the same
// runs in the same order, so the second keeps at each pixel the fragment the first kept. Chosen once,
// with the stages, from the device's limit; a device that holds the 40 keeps the one pass as it was.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commandArgs, type FakePass } from '../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { createFrontStages } from './frontStage.ts'
import { encodeFrontRuns } from './frontPass.ts'
import { blendFrontShader, blendFrontSplitShader } from './frontStageWgsl.ts'
import { radianceMarkBlendLayout } from './radianceMarkStage.ts'
import { stageDescriptors } from './stagePipelines.ts'
import { CULL_MODES } from './plan/planCull.ts'
import { PLAIN_VARIANT } from './variant.ts'
import { waterTableLayout } from './water/waterExclusionTable.ts'
import { NO_WPO } from '../materials/graph/wpoProgram.ts'
import {
  FRONT_OUTPUTS,
  FRONT_SPLIT_OUTPUTS,
  createFrontLayer,
} from '../lighting/reflections/frontLayer.ts'
import { FRONT_TILE_GROUP, frontTileLayout } from '../lighting/reflections/frontTiles.ts'
import { fragmentTargets } from '../gpu/core/fragmentOutputs.ts'
import { colorBytesPerSample } from '../gpu/core/colorBytes.ts'
import { DEPTH_COMPARE_OR_EQUAL } from '../camera/depthConvention.ts'
import { DEPTH_FORMAT } from '../scene/targetFormats.ts'
import { HIZ_LEVEL0_FORMAT } from '../visibility/hiz/gpu/level0.ts'
import { TRANSPARENT_FRONT_PASS } from '../diagnostic/time/stage/passLabels.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'

/** The lit layer's five target formats, in their locations' order. */
const LIT = FRONT_OUTPUTS[3].map(({ format }) => format)
const formatsOf = (list: readonly { format: GPUTextureFormat }[]) =>
  list.map(({ format }) => format)

/** What a made render pipeline is, read off its descriptor (`fakeDevice` keeps it). */
const described = (d: GPURenderPipelineDescriptor) => ({
  entry: d.fragment!.entryPoint,
  formats: [...d.fragment!.targets].map((target) => target?.format),
  compare: d.depthStencil!.depthCompare,
  write: d.depthStencil!.depthWriteEnabled,
  cull: d.primitive!.cullMode,
})

/** The pipelines `renderPipelines` holds of fragment `entry`. */
const ofEntry = (pipelines: GPURenderPipelineDescriptor[], entry: string) =>
  pipelines.filter((pipeline) => pipeline.fragment!.entryPoint === entry)

/** A device's limit, raised or lowered after the fact: when the engine reads it. */
function setLimit(device: GPUDevice, bytes: number) {
  const limits = device.limits as { maxColorAttachmentBytesPerSample: number }
  limits.maxColorAttachmentBytesPerSample = bytes
}

test("at WebGPU's default 32 colour bytes the lit layer's stage is two sets of one module: the surface's, near or equal and written, then the base colour's, equal and not written", async () => {
  const { device, renderPipelines } = fakeDevice()
  const set = createFrontStages(device)(3)
  await set.prepare()
  assert.ok(set.base, 'the base colour has a pass of its own')
  const surface = ofEntry(renderPipelines, 'fsFront'),
    base = ofEntry(renderPipelines, 'fsFrontBase')
  assert.equal(renderPipelines.length, 6, 'three culls each, nothing else')
  for (const d of surface)
    assert.deepEqual(described(d), {
      entry: 'fsFront',
      formats: formatsOf(FRONT_SPLIT_OUTPUTS[0]),
      compare: DEPTH_COMPARE_OR_EQUAL,
      write: true,
      cull: d.primitive!.cullMode,
    })
  for (const d of base)
    assert.deepEqual(described(d), {
      entry: 'fsFrontBase',
      formats: formatsOf(FRONT_SPLIT_OUTPUTS[1]),
      compare: 'equal',
      write: false,
      cull: d.primitive!.cullMode,
    })
  // Each cull of the one has its twin in the other: a rank draws the same side in both passes.
  assert.deepEqual(
    surface.map(described).map(({ cull }) => cull),
    [...CULL_MODES],
  )
  assert.deepEqual(
    base.map(described).map(({ cull }) => cull),
    [...CULL_MODES],
  )
  // The five targets of the one pass, each written by one of the two, each pass within the 32.
  assert.deepEqual([...described(surface[0]).formats, ...described(base[0]).formats], LIT)
  assert.equal(colorBytesPerSample(described(surface[0]).formats), 32)
  // One module, one vertex stage, one layout: the vertex stage of both computes the same position, marked
  // invariant in every struct that carries it (the two passes meet at depth equal).
  const [module] = new Set(renderPipelines.map((d) => d.fragment!.module))
  assert.equal(new Set(renderPipelines.map((d) => d.vertex.module)).size, 1)
  assert.equal(new Set(renderPipelines.map((d) => d.vertex.entryPoint)).size, 1)
  assert.equal(new Set(renderPipelines.map((d) => d.layout)).size, 1)
  const code = (module as unknown as { code: string }).code
  assert.equal(code, blendFrontSplitShader())
  assert.match(code, /@builtin\(position\) @invariant position:vec4f/)
  assert.doesNotMatch(code, /@builtin\(position\) position:vec4f/)
  // The set draws the first pass's culls; its base, the second's (a kit pipeline is its descriptor).
  const entryOf = (pipeline: GPURenderPipeline | undefined) =>
    (pipeline as unknown as GPURenderPipelineDescriptor).fragment!.entryPoint
  for (let rank = 0; rank < CULL_MODES.length; rank++) {
    assert.equal(entryOf(set.at(rank)), 'fsFront')
    assert.equal(entryOf(set.base!.at(rank)), 'fsFrontBase')
  }
})

test("a device that holds the lit layer's 40 colour bytes keeps its one pass, the descriptors and module as they were", async () => {
  for (const bytes of [40, 64]) {
    const { device, renderPipelines } = fakeDevice({
      limits: { maxColorAttachmentBytesPerSample: bytes },
    })
    const set = createFrontStages(device)(3)
    await set.prepare()
    assert.equal(set.base, undefined, `${bytes}: one pass`)
    assert.equal(renderPipelines.length, 3)
    const module = renderPipelines[0].fragment!.module
    const code = (module as unknown as { code: string }).code
    assert.equal(code, blendFrontShader(3))
    assert.doesNotMatch(code, /@invariant|fsFrontBase/)
    // The descriptors of the one pass as the stage made them before the split: its five targets, near
    // or equal and written, on the items' group and the tile mask's.
    const expected = stageDescriptors(
      device,
      module,
      radianceMarkBlendLayout(device),
      { module, entryPoint: 'fsFront', targets: fragmentTargets(FRONT_OUTPUTS[3]) },
      true,
      [frontTileLayout(device)],
    )
    renderPipelines.forEach((made, k) => {
      const want = expected[k]
      assert.deepEqual(
        [made.vertex, made.fragment, made.primitive, made.depthStencil],
        [want.vertex, want.fragment, want.primitive, want.depthStencil],
        `${bytes}: cull ${k}`,
      )
      assert.deepEqual(
        (made.layout as unknown as GPUPipelineLayoutDescriptor).bindGroupLayouts,
        (want.layout as unknown as GPUPipelineLayoutDescriptor).bindGroupLayouts,
      )
    })
    assert.deepEqual(described(renderPipelines[0]).formats, LIT)
    assert.deepEqual(renderPipelines[0].depthStencil, {
      format: DEPTH_FORMAT,
      depthCompare: DEPTH_COMPARE_OR_EQUAL,
      depthWriteEnabled: true,
    })
  }
})

test("the water's cut set of the lit layer splits alike, both passes on the volumes' table and cutting the water's surface", async () => {
  const { device, renderPipelines } = fakeDevice()
  const world = { ...PLAIN_VARIANT, exclusion: true }
  const set = createFrontStages(device, undefined, [], NO_WPO, world)(3, true)
  await set.prepare()
  assert.ok(set.base)
  const layouts = [
    radianceMarkBlendLayout(device),
    frontTileLayout(device),
    waterTableLayout(device),
  ]
  for (const d of renderPipelines)
    assert.deepEqual((d.layout as unknown as GPUPipelineLayoutDescriptor).bindGroupLayouts, layouts)
  const code = (renderPipelines[0].fragment!.module as unknown as { code: string }).code
  assert.equal(code.match(/\|\|waterCut\(in\)\)\{discard;/g)?.length, 2, 'both entries cut it')
})

test("the split is the stages' own, chosen once from the device's limit as they are made: a limit read at an ask would follow a change", async () => {
  const { device } = fakeDevice()
  const stages = createFrontStages(device)
  setLimit(device, 64)
  const set = stages(3)
  await set.prepare()
  assert.ok(set.base, 'split as the device was when the stages were made')
})

/** A frame's front runs on a kit device holding `bytes` colour bytes a sample: the lit layer's stages and
 *  layer made on it, two runs of the plan (two culls), the items group a stand-in; `image` draws one
 *  image's front runs (`encodeFrontRuns`) and gives the render passes it encoded. */
function frontFrame(bytes: number) {
  const made = fakeDevice({ limits: { maxColorAttachmentBytesPerSample: bytes } })
  const { device } = made
  const stages = createFrontStages(device)
  const front = createFrontLayer(device, 8, 8, true)
  const level0 = device.createTexture({
    size: [8, 8],
    format: HIZ_LEVEL0_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })
  const hiz = level0.createView()
  const args = device.createBuffer({
    size: 64,
    usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
  })
  const told: { phase: string; details: unknown }[] = []
  const rt = {
    gpu: { targetSize: [8, 8] },
    run: { gpuDrawCalls: 0 },
    diag: {
      engineDiagnostic: (phase: string, _: string, details: unknown) =>
        void told.push({ phase, details }),
    },
    // Two own slots of the main view (`slotMayDraw`), of ranks 0 and 1.
    blendState: {
      runCount: 2,
      argsBuffer: args,
      slotPipelines: [0, 1],
      planRegion: { args: 0 },
      maxPlanEntries: 4,
      slotOwns: [0, 1],
      ownSeeds: [0, 1],
      seeds: [0, 0],
      drawsPacked: new Uint32Array(8),
      frameViews: [{ exclude: 1 << 5, require: 0 }],
    },
  } as unknown as WebgpuPagesRuntime
  const image = async () => {
    const set = stages(3)
    await set.prepare()
    const encoder = device.createCommandEncoder()
    const descriptor = front.begin(1, hiz, 3, { targetBytes: 0 }, !!set.base)
    const from = made.passes.length
    encodeFrontRuns(rt, device, encoder, front, descriptor, {
      set,
      cutSet: undefined,
      tiles: front.tiles,
      group: {} as GPUBindGroup,
    })
    return made.passes.slice(from)
  }
  return { device, rt, front, hiz, told, image }
}

const viewsOf = (pass: FakePass) => pass.colors.map((color) => color?.view)
/** The fragment entry of a pipeline a pass set (a kit pipeline is its descriptor). */
const entryOfSet = ([pipeline]: unknown[]) =>
  (pipeline as GPURenderPipelineDescriptor).fragment!.entryPoint
/** The fragment entries a pass drew with, and the indirect arguments it drew, in order. */
const drawnBy = (pass: FakePass) => ({
  entries: [...new Set(commandArgs(pass.commands, 'setPipeline').map(entryOfSet))],
  offsets: commandArgs(pass.commands, 'drawIndirect').map(([, offset]) => offset),
})
const bindsTiles = (pass: FakePass, mask: GPUBindGroup) =>
  commandArgs(pass.commands, 'setBindGroup').some(
    ([index, group]) => index === FRONT_TILE_GROUP && group === mask,
  )

test("on a device of WebGPU's default colour bytes an image draws the lit layer in two passes over the same runs, its five targets all written, said once a session", async () => {
  const { image, front, hiz, told, rt } = frontFrame(32)
  const passes = await image()
  assert.equal(passes.length, 2)
  const [first, second] = passes
  const { flags, normals, lobes, depth } = front.views
  const base = front.surface!.baseView
  assert.deepEqual(viewsOf(first), [hiz, flags, normals, lobes])
  assert.deepEqual(viewsOf(second), [base])
  // The five targets of the one pass, each written by one of the two.
  assert.deepEqual([...viewsOf(first), ...viewsOf(second)], [hiz, flags, normals, lobes, base])
  for (const pass of passes) {
    assert.equal(pass.label, TRANSPARENT_FRONT_PASS, "timed as the front pass's")
    // Over the layer's depth, loaded and kept: the second tests what the first wrote.
    assert.deepEqual(pass.depth, { view: depth, depthLoadOp: 'load', depthStoreOp: 'store' })
    assert.ok(bindsTiles(pass, front.tiles!.maskGroup), "on the first pass's groups")
  }
  const one = drawnBy(first),
    two = drawnBy(second)
  assert.deepEqual(one.entries, ['fsFront'])
  assert.deepEqual(two.entries, ['fsFrontBase'])
  assert.equal(one.offsets.length, 2, 'both runs drawn')
  assert.deepEqual(two.offsets, one.offsets, 'the same runs, in the same order')
  assert.equal(rt.run.gpuDrawCalls, 4)
  assert.deepEqual(told, [
    { phase: 'front-layer-split', details: { kind: 'warning', bytes: 40, limit: 32 } },
  ])
  await image()
  assert.equal(told.length, 1, 'said once a session')
})

test("a device that holds the lit layer's colour bytes draws it in the one pass, as before, and says nothing", async () => {
  const { image, front, hiz, told, rt } = frontFrame(64)
  const passes = await image()
  assert.equal(passes.length, 1)
  const { flags, normals, lobes } = front.views
  assert.deepEqual(viewsOf(passes[0]), [hiz, flags, normals, lobes, front.surface!.baseView])
  assert.deepEqual(drawnBy(passes[0]).entries, ['fsFront'])
  assert.equal(rt.run.gpuDrawCalls, 2)
  assert.deepEqual(told, [])
})

test('an image draws the passes its stages were made for: the split is never chosen by a frame', async () => {
  // The device's limit raised once the stages were made: a frame that read it would draw one pass.
  const { image, device } = frontFrame(32)
  setLimit(device, 64)
  assert.equal((await image()).length, 2)
})
