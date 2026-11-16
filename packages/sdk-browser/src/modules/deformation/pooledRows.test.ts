// The float-pool blocks' table (`pooledRows.ts`) is written into the one placed before while that
// holds it — a growth that adds a few rows, a terrain component that switches to a level it keeps,
// makes no buffer, so the device's ledger and the frame targets it funds stay as they were — and
// otherwise into one twice as large at least, as a growing list doubles (`grownLength`). Into the
// table held, the rows of the blocks that read as they were written are not written again: a growth
// writes the blocks it appended alone, as the reference uploads the primitives an update added.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { replayWrites } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { WORKGROUP_THREADS } from '../../gpu/dispatch/grid.ts'
import { ROW_WORDS } from '../../visibility/types.ts'
import { PAGE_INFO } from '../../visibility/pageInfo.ts'
import { pooledDeformationRows, type PooledTable } from './pooledRows.ts'
import type { SessionDeformation } from './session.ts'
import { DEFORM_VERTEX_WORDS } from '../../visibility/shader/deformedVertexWords.ts'
import type { DeformationOutput } from '../../geometry/selection/types.ts'
import type { GeometryBlock } from '../../geometry/rows/page/pageRowMaterial.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'

const LABEL = 'Trillion3D pooled deformation rows'
const rowBytes = ROW_WORDS * 4

/** The geometry of block `k` of a list: its vertices from `100 k`. */
const attributesOf = (k: number) => ({ k }) as unknown as Geometry['attributes']
const blockOf = (attributes: Geometry['attributes']) =>
  ({ vertexBase: 100 * (attributes as unknown as { k: number }).k, dynamic: true }) as GeometryBlock

/** The worlds the blocks' placements stand on, each holding the word of the record it reads. */
const worlds = Array.from({ length: 8 }, () => ({ word: 0 }))
const session = {
  wordOfWorld: (world: { word: number }) => world.word,
} as unknown as SessionDeformation

/** `count` float-pool blocks, the first `long` of two passes of the stage's group, the others of
 *  one: the rows each takes. */
const blocks = (count: number, long = 0): DeformationOutput[] =>
  Array.from({ length: count }, (_, k) => ({
    from: 0,
    count: (k < long ? 2 : 1) * WORKGROUP_THREADS,
    pool: { attributes: attributesOf(k), world: worlds[k] as never },
  }))

/** Uploads into the table the GPU holds a copy of, and reads it: the rows' first vertices. */
function twin() {
  const { device, buffers, writes } = fakeDevice()
  const copies = new Map<GPUBuffer, ArrayBuffer>()
  const upload = (list: DeformationOutput[], held?: PooledTable, base = 0) => {
    const sent = writes.splice(0)
    for (const write of sent) {
      if (!copies.has(write.buffer)) copies.set(write.buffer, new ArrayBuffer(write.buffer.size))
      replayWrites(copies.get(write.buffer)!, [write])
    }
    return pooledDeformationRows(session, list).upload(device, base, blockOf, held)!
  }
  /** The rows the last upload wrote, as the runs of its writes, and the first vertex of each row the
   *  GPU holds. */
  const read = (table: PooledTable) => {
    const runs = writes.map(({ offset, data }) => [offset / rowBytes, data.byteLength / rowBytes])
    for (const write of writes.splice(0)) {
      if (!copies.has(write.buffer)) copies.set(write.buffer, new ArrayBuffer(write.buffer.size))
      replayWrites(copies.get(write.buffer)!, [write])
    }
    const words = new Uint32Array(copies.get(table.table)!)
    const vertices = Array.from(
      { length: table.count },
      (_, row) => words[row * ROW_WORDS + PAGE_INFO.at.vertexBase],
    )
    return { runs, vertices }
  }
  const made = () => buffers.filter((buffer) => buffer.label === LABEL).length
  return { upload, read, made }
}

test('the table is written into the one held while it fits it, else into one twice as large', () => {
  const { upload, read, made } = twin()
  const first = upload(blocks(3))
  assert.deepEqual([made(), first.table.size, first.count], [1, 3 * rowBytes, 3])
  assert.deepEqual(read(first).runs, [[0, 3]], 'every row')
  // One row more: past it, a table twice as large, written whole.
  const grown = upload(blocks(4), first)
  assert.deepEqual([made(), grown.table.size, grown.count], [2, 6 * rowBytes, 4])
  assert.deepEqual(read(grown), { runs: [[0, 4]], vertices: [0, 100, 200, 300] })
  // Two rows more, then one fewer: written in place, no buffer made, the new rows alone.
  const more = upload(blocks(6), grown)
  assert.deepEqual(read(more), { runs: [[4, 2]], vertices: [0, 100, 200, 300, 400, 500] })
  const fewer = upload(blocks(5), more)
  assert.deepEqual(read(fewer), { runs: [], vertices: [0, 100, 200, 300, 400] })
  assert.deepEqual([made(), more.table, fewer.table, fewer.count], [2, grown.table, grown.table, 5])
})

// A block whose rows read otherwise is written again, it alone: one whose record moved, those moved
// by a block before them taking more rows, every one when the base the blocks lie after moved.
test('a block that reads otherwise than it was written is written again, the others not', () => {
  const { upload, read } = twin()
  const first = upload(blocks(5))
  read(first)
  worlds[1].word = worlds[3].word = 7
  const recorded = upload(blocks(5), first)
  assert.deepEqual(
    read(recorded).runs,
    [
      [1, 1],
      [3, 1],
    ],
    'their records moved: their rows alone, apart',
  )
  const longer = upload(blocks(4, 1), recorded)
  assert.deepEqual(read(longer), { runs: [[0, 5]], vertices: [0, 64, 100, 200, 300] })
  assert.deepEqual(read(upload(blocks(4, 1), longer)).runs, [], 'as written: none')
  assert.deepEqual(read(upload(blocks(4, 1), longer, 64)).runs, [[0, 5]], 'the base moved: all')
  worlds[1].word = worlds[3].word = 0
})

// A block's results may lie where they lay while its rows moved: a base moved back by what a block
// before it grew. Its rows are written where they lie now.
test('a block whose rows moved is written again, its results where they were', () => {
  const { upload, read } = twin()
  const grown = WORKGROUP_THREADS * DEFORM_VERTEX_WORDS
  const first = upload(blocks(3), undefined, grown)
  read(first)
  assert.deepEqual(read(upload(blocks(2, 1), first, 0)), {
    runs: [[0, 3]],
    vertices: [0, 64, 100],
  })
})
