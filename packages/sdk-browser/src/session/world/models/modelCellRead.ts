/**
 * THE ONE CELL OF A COMPILED MODEL, READ AT ITS FIRST COPIES. A full-scope compile partitions a
 * model by default: every object it draws streams on the main grid — 128 m cells loaded within
 * 256 m —, the core keeping only the nodes no cell places (`docs/compiler/the-partitions-grids.md`).
 * A small model is one cell of that grid, its whole content: what the copies of a model's instances
 * draw at each copy, always there whatever the view, as the reference's instanced static mesh draws
 * its mesh (`modelInstances.ts`). A model whose objects the partition spreads over several cells,
 * or for which HLOD actors stand far away, is a world that streams by cells: no copy is made of it.
 *
 * The model's load reads the partition's root with its tables and says what it can of its cell at
 * no cost (`cellOfPartition`): its one index page, or why it streams. The page and the cell file are
 * read at the first `object.instances` of the model alone (`readCell`), once a record, by the
 * copies' family (`modelCopiesCode.ts`): a model never copied asks nothing more of the network.
 */
import type { TablePartition } from '../../../../../sdk-core/src/scene/core/tablePartition.ts'
import { entryOf } from '../../../../../math/src/sequence/counts.ts'
import type { CellRows } from '../../../geometry/partition/cellDecode.ts'
import { families } from '../../host/families.ts'
import type { ModelRecord } from './loadedModel.ts'

/** What a partitioned model's one cell is to its copies: its index page, still to read; its nodes,
 *  read from `url`; why it streams by cells; or why it did not read. */
export type ModelCell =
  | { readonly page: { readonly url: string; readonly bytes: number; readonly sha256: string } }
  | { readonly rows: CellRows; readonly url: string }
  | { readonly streams: string }
  | { readonly unread: string }

/** What `partition`'s root — a model's, its tables beside `base` — tells of its one cell: its one
 *  index page to read, or why it streams by cells; none for a model with no partition. Nothing is
 *  read. */
export function cellOfPartition(
  partition: TablePartition | null,
  base: string,
): ModelCell | undefined {
  if (!partition) return undefined
  if (partition.hlod.cells > 0) return { streams: 'HLOD actors stand for its cells' }
  if (partition.pages.length !== 1) return { streams: 'its cell index spans several pages' }
  const { url, bytes, sha256 } = partition.pages[0].page
  return { page: { url: new URL(url, base).href, bytes, sha256 } }
}

/** Each record's read of its one cell (`readCell`). */
const reads = new WeakMap<ModelRecord, Promise<void>>()

/** `record`'s one cell read, once a record: the copies' family fetched, then its index page and
 *  its cell file, after which the record holds the cell's nodes, or why it streams by cells or did
 *  not read (`ModelRecord.cell`). Never refused: what did not read is said by the copies. The read
 *  under way or done; none for a record with no cell to read. */
export function readCell(record: ModelRecord): Promise<void> | undefined {
  const held = reads.get(record),
    { cell } = record
  if (held || !cell || !('page' in cell)) return held
  return entryOf(reads, record, () =>
    families.modelCopies
      .load()
      .then((code) => code.readModelCell(cell.page))
      .then(
        (read) => void (record.cell = read),
        (error: unknown) => void (record.cell = { unread: String(error) }),
      ),
  )
}

/** Whether `record`'s one cell is still to read. */
export const cellToRead = ({ cell }: ModelRecord) => !!cell && 'page' in cell

/** What a model that streams by cells is copied by instead. */
const STREAMED =
  'compile it with `partitionGrid: false` to draw copies of it, or place it again with scene.load'

/** Why `record`, a model's with a partition, has no copies drawn: it streams by cells, or its one
 *  cell did not read; none for one whose cell is read or still to read. */
export function copiesRefused({ cell }: ModelRecord): string | undefined {
  if (!cell) return `source streams by cells (its cells are not read): ${STREAMED}`
  if ('streams' in cell) return `source streams by cells (${cell.streams}): ${STREAMED}`
  if ('unread' in cell) return `source's one cell did not read: ${cell.unread}`
  return undefined
}
