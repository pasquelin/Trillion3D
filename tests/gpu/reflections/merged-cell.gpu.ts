// A far building the cut draws as a merged cell stands in the mirrors the image does not hold it in (`mergedCellPage.ts`, #1770): a merged
// level gives its cells a distance field by default, which the reflections' rays march. Before, the cell had none unless its layer asked:
// its objects' fields left the world field as the cell took their place, and the mirror showed the background. A layer that refuses the
// field (`allowDistanceField: false`) still leaves its cells out: read beside it, it shows that nothing else answers. The expected image is
// analytic: the tower turned about the mirror's plane, seen from the eye.
//
//   node bench/dawn/proofs.ts tests/gpu/reflections/merged-cell.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import type { MergedCellReading } from './mergedCellPage.ts'

test('a mirror shows a merged tower the image does not hold, by default, and not where its layer refuses a field', async () => {
  const page = (await loadPage(
    resolve(import.meta.dirname, 'mergedCellPage.ts'),
    'mergedCell',
  )) as typeof import('./mergedCellPage.ts')
  const errors: string[] = []
  const readings = (await runOnDawn(page.run, undefined, errors)) as MergedCellReading[]
  console.log(JSON.stringify(readings))
  assert.deepEqual(errors, [])
  for (const { field, inside, outside, stray, ...reading } of readings) {
    assert.deepEqual(reading.errors, [], `${field}: the devices raised errors`)
    assert.ok(reading.held, `${field}: not held`)
    assert.ok(inside > 5000 && outside > 5000, `${field}: the tower's image is too small to judge`)
    assert.ok(stray <= 0.01 * outside, `${field}: ${stray} of ${outside} pixels out of it are red`)
  }
  const [byDefault, refused] = readings as [MergedCellReading, MergedCellReading]
  assert.ok(
    byDefault.shown >= 0.95 * byDefault.inside,
    `${byDefault.shown} of ${byDefault.inside} pixels show the tower`,
  )
  assert.equal(refused.shown, 0, 'without a field the tower is in no reflection')
})
