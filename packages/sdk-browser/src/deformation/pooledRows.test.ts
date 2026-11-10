// The float-pool blocks' table (`pooledRows.ts`) is written into the one placed before while that
// holds it — a growth that adds a few rows, a terrain component that switches to a level it keeps,
// makes no buffer, so the device's ledger and the frame targets it funds stay as they were — and
// otherwise into one twice as large at least, as a growing list doubles (`grownLength`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { WORKGROUP_THREADS } from '../gpu/dispatch/grid.ts'
import { ROW_WORDS } from '../visibility/types.ts'
import { pooledDeformationRows } from './pooledRows.ts'
import type { DeformationOutput } from '../geometry/selection/types.ts'
import type { GeometryBlock } from '../geometry/rows/page/pageRowMaterial.ts'
import type { Geometry } from '../../../sdk-core/src/world/geometry/geometry.ts'

const LABEL = 'Trillion3D pooled deformation rows'
const block = { vertexBase: 0, dynamic: true } as GeometryBlock

/** `count` float-pool blocks of one pass of the stage's group each: a row each. */
const blocks = (count: number): DeformationOutput[] =>
  Array.from({ length: count }, () => ({
    from: 0,
    count: WORKGROUP_THREADS,
    pool: { attributes: {} as Geometry['attributes'] },
  }))

test('the table is written into the one held while it fits it, else into one twice as large', () => {
  const { device, buffers, writes } = fakeDevice()
  const made = () => buffers.filter((buffer) => buffer.label === LABEL)
  const upload = (count: number, held?: GPUBuffer) =>
    pooledDeformationRows(undefined, blocks(count)).upload(device, 0, () => block, held)!
  const rowBytes = ROW_WORDS * 4
  const first = upload(3)
  assert.deepEqual([made().length, first.table.size, first.count], [1, 3 * rowBytes, 3])
  // One row more: past it, a table twice as large.
  const grown = upload(4, first.table)
  assert.deepEqual([made().length, grown.table.size, grown.count], [2, 6 * rowBytes, 4])
  // Two rows more, then one fewer: written in place, no buffer made.
  const more = upload(6, grown.table),
    fewer = upload(5, more.table)
  assert.deepEqual(
    [made().length, more.table, fewer.table, more.count, fewer.count],
    [2, grown.table, grown.table, 6, 5],
  )
  const last = writes.at(-1)!
  assert.deepEqual([last.buffer, last.data.byteLength], [grown.table, 5 * rowBytes], 'its rows')
})
