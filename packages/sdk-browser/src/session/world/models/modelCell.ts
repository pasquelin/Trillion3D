/**
 * THE READ OF A MODEL'S ONE CELL, at the first copies of it (`modelCellRead.ts`, `readCell`): its
 * index page, then the one cell it lists, each a file of its cache proven by the size and the
 * fingerprint its slot names, through the manifest's own proven read; the cell decoded by the
 * cells' own decoder. Both are lent by their families, which arrived with the model: this family
 * imports neither's chunk (`../../../geometry/partition/cellCopyKit.ts`).
 */
import { readCellPage } from '../../../../../sdk-core/src/scene/core/tablePartition.ts'
import { families } from '../../host/families.ts'
import type { ModelCell } from './modelCellRead.ts'

/** The cache file a slot names: its address, its size and its fingerprint. */
type Slot = { readonly url: string; readonly bytes: number; readonly sha256: string }

/** The one cell the index page `page` lists — its nodes and its address —, or why the model
 *  streams by cells; a file that does not read, or reads as no page or cell of this version, is
 *  refused by name. */
export async function readModelCell(page: Slot, signal?: AbortSignal): Promise<ModelCell> {
  const [{ fetchVerified }, { cellCopyKit: kit }] = await Promise.all([
    families.manifestLoad.load(),
    families.sceneDrive.load(),
  ])
  const listed = new Uint8Array(await fetchVerified(page.url, page, signal))
  const { cells } = readCellPage(listed, page.url)
  if (!cells) return { streams: 'its cell index spans several pages' }
  if (cells.length !== 1) return { streams: `its objects lie in ${cells.length} cells` }
  const [cell] = cells
  if (cell.hlod) return { streams: 'an HLOD actor stands for its cell' }
  // A cell file lies beside the tables, as its page does.
  const url = new URL(cell.url, page.url).href
  return {
    rows: kit.cellRows(kit.decodeCellFile(await fetchVerified(url, cell, signal), url)),
    url,
  }
}
