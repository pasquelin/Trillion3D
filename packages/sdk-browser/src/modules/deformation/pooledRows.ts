import { WORKGROUP_THREADS } from '../../gpu/dispatch/grid.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { ROW_WORDS, FLAG_DYNAMIC } from '../../visibility/types.ts'
import { deformOutputWord } from './outputs.ts'
import {
  DEFORM_TAG_WORDS,
  DEFORM_VERTEX_WORDS,
} from '../../visibility/shader/deformedVertexWords.ts'
import type { GeometryBlock } from '../../geometry/rows/page/pageRowMaterial.ts'
import type { DeformationOutput } from '../../geometry/selection/types.ts'
import type { SessionDeformation } from './session.ts'
import { PAGE_INFO } from '../../visibility/pageInfo.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { grownLength, resized } from '../../../../math/src/sequence/resized.ts'

/** The table as the GPU holds it: its buffer, its rows, and what each block's rows were last written
 *  from (`BLOCK_KEY` numbers a block, by its place in the list, NaN where none was). */
export interface PooledTable {
  table: GPUBuffer
  count: number
  keys: Float64Array
}

/** What a block's rows are made of: their first row, its vertices, the flags, the first vertex, the
 *  record it reads and the results it writes. Rows made of the same are the same words. */
const BLOCK_KEY = 6

/** The words of the run of rows written next, made again larger as runs need: a row's words but
 *  those `writeRows` sets stay zero. */
let run = new Uint32Array(0)

/** What the block weighed is made of (`BLOCK_KEY`, but its row and vertices), written over for each. */
const key = [0, 0, 0, 0]

/** The buffer a table of `bytes` is written into: `held` while it holds them, else one twice as
 *  large at least (`grownLength`). */
const tableBuffer = (device: GPUDevice, bytes: number, held?: GPUBuffer) =>
  held && held.size >= bytes
    ? held
    : device.createBuffer({
        label: 'Trillion3D pooled deformation rows',
        size: grownLength(held?.size ?? 0, bytes),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      })

/**
 * Setup-only layout of the float-pool blocks of the pages drawn from it (`pooled`,
 * `../deformation/outputs.ts`): rows of the table the stage dispatches after the page rows, one
 * pass of its group each, which deform every vertex of the geometry once for all the pages that
 * read it. Such a row reads no source header — its vertices are the pool's floats — and keeps the
 * owner and image tags of a slot's tail, so a dynamic geometry's last image is its previous one.
 */
export function pooledDeformationRows(
  session: SessionDeformation | undefined,
  pooled: readonly DeformationOutput[] = [],
) {
  let floats = 0,
    rows = 0
  const blocks = pooled.map((block) => {
    const at = floats + DEFORM_TAG_WORDS
    floats += block.count * DEFORM_VERTEX_WORDS
    // A page's own results are deformed by its own row; a float geometry's block by rows of this
    // table.
    if (block.pool) rows += ceilDiv(block.count, WORKGROUP_THREADS)
    return at
  })
  return {
    floats,
    /** Rows of the table: the float-pool blocks' passes. */
    rows,
    /** The table written for the blocks placed after `base`: into `held`, the table placed
     *  before, while it holds it — a growth that adds a few rows makes no buffer, so the device's
     *  ledger and what it funds stay as they were —, else into one twice as large at least
     *  (`grownLength`), which the caller frees `held`'s buffer for. Into the table held, only the
     *  rows of the blocks that read otherwise than they were written are written (`writeRows`):
     *  those a growth appended, as the reference uploads the primitives an update added alone. */
    upload(
      device: GPUDevice,
      base: number,
      blockOf: (attributes: Geometry['attributes']) => GeometryBlock,
      held?: PooledTable,
    ): PooledTable | undefined {
      for (let i = 0; i < pooled.length; i++) pooled[i].from = base + blocks[i]
      // Only the blocks of pages' own results: their rows are the page table's.
      if (!rows) return undefined
      const table = tableBuffer(device, rows * ROW_WORDS * 4, held?.table)
      const written: PooledTable = {
        table,
        count: rows,
        keys: table === held?.table ? held.keys : new Float64Array(0),
      }
      writeRows(device, written, pooled, (block) => {
        const { attributes, world } = block.pool!
        const geometry = blockOf(attributes)
        key[0] = geometry.dynamic ? FLAG_DYNAMIC : 0
        key[1] = geometry.vertexBase
        key[2] = world ? (session?.wordOfWorld(world) ?? 0) : 0
        key[3] = deformOutputWord(block)
        return key
      })
      return written
    },
  }
}

/** Whether block `i`'s rows from `row` were written from `key` (its flags, first vertex, record and
 *  results words, and its vertices last): `keys` says it. */
function sameKey(
  keys: Float64Array,
  i: number,
  row: number,
  key: readonly number[],
  count: number,
) {
  const at = i * BLOCK_KEY
  return (
    keys[at] === row &&
    keys[at + 1] === key[0] &&
    keys[at + 2] === key[1] &&
    keys[at + 3] === key[2] &&
    keys[at + 4] === key[3] &&
    keys[at + 5] === count
  )
}

/**
 * The rows of the float-pool blocks of `pooled` into `written`'s table, one pass of the stage's
 * group a row so a block's vertices spread over the device, `keyOf` giving what a block's rows are
 * made of: the rows of a block made of what its last write was, at the same row, are left as the
 * table holds them; the others are written, each run of them in one write.
 */
function writeRows(
  device: GPUDevice,
  written: PooledTable,
  pooled: readonly DeformationOutput[],
  keyOf: (block: DeformationOutput) => readonly number[],
) {
  let row = 0,
    from = -1
  const flush = () => {
    if (from >= 0)
      device.queue.writeBuffer(
        written.table,
        from * ROW_WORDS * 4,
        run,
        0,
        (row - from) * ROW_WORDS,
      )
    from = -1
  }
  pooled.forEach((block, i) => {
    if (!block.pool) return
    const key = keyOf(block),
      span = ceilDiv(block.count, WORKGROUP_THREADS)
    if (sameKey(written.keys, i, row, key, block.count)) {
      flush()
      row += span
      return
    }
    const keys = (written.keys = resized(written.keys, (i + 1) * BLOCK_KEY, NaN))
    keys.set(key, i * BLOCK_KEY + 1)
    keys[i * BLOCK_KEY] = row
    keys[i * BLOCK_KEY + 5] = block.count
    if (from < 0) from = row
    run = resized(run, (row + span - from) * ROW_WORDS)
    for (let first = 0; first < block.count; first += WORKGROUP_THREADS, row++) {
      const at = (row - from) * ROW_WORDS,
        count = Math.min(WORKGROUP_THREADS, block.count - first)
      run[at + PAGE_INFO.at.flags] = key[0]
      run[at + PAGE_INFO.at.indexCount] = count // any count but zero: the stage skips an empty row
      run[at + PAGE_INFO.at.vertexBase] = key[1] + first
      run[at + PAGE_INFO.at.deformCount] = count
      run[at + PAGE_INFO.at.deform] = key[2]
      run[at + PAGE_INFO.at.deformOutput] = key[3] + first * DEFORM_VERTEX_WORDS
    }
  })
  flush()
}
