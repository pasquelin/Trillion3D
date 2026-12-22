// The pass that marks the shadow pages of the blended layers and the water (`layerMarksPass.ts`): what it draws and into what, when it
// is encoded, and that no image is held for its programs. What a fragment marks is run in `../markedReceiver.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { recordedPasses } from '../../../../blend/recordedPasses.fixture.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  pipelinesSettled,
} from '../../../../lighting/deferred/compileLedger.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { landShadows } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import { destroyRetired } from '../../../../gpu/core/frameRetire.ts'
import { blendGraphPrograms } from '../../../../gpu/core/engineShaders.blend.fixture.ts'
import { NO_WPO } from '../../../../materials/graph/wpoProgram.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import { layerMarksShader } from './layerMarksWgsl.ts'
import { WATER_BASE } from '../../../../blend/plan/planCull.ts'
import { radianceMarkBlendLayout } from '../../../../blend/radianceMarkStage.ts'
import { checkStageLimits } from '../../../../../../../tests/kit/fakeDevice/limitRules.ts'
import { markingView, oneBinFrame, recordingMarking } from '../markingRecorder.fixture.ts'
import { ASKED, layerMarksText, TRACES } from '../markedMaps.fixture.ts'
import type { PagedShadowMarkingFrame } from '../markingPass.ts'
import { encodeLayerMarks, layerMarksCells, layerMarksViewport } from './layerMarksPass.ts'
import {
  LAYER_MARKS_LABEL,
  layerMarksCompiles,
  layerMarksLightsLayout,
  layerMarksStage,
  layerMarksTablesLayout,
  layerMarksThrottled,
  startLayerMarks,
} from './layerMarksStage.ts'

/** A session of a lit view with two blended layers drawn by the main view, `more` laid over its lights, its blend state and its context. */
function session({ lights = {}, blend = {}, context = {}, frame = {}, quality = 0 } = {}) {
  const { device, res, marking, fake } = recordingMarking()
  // The group of the items names a whole scene's resources: the runtime below holds none.
  const groups: GPUBindGroupDescriptor[] = []
  device.createBindGroup = ((d: GPUBindGroupDescriptor) => (groups.push(d), d)) as never
  const { passes, encoder } = recordedPasses()
  const steps = { apart: () => encoder } as unknown as ComputeRun
  const viewKey = {},
    landed: number[] = []
  const rt = {
    context,
    setup: { translucentShadow: { quality, localShadows: false } },
    gpu: { device, targetSize: [64, 32], allocatedSize: [72, 40], viewKey },
    run: { frame: 5, gpuDrawCalls: 0, gate: { resourcesChanged: () => void landed.push(1) } },
    views: { mainImages: 1, active: { overrides: { lighting: true } } },
    lights: {
      store: { unlit: false, shadowedSuns: 1, shadowedLocals: 0 },
      pagedShadow: { res },
      buffer: {},
      ...lights,
    },
    vis: {
      materialTable: { viewFor() {} },
      graphFrame: { bufferOn() {} },
      blendPipelines: {
        translucentShadow: {},
        layerMarks: { graphs: [], translucentShadow: ASKED },
      },
    },
    blendState: {
      preparedFrame: 5,
      waterItems: [],
      blendGpu: [{}, {}],
      runCount: 2,
      argsBuffer: {},
      slotPipelines: [0, 1],
      planRegion: { args: 0 },
      maxPlanEntries: 4,
      viewGroups: new WeakMap([
        [viewKey, { identity: { slot: 0 }, sharedGroups: [], filteredGroups: [] }],
      ]),
      slotOwns: [0, 1],
      ownSeeds: [0, 1],
      seeds: [0, 1],
      drawsPacked: new Uint32Array(8),
      frameViews: [{ exclude: 1 << 5, require: 0 }],
      ...blend,
    },
  } as unknown as WebgpuPagesRuntime
  landShadows(rt.lights)
  const view = {
    ...markingView(64, (label) => ({ label }) as GPUBuffer),
    depth: { label: 'depth' },
    view: { label: 'view' },
  }
  const image = {
    ...oneBinFrame(),
    settings: PAGED_SHADOW_DEFAULT_SHADOWS,
    view,
    ...frame,
  } as unknown as PagedShadowMarkingFrame
  const draw = () => encodeLayerMarks(rt, device, steps, res, marking, image)
  return { rt, device, res, marking, fake, passes, groups, draw, view, landed }
}
/** The same once its programs landed, its first image shown. */
async function ready(more?: Parameters<typeof session>[0]) {
  const made = session(more)
  startLayerMarks(made.rt)
  await pipelinesSettled(made.device)
  noteFirstImage(made.device)
  return made
}

test('every layer of the image is drawn once, over a cell a stride of the marking and nothing kept, whatever the quality', async () => {
  for (const quality of [0, 1]) {
    const { passes, draw, rt, fake } = await ready({ quality })
    assert.equal(draw(), 2)
    const [{ descriptor, draws, groups, viewport }] = passes
    assert.equal(passes.length, 1)
    assert.equal(draws.length, 2, 'the layer behind as the nearest')
    const [{ view, ...ops }] = [...descriptor.colorAttachments] as GPURenderPassColorAttachment[]
    assert.ok(view)
    assert.deepEqual(ops, { loadOp: 'clear', storeOp: 'discard' })
    assert.equal(descriptor.depthStencilAttachment, undefined)
    const target = fake.textures.filter(({ label }) => label === 'pagedShadow.marking.layerCells')
    assert.deepEqual(
      target.map(({ width, height }) => [width, height]),
      [[37, 21]],
    )
    assert.deepEqual(viewport, [0.25, 0.25, 32, 16, 0, 1], 'the image drawn, not the whole target')
    assert.deepEqual(groups, [1, 2, 0], 'the tables, the lights, then the items')
    assert.equal(rt.run.gpuDrawCalls, 2)
  }
})

test('the thin water is drawn with the layers where the water runs, and not where it does not', async () => {
  const blend = { waterItems: [{}], slotPipelines: [0, WATER_BASE] }
  assert.equal((await ready({ blend })).draw(), 2)
  assert.equal((await ready({ blend, context: { thinWater: false } })).draw(), 1, 'the pane alone')
})

test('over throttled maps the layers are marked by the stage that reads the bias of each map', async () => {
  const shadows = { ...PAGED_SHADOW_DEFAULT_SHADOWS, shadowDynamicResolutionLoadBudget: 1 }
  for (const throttled of [false, true]) {
    const { rt, device, res, passes, draw } = await ready({ frame: { throttled } })
    const { layerMarks } = rt.vis.blendPipelines!
    await Promise.all(layerMarksCompiles(rt, device, res.layout, shadows))
    draw()
    const stage = (over: boolean) => layerMarksStage(device, layerMarks, res.layout, over).at(0)
    assert.equal(passes[0]!.programs[0], stage(throttled))
    assert.notEqual(passes[0]!.programs[0], stage(!throttled))
  }
})

test('the throttle waits for the stage that marks the layers over throttled maps, no image held; without a layer it waits for none', async () => {
  const { rt, device, res } = await ready()
  const runs = () => layerMarksThrottled(rt, device, res.layout, PAGED_SHADOW_DEFAULT_SHADOWS)
  assert.equal(runs(), false)
  assert.equal(pipelinesCompiling(device), false)
  await pipelinesSettled(device)
  assert.equal(runs(), true)
  const none = session({ blend: { blendGpu: [] } })
  assert.ok(layerMarksThrottled(none.rt, none.device, res.layout, PAGED_SHADOW_DEFAULT_SHADOWS))
})

test('the pages are marked from the layers under the pixels and the froxels alike, and never for maps that mark none from the view', async () => {
  const drawn = async (more: object) => {
    const { draw } = await ready({
      frame: { settings: { ...PAGED_SHADOW_DEFAULT_SHADOWS, ...more } },
    })
    return draw()
  }
  assert.equal(await drawn({ shadowMarkPagesUseFroxels: false }), 2, 'the pixels')
  assert.equal(await drawn({ shadowMarkPagesUseFroxels: true }), 2, 'the froxels')
  assert.equal(await drawn({ shadowMarkPixelPages: false }), 0)
  assert.equal(await drawn({ shadowVirtualEnable: false }), 0)
})

test('nothing is encoded, bound nor asked without a layer, a light whose shadow they read, or a lit view', async () => {
  const store = (shadowedSuns: number, shadowedLocals: number, unlit = false) => ({
    lights: { store: { unlit, shadowedSuns, shadowedLocals } },
  })
  const without: Record<string, Parameters<typeof session>[0]> = {
    'no layer drawn': { blend: { runCount: 0 } },
    'no layer prepared for this image': { blend: { preparedFrame: 4 } },
    'no arguments': { blend: { argsBuffer: undefined } },
    'no light casts': store(0, 0),
    'a local light whose shadow no layer reads': store(0, 1),
    'an unlit view': store(1, 0, true),
    'no paged shadow': { lights: { pagedShadow: undefined } },
    'no shadow': { context: { shadowQuality: 0 } },
    'no view marked': { frame: { view: undefined } },
  }
  for (const [name, more] of Object.entries(without)) {
    const { draw, passes, groups } = await ready(more)
    assert.equal(draw(), 0, name)
    assert.deepEqual([passes.length, groups.length], [0, 0], name)
  }
  const none = session({ blend: { blendGpu: [] } })
  startLayerMarks(none.rt)
  assert.equal(none.fake.renderPipelines.length, 0, 'no program made for a scene without a layer')
})

test('a program still compiling holds no image: the layers are not marked until it lands', async () => {
  const { draw, passes, device, landed } = session()
  noteFirstImage(device)
  assert.equal(draw(), 0)
  assert.equal(passes.length, 0)
  await pipelinesSettled(device)
  assert.equal(landed.length, 1, 'its landing draws a still view again')
  assert.equal(draw(), 2)
})

test('the groups are made once while nothing they name moves', async () => {
  const { draw, groups } = await ready()
  draw()
  const made = groups.length
  draw()
  assert.equal(groups.length, made)
  assert.equal(groups.filter(({ label }) => label === LAYER_MARKS_LABEL).length, 2)
})

test('the stage writes no colour and no depth, and holds the eight storage buffers a fragment stage is given at least', () => {
  for (const shadow of [TRACES, ASKED]) {
    const code = layerMarksText(shadow, { water: true })
    const stage = code.slice(code.indexOf('@fragment fn fsLayerMarks'))
    assert.ok(stage.length > 0)
    assert.doesNotMatch(stage, /->|@location|frag_depth|textureStore/)
  }
  const recording = {
    createBindGroupLayout: (descriptor: object) => descriptor,
  } as unknown as GPUDevice
  const layouts = [radianceMarkBlendLayout, layerMarksTablesLayout, layerMarksLightsLayout].map(
    (layout) => layout(recording),
  )
  checkStageLimits('the layers’ mark stage', layouts)
  const storage = (layouts as unknown as GPUBindGroupLayoutDescriptor[])
    .flatMap(({ entries }) => [...entries])
    .filter(({ visibility, buffer }) => visibility & 2 && buffer?.type?.includes('storage'))
  assert.equal(storage.length, 8)
  // Every variable the stage's text declares is one its layouts hold.
  for (const [, group, binding] of layerMarksText(ASKED).matchAll(
    /@group\((\d)\) @binding\((\d+)\)/g,
  )) {
    const { entries } = layouts[+group!] as unknown as GPUBindGroupLayoutDescriptor
    assert.ok(
      [...entries].some((entry) => entry.binding === +binding!),
      `group ${group}, binding ${binding}`,
    )
  }
})

test('the vertex stage hands over the lanes the fragment reads its lobes from', () => {
  const text = layerMarksText(TRACES)
  assert.match(text, /materialLobesOf\(in\.ids\.w\)/)
  assert.match(text, /flat\) ids:vec4u/)
  assert.match(text, /\) uv:vec4f/)
})

test('the centre of each cell drawn is that of a pixel the stride keeps, every one of them within the target', () => {
  for (const stride of [1, 2, 3, 5, 128])
    for (const size of [1, 2, 7, 64, 2294, 4112]) {
      const [x, , width] = layerMarksViewport([size, size], [stride, stride])
      const [cells] = layerMarksCells([size, size], [stride, stride])
      assert.ok(x >= 0 && x + width <= cells, 'a viewport the device takes')
      const kept = Math.ceil(size / stride)
      for (const cell of [0, kept - 1]) {
        const pixel = ((cell + 0.5 - x) / width) * size
        assert.ok(Math.abs(pixel - (cell * stride + 0.5)) < 1e-6, `${stride}, ${size}, ${cell}`)
      }
      assert.ok(kept + 0.5 >= x + width, 'no cell past the image')
    }
})

test('the target is kept for the size of the targets, made again with them and given back with the marking', async () => {
  const { rt, fake, draw, marking } = await ready()
  const made = () => fake.textures.filter(({ label }) => label === 'pagedShadow.marking.layerCells')
  draw()
  rt.gpu.targetSize = [48, 24]
  draw()
  assert.equal(made().length, 1, 'a scale within the targets makes none')
  rt.gpu.allocatedSize = [96, 48]
  draw()
  assert.equal(made().length, 2)
  marking.destroy()
  destroyRetired(rt.gpu.device!)
  assert.ok(made().every((texture) => fake.destroyed.includes(texture)))
})

test('a derivative of the stage is a pixel\u2019s, those of a graph\u2019s own coordinates with the maps\u2019', () => {
  for (const graphs of [[], blendGraphPrograms()]) {
    const code = layerMarksShader(
      { graphs, offsets: NO_WPO, translucentShadow: ASKED },
      SUNS_LAYOUT,
      false,
    )
    const taken = [...code.matchAll(/(\S{0,20})\bdpd([xy])\(/g)]
    assert.ok(taken.length >= 8)
    for (const [, before, axis] of taken)
      assert.ok(before!.endsWith(`layerMarkPerPixel.${axis}*`), before)
    assert.doesNotMatch(code, /\bfwidth\(|dpd[xy](Fine|Coarse)/)
  }
})
