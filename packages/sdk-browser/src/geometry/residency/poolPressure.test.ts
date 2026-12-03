import test from 'node:test'
import assert from 'node:assert/strict'
import { geometryPoolFor } from '../../session/memory/pools.ts'
import { MIB } from '../../../../math/src/constants.ts'
import {
  DEFAULT_STREAMING_QUALITY_MAX_POOL_PERCENT,
  DEFAULT_STREAMING_QUALITY_MIN_POOL_PERCENT,
  DEFAULT_STREAMING_QUALITY_MIN_SCALE,
} from '../../../../sdk-core/src/contracts/streamingOptions.ts'
import { createPoolPressure, pressureSlots } from './poolPressure.ts'

const marks = {
  minPoolPercent: DEFAULT_STREAMING_QUALITY_MIN_POOL_PERCENT,
  maxPoolPercent: DEFAULT_STREAMING_QUALITY_MAX_POOL_PERCENT,
  minScale: DEFAULT_STREAMING_QUALITY_MIN_SCALE,
}
/** A scene of ten pages, two of them root grains, in a 512 MiB budget: its pool shrunk to it. */
const scene = geometryPoolFor({
  budgetBytes: 512 * MIB,
  pageBytes: 1500,
  uniquePages: 10,
  rootPages: 2,
})
/** A scene past a page cap of four streaming slots. */
const capped = geometryPoolFor({
  ...{ budgetBytes: 512 * MIB, pageBytes: 1500, uniquePages: 100, rootPages: 2 },
  maxResidentPages: 4,
})

test('a pool shrunk to its scene is read against its budget: asking for all of it presses nothing', () => {
  const slots = pressureSlots(scene, 0)
  assert.equal(slots, scene.budgetSlots - 2)
  const pressure = createPoolPressure()
  for (let k = 0; k < 100; k++) pressure.update((8 / slots) * 100, marks)
  assert.equal(pressure.scale, 1)
})

test('a pool its budget bounds is pressed by asking for more than it holds', () => {
  assert.equal(pressureSlots(capped, 0), 4)
  const pressure = createPoolPressure()
  for (let k = 0; k < 3; k++) pressure.update((4 / pressureSlots(capped, 0)) * 100, marks)
  assert.ok(pressure.scale < 1)
})

test('a root cover past the grains takes its slots off the streaming', () => {
  assert.equal(pressureSlots(scene, 5), scene.budgetSlots - 5)
  assert.equal(pressureSlots(capped, 5), 1)
  assert.equal(pressureSlots(capped, 20), 0)
})
