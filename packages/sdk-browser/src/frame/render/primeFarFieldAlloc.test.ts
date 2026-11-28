// The allocation measure first, alone in its process: it sets the optimiser's flags before any
// code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { createPlacementRows, seatFarField, seatRowSources } from '../../placement/rows/rows.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { farFieldOf } from './primeFarField.ts'

// An image whose scene moved and whose row's source was written by its writer (`seatRowSources`)
// reads the primed draw's far-field set again, every root walked: a set that stands is the array it
// was, read into words held from read to read, the keys it was read under written in place. Such a
// read, and the write, allocate nothing.

/** Three tables of rows, one flagging every third row, and ten meshes at their own world, every
 *  other flagged. */
function runtime() {
  const roots: ClusterRoot<PageRec>[] = []
  for (let table = 0; table < 3; table++) {
    const mesh = new Mesh(),
      rows = createPlacementRows(16, new Array<Mesh>(16).fill(mesh))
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

test('an image whose scene and a row’s source moved reads its set allocating nothing', () => {
  const rt = runtime(),
    revisions = rt.run.gate.revisions,
    first = farFieldOf(rt),
    { rows } = rt.layout.selectionRoots[0].placement!,
    sources = rows.sources!,
    // Of no far-field row, its mesh and another of no flag: the set stands, read again each image.
    drawn = [sources[0]!, new Mesh()]
  let changed = 0
  const image = (i: number) => {
    revisions.scene++
    seatRowSources(rows, sources, 0, 1, drawn[i & 1])
    if (farFieldOf(rt) !== first) changed++
  }
  const bytes = grown(image, [farFieldOf, seatRowSources])
  assert.equal(first.count, 11, 'six rows and five meshes flagged')
  assert.equal(changed, 0, 'the set held at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
