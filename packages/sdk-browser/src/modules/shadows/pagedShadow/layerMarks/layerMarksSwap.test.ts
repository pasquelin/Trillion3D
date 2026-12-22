// Blend programs built again take the place of those that draw once the mark of their layers' shadow pages is compiled too: no image between
// the two loses the pages of the layers it shows, and none waits. The same text compiles once, whatever source names it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnQuad } from '../../../../frame/backend/drawnQuad.fixture.ts'
import { BACKEND } from '../../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { turns } from '../../../../../../../tests/kit/turns.ts'
import { paneScene } from '../../../../blend/blendItems.fixture.ts'
import { followBlendWorld } from '../../../../blend/growth.ts'
import { BLEND_SAMPLED_TEXTURES_ALL } from '../../../../gpu/core/stageLimits.fixture.ts'
import { followFeedback } from '../../../../frame/prepare/feedbackVariant.ts'
import { noteFirstImage, pipelinesCompiling } from '../../../../lighting/deferred/compileLedger.ts'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { families } from '../../../../session/host/families.ts'
import { layerMarksStage } from './layerMarksStage.ts'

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
