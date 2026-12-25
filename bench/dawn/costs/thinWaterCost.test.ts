// The thin water's cost measure: its options checked, its table with every pass of every case.
import test from 'node:test'
import assert from 'node:assert/strict'
import { calmest, costTable, IMAGE, thinWaterCostOptions, UNNAMED } from './thinWaterCost.ts'

test('the measure reads its counts and refuses what it does not know', () => {
  const { series, page } = thinWaterCostOptions(['--width', '640', '--height', '360'])
  assert.equal(series, 2)
  assert.deepEqual(page, { size: [640, 360], rounds: 4, warmup: 20, images: 40 })
  assert.throws(() => thinWaterCostOptions(['--images', '0']), /--images takes a positive integer/)
  assert.throws(() => thinWaterCostOptions(['--imags', '4']), /--imags/)
})

test('the calmest time is the tenth percentile', () => {
  assert.equal(calmest([9]), 9)
  assert.equal(calmest(Array.from({ length: 20 }, (_, i) => 20 - i)), 2)
})

test('the table holds every pass, however cheap, and what no pass names', () => {
  const passes = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`pass ${i}`, 0.125]))
  const table = costTable([
    { name: 'none', images: [{ imageMs: 4, passes }] },
    { name: 'whole', images: [{ imageMs: 9, passes: { ...passes, water: 5 } }] },
  ])
  assert.equal(Object.keys(table).length, 33)
  assert.deepEqual(table[IMAGE], { none: 4, whole: 9 })
  assert.deepEqual(table.water, { none: 0, whole: 5 })
  assert.deepEqual(table[UNNAMED], { none: 0.25, whole: 0.25 })
})
