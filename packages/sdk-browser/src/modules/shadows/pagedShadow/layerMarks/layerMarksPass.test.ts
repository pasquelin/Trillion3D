// The pass that marks the shadow pages of the blended layers and the water (`layerMarksPass.ts`): what it draws and into what, when it
// is encoded, and that no image is held for its programs. What a fragment marks is run in `../markedReceiver.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  noteFirstImage,
  pipelinesCompiling,
  pipelinesSettled,
} from '../../../../lighting/deferred/compileLedger.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { ready, session } from './layerMarksSession.fixture.ts'
import { sheet } from '../../../water/kit.fixture.ts'
import { WATER_BASE } from '../../../../blend/plan/planCull.ts'
import { radianceMarkBlendLayout } from '../../../../blend/radianceMarkStage.ts'
import { checkStageLimits } from '../../../../../../../tests/kit/fakeDevice/limitRules.ts'
import { ASKED, layerMarksText, TRACES } from '../markedMaps.fixture.ts'
import {
  LAYER_MARKS_LABEL,
  layerMarksCompiles,
  layerMarksLightsLayout,
  layerMarksStage,
  layerMarksTablesLayout,
  layerMarksThrottled,
  startLayerMarks,
} from './layerMarksStage.ts'

/** A cell of 3 by 2 pixels. */
const UNEVEN = {
  ...PAGED_SHADOW_DEFAULT_SHADOWS,
  shadowPageMarkingPixelStrideX: 3,
  shadowPageMarkingPixelStrideY: 2,
}

test('every layer of the image is drawn once, over a cell a stride of the marking and nothing kept, whatever the quality', async () => {
  for (const quality of [0, 1]) {
    const { passes, draw, rt, fake } = await ready({ quality, frame: { settings: UNEVEN } })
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
      [[25, 21]],
    )
    assert.deepEqual(
      viewport,
      [0.5 - 0.5 / 3, 0.25, 64 / 3, 16, 0, 1],
      'the image drawn, not the whole target',
    )
    assert.deepEqual(groups, [1, 2, 0], 'the tables, the lights, then the items')
    assert.equal(rt.run.gpuDrawCalls, 2)
  }
})

test('the thin water is drawn with the layers where the water runs and is in view, and not elsewhere', async () => {
  const water = (x: number) => ({
    waterItems: [sheet([x, 0, 0, x + 0.5, 0.5, 0.5], null)],
    slotPipelines: [0, WATER_BASE],
  })
  assert.equal((await ready({ blend: water(0) })).draw(), 2)
  assert.equal(
    (await ready({ blend: water(3) })).draw(),
    1,
    'the pane alone, the water out of view',
  )
  const context = { thinWater: false }
  assert.equal((await ready({ blend: water(0), context })).draw(), 1, 'the pane alone')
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

test('the layers marked are those held, or those the scene declares before their pages join; without either none is compiled', () => {
  const asked = (blend: object, declared: number) => {
    const { rt, device, res } = session({ blend })
    Object.assign(rt.vis, { shadeCensus: { blendedSurfaces: Array(declared).fill({}) } })
    return layerMarksCompiles(rt, device, res.layout, PAGED_SHADOW_DEFAULT_SHADOWS).length
  }
  // The mark, and the hold of the pages it asked.
  assert.equal(asked({}, 0), 2)
  assert.equal(asked({ blendGpu: [] }, 1), 2, 'declared alone')
  assert.equal(asked({ blendGpu: [] }, 0), 0)
})
