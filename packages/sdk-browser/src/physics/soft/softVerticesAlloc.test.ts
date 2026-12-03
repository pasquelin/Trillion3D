// A page's soft body drawn at each image between its two states makes nothing (`createSoftVertices`):
// asked whether it is still drawn, then drawn, its page — mesh, physics, vertex map — is its slot's
// record written in place, and its vertices between the two states are written into its own list,
// where each ask made the page's record and each draw a view of a shared list. Measured as the
// optimiser compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`,
// imported first): an object made an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { plane } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { drawnCloth, softRecords } from './softDrawn.fixture.ts'

test('a soft body drawn at each image between its two states makes nothing', () => {
  // A geometry of positions alone, its four vertices on the two simulated ones: drawn in place, no
  // normal to make again.
  const geometry = plane()
  geometry.deleteAttribute('normal')
  const { physics, id, soft } = drawnCloth(geometry, Uint32Array.of(0, 1, 1, 0))
  soft.receive({ words: softRecords(id, [0, 0, 0, 2, 0, 0]), befores: null }, 1)
  soft.receive({ words: softRecords(id, [0, 4, 0, 4, 0, 0]), befores: null }, 1)
  assert.equal(soft.apply(0.5, false), true, 'on its way')
  assert.deepEqual([...physics.vertices!].slice(0, 6), [0, 2, 0, 3, 0, 0], 'half way')
  let still = 0
  const bytes = grown(() => {
    if (soft.apply(0.5, false)) still++
  })
  assert.ok(still > 0, 'drawn between its states at each run')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
