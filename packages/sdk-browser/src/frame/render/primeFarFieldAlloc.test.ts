// The allocation measure first, alone in its process: it sets the optimiser's flags before any
// code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { createPlacementRows, seatFarField } from '../../placement/rows/rows.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { farFieldOf } from './primeFarField.ts'

// An image whose scene moved reads the primed draw's far-field set again, every root walked: a set
// that stands is the array it was, read into words held from read to read, the keys it was read
// under written in place. Such a read allocates nothing.

/** Three tables of rows, one flagging every third row, and ten meshes at their own world, every
 *  other flagged. */
function runtime() {
  const roots: ClusterRoot<PageRec>[] = []
  for (let table = 0; table < 3; table++) {
    const rows = createPlacementRows(16),
      mesh = new Mesh()
    rows.sources = Array.from({ length: 16 }, () => mesh)
    if (table === 1) for (let i = 0; i < 16; i += 3) seatFarField(rows, i, true)
    const pages = [{ drawSource: {} }] as unknown as PageRec[]
    for (let index = 0; index < 16; index++)
      roots.push({ pages, placement: { rows, index } } as unknown as ClusterRoot<PageRec>)
  }
  for (let k = 0; k < 10; k++) {
    const node = new Mesh()
    node.farField = k % 2 === 0
    roots.push({ pages: [{ drawSource: { node } }] } as unknown as ClusterRoot<PageRec>)
  }
  return {
    layout: { selectionRoots: roots, ranksEpoch: 0 },
    run: { gate: { revisions: { scene: 0 } } },
  } as unknown as WebgpuPagesRuntime
}

test('an image whose scene moved reads a far-field set that stands allocating nothing', () => {
  const rt = runtime(),
    revisions = rt.run.gate.revisions,
    first = farFieldOf(rt)
  let changed = 0
  const image = () => {
    revisions.scene++
    if (farFieldOf(rt) !== first) changed++
  }
  const bytes = grown(image, [farFieldOf])
  assert.equal(first.count, 11, 'six rows and five meshes flagged')
  assert.equal(changed, 0, 'the set held at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
