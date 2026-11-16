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
import { createFrontStages } from './frontStage.ts'
import { blendFrontShader, blendFrontSplitShader } from './frontStageWgsl.ts'
import { radianceMarkBlendLayout } from './radianceMarkStage.ts'
import { stageDescriptors } from './stagePipelines.ts'
import { CULL_MODES } from './plan/planCull.ts'
import { PLAIN_VARIANT } from './variant.ts'
import { waterTableLayout } from '../modules/water/waterExclusionTable.ts'
import { setLimit } from './frontSplit.fixture.ts'
import { NO_WPO } from '../materials/graph/wpoProgram.ts'
import { FRONT_OUTPUTS, FRONT_SPLIT_OUTPUTS } from '../lighting/reflections/frontLayer.ts'
import { frontTileLayout } from '../lighting/reflections/frontTiles.ts'
import { fragmentTargets } from '../gpu/core/fragmentOutputs.ts'
import { colorBytesPerSample } from '../gpu/core/colorBytes.ts'
import { DEPTH_COMPARE_OR_EQUAL } from '../camera/depthConvention.ts'
import { DEPTH_FORMAT } from '../scene/targetFormats.ts'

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
