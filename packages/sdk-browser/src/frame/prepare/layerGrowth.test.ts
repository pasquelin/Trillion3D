// The coplanar layers a source brings are granted in place (`layerGrowth.ts`): a session opened on
// pages of layer 0 draws one set of slots; a source whose pages stack three layers deep joins it, and
// the bins and the visibility uniforms are those of a session opened on all of them, the
// roots joined in the cut that drew the world — no other opened.
import test from 'node:test'
import assert from 'node:assert/strict'
import { primitive, session } from '../../placement/append/appendSession.fixture.ts'
import { BASE_SLOTS, slotCount } from '../../visibility/bins/contract.ts'
import { askVisibleStages } from '../render/visibleTables.ts'
import { visUniformLayout } from '../../gpu/bind/bindLayout.ts'
import { visUniformSlots } from '../../visibility/passes/uniforms.ts'
import { MAX_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { setTimeout as pause } from 'node:timers/promises'
import { grantDepthLayers } from './layerGrowth.ts'
import { queueTableGrowth } from './growthQueue.ts'

/** A session whose device answers the compiles of the bins' stages asked from now on as `answer`
 *  says: `held`, each one waiting for `release`; `refused`, rejected. */
async function binsAnswered() {
  const bins = { answer: 'given' as 'given' | 'held' | 'refused', waiting: [] as (() => void)[] }
  const world = await session(1_000, (device) => {
    // Every compute pipeline compiled off the thread, as a browser compiles them.
    const later = async (descriptor: GPUComputePipelineDescriptor) =>
      device.createComputePipeline(descriptor)
    device.createComputePipelineAsync = ((descriptor: GPUComputePipelineDescriptor) => {
      if (descriptor.compute.module.label !== 'Trillion3D raster bins' || bins.answer === 'given')
        return later(descriptor)
      if (bins.answer === 'refused') return Promise.reject(new Error('refused'))
      return new Promise((resolve) => bins.waiting.push(() => resolve(later(descriptor))))
    }) as GPUDevice['createComputePipelineAsync']
  })
  const release = () => {
    bins.answer = 'given'
    for (const go of bins.waiting.splice(0)) go()
  }
  return { world, bins, release }
}

test('a source whose pages stack deeper than the session’s slots is granted the slots it needs', async () => {
  const world = await session(1_000)
  try {
    const { vis } = world.rt
    // The first growth makes the cut over the world at a grown capacity: the cut the next join finds.
    assert.equal((await world.join(1)).refused, undefined)
    assert.equal(vis.drawLayerSlots, 1, 'opened on pages of layer 0')
    const device = world.rt.gpu.device!,
      stages = vis.binStages!
    const joined = await world.join(4, primitive(8, 'other', 2))
    assert.equal(joined.refused, undefined)
    assert.ok(joined.same, 'the cut that drew the world draws it still')
    assert.equal(vis.drawLayerSlots, 3, 'the layers it stacks, and layer 0')
    // The bins are made again for the new slots and compiled by the grant, before they are put in
    // place: the next frame entry finds them and asks no compile, so no frame is held on one.
    assert.ok(vis.binStages?.ready, 'the bins for the new slots compiled with the grant')
    askVisibleStages(world.rt, device)
    assert.equal(pipelinesCompiling(device), false, 'the frame after the grant waits for nothing')
    assert.notEqual(vis.binStages, stages, 'the bins made again for them')
    assert.equal(vis.binStages!.slots, slotCount(3))
    assert.equal(vis.binStages!.slots, 3 * BASE_SLOTS)
    assert.ok(
      vis.visUniform!.size >= visUniformLayout(device.limits, visUniformSlots(vis)).bytes,
      'a uniform slot for each draw slot',
    )
  } finally {
    world.dispose()
  }
})

test('the bins of slots granted compile outside the growth queue: a growth queued meanwhile waits for no compile', async () => {
  const { world, bins, release } = await binsAnswered()
  try {
    const { rt } = world
    assert.equal((await world.join(1)).refused, undefined)
    bins.answer = 'held'
    const granted = grantDepthLayers(rt, rt.gpu.device!, [{ depthLayer: 2 }])
    // A texture atlas's lane, a pool's growth, a capture: the growths the grant queues with.
    const queued = queueTableGrowth(rt, async () => 'grown')
    const first = await Promise.race([
      queued,
      pause(200, undefined, { ref: false }).then(() => 'held behind the compile'),
    ])
    assert.equal(first, 'grown', 'the queue is not held by the bins compiling')
    assert.equal(rt.vis.drawLayerSlots, 1, 'the slots wait for their bins')
    release()
    assert.equal(await granted, true)
    assert.equal(rt.vis.drawLayerSlots, 3)
    assert.ok(
      rt.vis.binStages?.ready && rt.vis.binStages.layerSlots === 3,
      'put in place with them',
    )
  } finally {
    release()
    world.dispose()
  }
})

test('slots granted whose bins the device refused are put in place, and the next frame entry asks their bins again', async () => {
  const { world, bins, release } = await binsAnswered()
  try {
    const { rt } = world,
      device = rt.gpu.device!
    assert.equal((await world.join(1)).refused, undefined)
    const stages = rt.vis.binStages!
    bins.answer = 'refused'
    assert.equal(await grantDepthLayers(rt, device, [{ depthLayer: 2 }]), true)
    assert.equal(rt.vis.drawLayerSlots, 3, 'the slots granted all the same')
    assert.equal(rt.vis.binStages, stages, 'no bins of the refused compile put in place')
    release()
    askVisibleStages(rt, device)
    assert.equal(rt.vis.binStages!.layerSlots, 3, 'the frame entry makes them again')
    assert.ok(pipelinesCompiling(device), 'and its frames wait for them, asked')
  } finally {
    release()
    world.dispose()
  }
})

test('a source whose layers the slots hold takes none, and one past the cache’s deepest is held to it', async () => {
  const world = await session(1_000)
  try {
    const { vis } = world.rt
    assert.equal((await world.join(2, primitive(8, 'other', 2))).refused, undefined)
    askVisibleStages(world.rt, world.rt.gpu.device!)
    const stages = vis.binStages!
    assert.equal((await world.join(2, primitive(9, 'other', 1))).refused, undefined)
    askVisibleStages(world.rt, world.rt.gpu.device!)
    assert.equal(vis.binStages, stages, 'layer 1 is held: the bins stay')
    assert.equal(vis.drawLayerSlots, 3)
    assert.equal((await world.join(2, primitive(10, 'other', 99))).refused, undefined)
    assert.equal(vis.drawLayerSlots, 1 + MAX_DEPTH_LAYER, 'no deeper than the cache describes')
  } finally {
    world.dispose()
  }
})
