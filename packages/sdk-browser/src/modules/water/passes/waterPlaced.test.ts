// What the water tells the temporal pass of its bed once something was laid on the lit image over it, apart from the layers' targets
// (`laidOverWater`, #1774): the pass cannot tell the bed from it, so the image takes no place, and the next one's water reads its bed
// between four texels, no place told, until an image lays nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { laidOverWater } from '../../../post/taa/frameState.ts'
import { encodeAfterWater } from '../../../frame/render/encodeClouds.ts'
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
  const placed = (factor: number, thinWaterSteadyBed = true) =>
    waterPlaced(rt, { factor }, { thinWaterSteadyBed })
  assert.equal(placed(1), 1)
  assert.equal(placed(2), 2)
  assert.equal(placed(1, false), 0, 'the setting off')
  laidOverWater(rt)
  assert.equal(temporal.inputs.place, undefined)
  assert.equal(temporal.frame.laid, true)
  temporal.frame.laidBefore = temporal.frame.laid
  assert.equal(placed(1), 0)
  assert.equal(placed(2), 0)
})

test('clouds laid over the water take its place away where the eye stands above their base, and there alone', () => {
  for (const over of [false, true]) {
    let composed = 0
    const temporal = { inputs: { place: {} as object | undefined }, frame: { laid: false } }
    const deferred = { stage: 'water', over, compose: () => composed++ }
    encodeAfterWater({ gpu: { clouds: { deferred }, temporal } } as never)
    assert.deepEqual([composed, !!temporal.inputs.place, temporal.frame.laid], [1, !over, over])
  }
})
