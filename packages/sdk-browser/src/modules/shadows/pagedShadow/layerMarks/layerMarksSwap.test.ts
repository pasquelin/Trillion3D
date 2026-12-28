// Blend programs built again take the place of those that draw once the mark of their layers' shadow pages is compiled too: no image between
// the two loses the pages of the layers it shows, and none waits. The same text compiles once, whatever source names it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnQuad } from '../../../../frame/backend/drawnQuad.fixture.ts'
import { BACKEND } from '../../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { stepUntil, turns } from '../../../../../../../tests/kit/turns.ts'
import { paneScene } from '../../../../blend/blendItems.fixture.ts'
import { followBlendWorld } from '../../../../blend/growth.ts'
import { BLEND_SAMPLED_TEXTURES_ALL } from '../../../../gpu/core/stageLimits.fixture.ts'
import { followFeedback } from '../../../../frame/prepare/feedbackVariant.ts'
import { noteFirstImage, pipelinesCompiling } from '../../../../lighting/deferred/compileLedger.ts'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { families } from '../../../../session/host/families.ts'
import {
  forgetSetMove,
  holdSetMove,
  sessionMapSettings,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import type { PagedShadowAsked } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowLightMaps.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { throttleOn } from '../frame/pagedShadowPipelines.ts'
import { setMoveHeld } from '../frame/pagedShadowSetMove.ts'
import {
  layerMarksCompiles,
  layerMarksReady,
  layerMarksStage,
  layerMarksThrottled,
} from './layerMarksStage.ts'

/** A device whose compiles are off the thread, and that grants the sorting of the layers. */
const DEVICE = {
  ...BACKEND,
  asyncPipelines: true,
  limits: {
    ...BACKEND.limits,
    maxStorageBuffersPerShaderStage: 10,
    maxSampledTexturesPerShaderStage: BLEND_SAMPLED_TEXTURES_ALL,
  },
}

/** The set of maps held: its text is not the one the opening compiled the marks for. */
const LAYOUT = pagedShadowLayout({
  coverMode: 'suns',
  fullMapCapacity: 63,
  sunMapCapacity: 18,
  prefilteredDistant: true,
})

/** Another set, of another text. */
const OTHER = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 })

/** A pane drawn under shadow maps, whose layers' marks land once `land` is called: `asked` counts their compiles. */
async function heldMarks() {
  const { rt } = await drawnQuad({}, paneScene(), DEVICE)
  const device = rt.gpu.device!
  noteFirstImage(device)
  await families.shadows.load()
  rt.lights.pagedShadow = { res: { layout: LAYOUT } } as never
  let land = () => {}
  const landed = new Promise<void>((settled) => (land = settled)),
    counts = { asked: 0 }
  const create = device.createRenderPipelineAsync.bind(device)
  device.createRenderPipelineAsync = async (descriptor) => {
    if (descriptor.fragment?.entryPoint === 'fsLayerMarks') {
      counts.asked++
      await landed
    }
    return create(descriptor)
  }
  const ready = () =>
    layerMarksStage(device, rt.vis.blendPipelines!.layerMarks, LAYOUT, false).ready
  return { rt, device, land, counts, ready }
}

/** What asks the programs built again, and the entry of the images meanwhile. */
const REBUILDS: Record<string, (rt: Awaited<ReturnType<typeof heldMarks>>['rt']) => () => void> = {
  'the world’s variant': (rt) => {
    Object.assign(rt.context, { sortedTranslucentPixels: true })
    return () => followBlendWorld(rt, rt.gpu.device!)
  },
  'the feedback variant': (rt) => {
    rt.vis.writesFeedback = !rt.vis.writesFeedback
    return () => followFeedback(rt, rt.gpu.device!)
  },
}
for (const [name, rebuild] of Object.entries(REBUILDS))
  test(`${name} is installed with its layers’ mark compiled, the programs in place drawing meanwhile`, async () => {
    const { rt, device, land, ready, counts } = await heldMarks()
    const opened = rt.vis.blendPipelines
    const enter = rebuild(rt)
    const entries = async () => {
      for (let entry = 0; entry < 8; entry++) {
        enter()
        await turns(10)
      }
    }
    await entries()
    assert.ok(counts.asked > 0, 'the marks compile')
    assert.equal(rt.vis.blendPipelines, opened, 'the programs in place draw on')
    assert.equal(pipelinesCompiling(device), false, 'no image waits')
    land()
    await entries()
    assert.notEqual(rt.vis.blendPipelines, opened, 'installed')
    assert.ok(ready(), 'its first image finds the mark made')
  })

test('programs built again over the same surfaces compile no mark of their own', async () => {
  const { rt, device, land, counts, ready } = await heldMarks()
  land()
  const { layerMarks } = rt.vis.blendPipelines!
  const first = layerMarksStage(device, layerMarks, LAYOUT, false)
  await first.prepare()
  const { asked } = counts
  assert.equal(layerMarksStage(device, { ...layerMarks }, { ...LAYOUT }, false), first)
  const opened = rt.vis.blendPipelines
  const enter = REBUILDS['the world’s variant']!(rt)
  for (let entry = 0; entry < 8; entry++) {
    enter()
    await turns(10)
  }
  assert.notEqual(rt.vis.blendPipelines, opened)
  assert.ok(ready())
  assert.equal(counts.asked, asked)
})

const THROTTLED = { ...PAGED_SHADOW_DEFAULT_SHADOWS, shadowDynamicResolutionLoadBudget: 1 }

test('the throttle runs once the mark of the layers over throttled maps landed with its own programs', async () => {
  const { rt, device, land } = await heldMarks()
  const runs = () => throttleOn(rt, device, LAYOUT, { shadows: THROTTLED } as never)
  for (let k = 0; k < 8; k++) {
    assert.equal(runs(), false, 'its layers\u2019 mark compiles')
    await turns(10)
  }
  land()
  await stepUntil(runs, 40, turns, 5)
  assert.equal(runs(), true)
})

test('a mark over throttled maps the device refused stops no throttle', async () => {
  const { rt, device } = await heldMarks()
  device.createRenderPipelineAsync = async () => {
    throw new GPUPipelineError('NO', { reason: 'validation' })
  }
  await Promise.all(layerMarksCompiles(rt, device, LAYOUT, THROTTLED))
  const { layerMarks } = rt.vis.blendPipelines!
  assert.equal(layerMarksStage(device, layerMarks, LAYOUT, true).ready, false)
  assert.equal(layerMarksThrottled(rt, device, LAYOUT, THROTTLED), true)
})

test('a mark the device refused for a reason that may pass holds no layer back: none waits for its retry', async () => {
  const { rt, device } = await heldMarks()
  device.createRenderPipelineAsync = async () => {
    throw new GPUPipelineError('NO', { reason: 'internal' })
  }
  const asked = () => layerMarksCompiles(rt, device, LAYOUT, PAGED_SHADOW_DEFAULT_SHADOWS)
  await Promise.all(asked())
  const { layerMarks } = rt.vis.blendPipelines!
  assert.equal(layerMarksStage(device, layerMarks, LAYOUT, false).ready, false)
  assert.deepEqual(asked(), [])
})

test('the throttled mark is made ahead where the settings throttle, and where they count the clusters', async () => {
  const { rt, device } = await heldMarks()
  const asked = (shadows: object) =>
    layerMarksCompiles(rt, device, LAYOUT, { ...PAGED_SHADOW_DEFAULT_SHADOWS, ...shadows }).length
  // The hold of the pages with either.
  assert.equal(asked({}), 2)
  assert.equal(asked({ shadowDynamicResolutionLoadBudget: 1 }), 3)
  assert.equal(asked({ shadowShowStats: 'clusters' }), 3)
})

test('programs waiting for their marks wait for those over the set of maps that came meanwhile', async () => {
  const { rt, device, land } = await heldMarks()
  // Programs of a text of their own, over either set.
  const translucentShadow = { quality: 1, localShadows: true }
  const source = { ...rt.vis.blendPipelines!.layerMarks, translucentShadow }
  let made = false
  void layerMarksReady(rt, source).then(() => (made = true))
  await turns(10)
  assert.equal(made, false)
  // Another set, whose text is its own: held until the first landed.
  rt.lights.pagedShadow = { res: { layout: OTHER } } as never
  land()
  await stepUntil(() => made, 40, turns, 5)
  assert.ok(layerMarksStage(device, source, OTHER, false).ready, 'the set in place')
})

test('a set of maps that landed waits on for the marks of blend programs that took their place meanwhile, once', async () => {
  const { rt, device, land, ready } = await heldMarks()
  Object.assign(sessionMapSettings(rt).shadows, PAGED_SHADOW_DEFAULT_SHADOWS)
  const from = rt.lights.pagedShadow!,
    asked = {} as PagedShadowAsked
  const move = { from, maps: {} as never, asked, next: LAYOUT, marked: {}, landed: true }
  holdSetMove(rt.lights, move)
  const held = () => setMoveHeld(rt, device, [], from, asked, 0)
  assert.equal(held(), true, 'the set held draws on')
  await turns(20)
  assert.equal(held(), true)
  land()
  await stepUntil(() => !held(), 40, turns, 5)
  assert.ok(ready(), 'swapped in with its marks')
  forgetSetMove(rt.lights)
})

test('a set asked while no layer is held notes no programs as marked: a first layer that joins is waited for', async () => {
  const { rt, device, land, ready } = await heldMarks()
  Object.assign(sessionMapSettings(rt).shadows, PAGED_SHADOW_DEFAULT_SHADOWS)
  const from = rt.lights.pagedShadow!,
    asked = {} as PagedShadowAsked,
    { blendGpu } = rt.blendState
  const move = { from, maps: {} as never, asked, next: LAYOUT, marked: {}, landed: true }
  holdSetMove(rt.lights, move)
  const held = () => setMoveHeld(rt, device, [], from, asked, 0)
  Object.assign(rt.blendState, { blendGpu: [] })
  assert.equal(held(), false, 'nothing to wait for')
  assert.equal(move.marked, undefined)
  Object.assign(rt.blendState, { blendGpu })
  assert.equal(held(), true, 'the first layer, of the programs in place')
  land()
  await stepUntil(() => !held(), 40, turns, 5)
  assert.ok(ready())
  forgetSetMove(rt.lights)
})
