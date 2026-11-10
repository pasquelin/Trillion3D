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
 * no cost (`modelLoad.ts`, `cellOfPartition`): its one index page, or why it streams. The page and the cell file are
 * read at the first `object.instances` of the model alone (`readCell`), once a record, by the
 * copies' family (`modelCopiesCode.ts`): a model never copied asks nothing more of the network. A
 * read that failed is forgotten: the next copies ask it again (`retryCell`).
 */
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

/** Each record's read of its one cell while it runs (`readCell`). */
const reads = new WeakMap<ModelRecord, Promise<void>>()
/** The index page of each record whose one cell did not read: the next copies read it again
 *  (`retryCell`). */
const failed = new WeakMap<ModelRecord, Extract<ModelCell, { page: unknown }>['page']>()

/** `record`'s one cell read, once a record: the copies' family fetched, then its index page and
 *  its cell file, after which the record holds the cell's nodes, or why it streams by cells or did
 *  not read (`ModelRecord.cell`). Never refused: what did not read is said by the copies. The read
 *  under way; none for a record with no cell to read — its cell read, or none —: copies made once
 *  it is read find it there, and tell their world nothing. */
export function readCell(record: ModelRecord): Promise<void> | undefined {
  const { cell } = record
  if (!cell || !('page' in cell)) return undefined
  return entryOf(reads, record, () =>
    families.modelCopies
      .load()
      .then((code) => code.readModelCell(cell.page))
      .then(
        (read) => void (record.cell = read),
        (error: unknown) => {
          record.cell = { unread: String(error) }
          failed.set(record, cell.page)
        },
      )
      // Done, read or not: a cell that did not read is read anew by the next copies (`retryCell`).
      .finally(() => reads.delete(record)),
  )
}

/** Whether `record`'s one cell is still to read. */
export const cellToRead = ({ cell }: ModelRecord) => !!cell && 'page' in cell

/** `record`'s one cell, which did not read, to read again for the copies asking it now — the
 *  reference queues a load that failed again at its next request
 *  (`FStreamableManager::StreamInternal`) —; the copies that waited on the read that failed were
 *  told why (`copiesRefused`). */
export function retryCell(record: ModelRecord) {
  const page = failed.get(record)
  if (!page) return
  failed.delete(record)
  record.cell = { page }
}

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
