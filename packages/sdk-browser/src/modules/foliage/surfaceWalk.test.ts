// A surface query's walk makes nothing, whatever the models, copies and tiles it meets: a box walked
// to a copy and its tiles, a ray through the copies' tree, ten thousand times each. A file of its
// own: what a process has run decides what the optimiser has seen, and the read count of
// `surfaceCopies.test.ts` hands the copies' matrices to every reader through a proxy, which a page
// never does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { leastHeapGrowth } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { families } from '../../session/host/families.ts'
import { raycastNow } from './surfaceQueries.ts'
import { overlapNow } from './surfaceOverlap.ts'
import { boxAt, copiesOf, down } from './surfaceCopies.fixture.ts'

await families.modelCopies.load()

test('a query that meets no triangle makes nothing, its walk through the copies included', async (t) => {
  const { copies } = await copiesOf(t, 1000)
  // A box within copy 1's box, between its floors 2 and 4 up: the copy walked, its tiles' boxes
  // tested, no triangle met; a ray between copies 0 and 1, through the tree's nodes.
  const models = [copies],
    inside = boxAt(20.5, 3),
    between = down(10.5)
  assert.deepEqual([overlapNow(models, inside), raycastNow(models, between)], [null, null])
  const least = leastHeapGrowth(() => {
    overlapNow(models, inside)
    raycastNow(models, between)
  })
  assert.ok(least < 50_000, `${least} bytes over ten thousand pairs of queries`)
})
