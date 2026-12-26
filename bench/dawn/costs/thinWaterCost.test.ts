// The thin water's cost measure: its options checked, its table with every pass of every case.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WATER_PASS,
  WATER_TILES_PASS,
} from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import {
  calmest,
  costTable,
  IMAGE,
  SPAN,
  thinWaterCostOptions,
  UNNAMED,
  unreadTable,
} from './thinWaterCost.ts'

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

test('the table holds every pass, however cheap, the span of the water passes and what no pass names', () => {
  const passes = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`pass ${i}`, 0.125]))
  const table = costTable([
    { name: 'none', images: [{ imageMs: 4, passes, spans: passes }] },
    {
      name: 'whole',
      images: [
        {
          imageMs: 9,
          passes: { ...passes, [WATER_PASS]: 5, [WATER_TILES_PASS]: 0 },
          spans: { ...passes, [WATER_PASS]: 6, [WATER_TILES_PASS]: 0.5 },
        },
      ],
    },
  ])
  assert.equal(Object.keys(table).length, 36)
  assert.deepEqual(table[IMAGE], { none: 4, whole: 9 })
  assert.deepEqual(table[WATER_PASS], { none: 0, whole: 5 })
  assert.deepEqual(table[WATER_TILES_PASS], { none: 0, whole: 0 })
  assert.deepEqual(table[WATER_TILES_PASS + SPAN], { none: 0, whole: 0.5 })
  assert.deepEqual(table[UNNAMED], { none: 0.25, whole: 0.25 })
})

test('a pass beside another, its share 0 where its span is not, has its span told', () => {
  const beside = 'reflection trace',
    table = costTable([
      { name: 'none', images: [{ imageMs: 4, passes: { [beside]: 1 }, spans: { [beside]: 1 } }] },
      { name: 'whole', images: [{ imageMs: 4, passes: { [beside]: 0 }, spans: { [beside]: 2 } }] },
    ])
  assert.deepEqual(table[beside], { none: 1, whole: 0 })
  assert.deepEqual(table[beside + SPAN], { none: 1, whole: 2 })
})

test('a pass whose time was not read is no time of 0, and leaves its image’s other passes their own', () => {
  const image = (blend: number) => {
      const passes = { blend, bounce: 2 }
      return { imageMs: 5, passes, spans: passes }
    },
    taken = [
      { name: 'none' as const, images: [image(1), image(Number.NaN)] },
      { name: 'whole' as const, images: [image(Number.NaN), image(Number.NaN), image(0)] },
    ],
    table = costTable(taken)
  assert.deepEqual(table.blend, { none: 1, whole: Number.NaN }, 'one read of three tells nothing')
  assert.deepEqual(table.bounce, { none: 2, whole: 2 })
  assert.deepEqual(table[UNNAMED], { none: 2, whole: 3 })
  const count = { none: 1, whole: 2 }
  assert.deepEqual(unreadTable(taken), { blend: count, [IMAGE]: count, [UNNAMED]: count })
})

test('a case with no timed image is refused, never told as a time', () => {
  assert.throws(() => costTable([{ name: 'whole', images: [] }]), /whole: no image was timed/)
})
