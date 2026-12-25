// What the water tells the temporal pass of its bed once something was laid on the lit image over it, apart from the layers' targets
// (`laidOverWater`, #1774): the pass cannot tell the bed from it, so the image takes no place, and the next one's water reads its bed
// between four texels, no place told, until an image lays nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { laidOverWater } from '../../../post/taa/frameState.ts'
import { waterPlaced } from './waterPlaced.ts'

test('an image that lays something over the water takes no place, and the next one tells none', () => {
  const temporal = {
    frame: { active: true, laid: false, laidBefore: false },
    inputs: { place: {} as unknown },
    places: () => true,
  }
  const rt = {
    gpu: { targetSize: [50, 50], displaySize: [100, 100], temporal },
    run: { gate: {} },
  } as unknown as WebgpuPagesRuntime
  assert.equal(waterPlaced(rt, { factor: 1 }), 1)
  assert.equal(waterPlaced(rt, { factor: 2 }), 2)
  laidOverWater(rt)
  assert.equal(temporal.inputs.place, undefined)
  assert.equal(temporal.frame.laid, true)
  temporal.frame.laidBefore = temporal.frame.laid
  assert.equal(waterPlaced(rt, { factor: 1 }), 0)
  assert.equal(waterPlaced(rt, { factor: 2 }), 0)
})
