// The requests for coplanar layers (`layerGrowth.ts`) while a grant is under way: one for the slots
// in flight joins that grant, one refused asks its own slots or asks again once the refusal's wait
// is out, and the bins each compiled are kept by slot count until the slots stand or the session
// stops. The grant itself is in `layerGrowth.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { grantDepthLayers, layerGrowthHeld } from './layerGrowth.ts'
import { binsAnswered } from './layerGrowth.fixture.ts'
import { MAX_RETRY_MS } from '../../gpu/core/backoff.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { flushCoplanarLayers } from '../../placement/coplanar/sessionCoplanar.ts'

test('a request that joined a larger grant the device refused asks its own slots, which the device grants', async () => {
  const { world, bins, release } = await binsAnswered()
  try {
    const { rt } = world,
      device = rt.gpu.device!
    assert.equal((await world.join(1)).refused, undefined)
    bins.answer = 'held'
    bins.uniformSlots = 2
    const four = grantDepthLayers(rt, device, [{ depthLayer: 3 }]),
      two = grantDepthLayers(rt, device, [{ depthLayer: 1 }])
    release()
    assert.equal(await four, false, 'the uniforms of four slots refused')
    assert.equal(await two, true, 'two slots granted')
    assert.equal(rt.vis.drawLayerSlots, 2)
    assert.deepEqual(
      bins.said.filter((phase) => phase === 'coplanar-layers-refused'),
      [],
      'a join refused says nothing of lifted placements',
    )
  } finally {
    release()
    world.dispose()
  }
})

test('slots the device refused for a lifted placement are asked again once the refusal’s wait is out, its timer waking the gate, never at each frame entry; the refusal said once while layer 0 holds the lifted rows', async (t) => {
  const { world, bins, release } = await binsAnswered()
  try {
    const { rt } = world,
      device = rt.gpu.device!
    assert.equal((await world.join(1)).refused, undefined)
    // A placement lifted two layers up by the detector, none waiting to be looked at.
    rt.vis.coplanar = { layOut() {}, layers: { pending: false, deepest: 2 }, compiled: 0 } as never
    bins.uniformSlots = 1
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const now = performance.now()
    let clock = now
    t.mock.method(performance, 'now', () => clock)
    // The uniforms the session opened with counted out: those asked for the lifted slots alone.
    const opened = bins.uniformsAsked
    const refused = (count: number) =>
      assert.deepEqual(
        [bins.uniformsAsked - opened, bins.uniformsRefused],
        [count, count],
        'the uniforms asked for the lifted slots, each refused',
      )
    flushCoplanarLayers(rt, device)
    assert.equal(await layerGrowthHeld(rt).granted, false)
    refused(1)
    // Within the wait: the frame entries ask nothing.
    for (let frame = 0; frame < 3; frame++) flushCoplanarLayers(rt, device)
    assert.equal(layerGrowthHeld(rt).granted, undefined, 'nothing asked within the wait')
    const woke: number[] = []
    t.mock.method(rt.run.gate, 'resourcesChanged', (cause: number) => void woke.push(cause))
    t.mock.timers.tick(MAX_RETRY_MS)
    assert.deepEqual(woke, [CAUSE.layersRetried], 'the wait over, its timer wakes the gate')
    clock = now + MAX_RETRY_MS
    flushCoplanarLayers(rt, device)
    assert.equal(await layerGrowthHeld(rt).granted, false)
    refused(2)
    assert.deepEqual(
      bins.said.filter((phase) => phase === 'coplanar-layers-refused'),
      ['coplanar-layers-refused'],
      'the refusal said once',
    )
    bins.uniformSlots = Infinity
    clock = now + 3 * MAX_RETRY_MS
    flushCoplanarLayers(rt, device)
    assert.equal(await layerGrowthHeld(rt).granted, true)
    assert.equal(rt.vis.drawLayerSlots, 3, 'asked again and granted')
  } finally {
    release()
    world.dispose()
  }
})

test('the bins a request compiled are kept by their slot count while a larger grant overtakes it, and let go once the slots stand or the session stops', async () => {
  const { world, bins, release } = await binsAnswered()
  let stopping = false
  try {
    const { rt } = world,
      device = rt.gpu.device!
    assert.equal((await world.join(1)).refused, undefined)
    bins.answer = 'held'
    bins.uniformSlots = 2
    const modules = bins.modules
    const two = grantDepthLayers(rt, device, [{ depthLayer: 1 }]),
      four = grantDepthLayers(rt, device, [{ depthLayer: 3 }])
    release()
    assert.deepEqual([await four, await two], [false, true])
    assert.equal(bins.modules - modules, 2, 'the bins of two slots compiled once, kept')
    bins.answer = 'held'
    const three = grantDepthLayers(rt, device, [{ depthLayer: 2 }])
    await pause(0)
    assert.deepEqual(layerGrowthHeld(rt).kept, [3, 4], 'each count its own bins')
    release()
    assert.equal(await three, false, 'three slots refused')
    assert.deepEqual(layerGrowthHeld(rt).kept, [3, 4], 'kept for the next ask')
    // No placement lifted past the slots in place: the flush lets them go.
    rt.vis.coplanar = { layOut() {}, layers: { pending: false, deepest: 1 }, compiled: 0 } as never
    flushCoplanarLayers(rt, device)
    assert.deepEqual(layerGrowthHeld(rt).kept, [], 'let go once the lifted placements lack none')
    bins.uniformSlots = 3
    bins.answer = 'held'
    const five = grantDepthLayers(rt, device, [{ depthLayer: 4 }])
    await pause(0)
    stopping = true
    world.dispose()
    release()
    assert.equal(await five, false)
    assert.deepEqual(layerGrowthHeld(rt).kept, [], 'let go at the stop')
  } finally {
    release()
    if (!stopping) world.dispose()
  }
})

test('a request of a session stopped makes no bins, and one a larger request overtook while its bins compiled grants nothing of its own', async () => {
  const { world, bins, release } = await binsAnswered()
  let stopping = false
  try {
    const { rt } = world,
      device = rt.gpu.device!
    assert.equal((await world.join(1)).refused, undefined)
    bins.answer = 'held'
    const modules = bins.modules
    const two = grantDepthLayers(rt, device, [{ depthLayer: 1 }]),
      four = grantDepthLayers(rt, device, [{ depthLayer: 3 }])
    release()
    assert.deepEqual([await two, await four], [true, true])
    assert.equal(rt.vis.drawLayerSlots, 4)
    assert.equal(
      bins.said.filter((phase) => phase === 'coplanar-layers-grown').length,
      1,
      'the four slots granted alone, never two first',
    )
    stopping = true
    world.dispose()
    const made = bins.modules
    assert.ok(made > modules)
    assert.equal(await grantDepthLayers(rt, device, [{ depthLayer: 5 }]), false)
    assert.equal(bins.modules, made, 'no bins made for a stopped session')
  } finally {
    release()
    if (!stopping) world.dispose()
  }
})
