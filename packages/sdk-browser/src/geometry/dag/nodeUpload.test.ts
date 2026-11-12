// A cut sends its node table once at creation, and nothing of residency ever lands in it: the cut
// rule's bits live in the cold table (`residencyUpload.ts`), so no second copy of the nodes follows
// when the cut's runtime opens nor when pages arrive. Proved on generated fields of placements, the
// bytes written to the nodes' record table counted on the recording device, the table the device
// holds compared with the packing's, and the packing's nodes compared, word for word, before and
// after every page is made resident.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { FakeTexture } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { textureExtent } from '../../gpu/core/textureExtent.ts'
import { NODE_TABLE } from './nodeTable.ts'
import { createGpuDagSelection } from './selection/selection.ts'
import { packDagSelection } from './pack/pack.ts'
import { hostStretches } from './hostStretches.fixture.ts'
import { uploadResidency } from './readiness.fixture.ts'
import { placementField } from './placement/placementTree.fixture.ts'

for (const side of [1, 4, 12])
  test(`${side * side} placements: the node table is written once, and residency never writes it`, async () => {
    const roots = placementField(side, 6)
    const dag = packDagSelection(roots)
    const fake = fakeDevice({ limits: { maxBufferSize: 1 << 28 } })
    const cut = await createGpuDagSelection(fake.device, dag, { roots: hostStretches(dag) })
    assert.ok(cut, 'the cut is made')
    const writes = fake.textureWrites.filter(
      ({ destination }) => destination.texture.label === NODE_TABLE.label,
    )
    const texels = writes.reduce((sum, { size }) => {
      const [width, rows, layers] = textureExtent(size)
      return sum + width * rows * layers
    }, 0)
    assert.equal(texels * 16, dag.nodes.byteLength, 'one copy of the table, no more')
    // What the device holds is the packing's table: a node a record, one field, laid as the table
    // was (`nodeTable.ts`).
    const held = (writes[0].destination.texture as unknown as FakeTexture).words!
    const fresh = packDagSelection(roots)
    const words = new Uint32Array(fresh.nodes.buffer).slice()
    assert.deepEqual(held.subarray(0, fresh.nodes.length), words)
    // Every page resident: the residency writes its bits, never a node word.
    uploadResidency(fresh, new Uint8Array(fresh.pageCount).fill(1))
    assert.deepEqual(new Uint32Array(fresh.nodes.buffer), words, 'no node word moved')
    cut.dispose()
  })
