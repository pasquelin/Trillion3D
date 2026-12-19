// A placement the detector lifts over a coplanar one draws on its layer once the session grants the slots that layer needs
// (`askLiftedSlots`, `layerGrowth.ts`). While the grant is under way it draws on layer 0, where the two still fight pixel by
// pixel: a still view keeps drawing till the slots stand (`coplanarPending`), never held on that image — the coplanar order's
// proof read it on the first layer a world asked (`coplanar-order.gpu.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { layerGrowthHeld } from './layerGrowth.ts'
import { binsAnswered } from './layerGrowth.fixture.ts'
import { flushCoplanarLayers } from '../../placement/coplanar/sessionCoplanar.ts'
import { unsettledMask, unsettledReasons } from '../loop/unsettled.ts'

test('a still view keeps drawing while the slots of a lifted placement are granted, and holds once they stand', async () => {
  const { world, bins, release } = await binsAnswered()
  try {
    const { rt } = world,
      device = rt.gpu.device!
    assert.equal((await world.join(1)).refused, undefined)
    const pending = () => unsettledReasons(unsettledMask(rt)).includes('coplanarPending')
    // A placement lifted one layer up by the detector, none waiting to be looked at.
    rt.vis.coplanar = { layOut() {}, layers: { pending: false, deepest: 1 }, compiled: 0 } as never
    assert.equal(rt.vis.drawLayerSlots, 1)
    bins.answer = 'held'
    flushCoplanarLayers(rt, device)
    const granted = layerGrowthHeld(rt).granted
    assert.ok(granted, 'the slots asked')
    assert.equal(pending(), true, 'the grant under way')
    release()
    assert.equal(await granted, true)
    assert.equal(rt.vis.drawLayerSlots, 2)
    assert.equal(pending(), false, 'the slots stand')
  } finally {
    release()
    world.dispose()
  }
})
