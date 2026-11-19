/**
 * THE CELL AND NODE EACH ROW OF A PARTITION PLACES, a column of the rows (`PlacementRows.cells`): a
 * row carries a world matrix and no node of its own. What the world's links read
 * (`../../frame/prepare/worldRoot.ts`): a row lies in its cell's HLOD 0 cell, whose one
 * representation draws it or not (`../dag/worlds/worldLinks.ts`). Rows grown keep theirs, and the list
 * of those whose cell moved, as their other columns (`growPlacementRows`).
 */
import type { PlacementRows } from '../../placement/rows/rows.ts'
import { createChangedRuns } from '../residency/ranges.ts'

/** Where a row's node lies (`PlacementRows.cells`): its cell, its rank among the cell's nodes, its
 *  instance and its HLOD 0 cell. */
export type RowCell = NonNullable<NonNullable<PlacementRows['cells']>[number]>

/** Row `index` of `rows` places `at` now, or nothing: marked in the rows' one changed list
 *  (`PlacementRows.cellsMoved`) for the backend that links rows to the HLOD 0 cells they lie in
 *  (`takeCellsMoved`). The rows are a partition's, made with their cells column (`placedMesh`):
 *  rows without one are refused, never given one here — the placement tree weighed them as no
 *  partition's (`partitionRow`) and would hold them so whatever cell placed them. */
export function setRowCell(rows: PlacementRows, index: number, at: RowCell | undefined) {
  if (!rows.cells) throw new Error('PLACEMENT_ROWS_WITHOUT_CELLS')
  rows.cells[index] = at
  rows.cellsMoved ??= createChangedRuns()
  rows.cellsMoved.mark(index)
}

/** The rows of `rows` whose cell moved since they were last taken, each once, increasing: `visit`
 *  takes a row — true — or leaves it marked, a row no root reads yet (a growth not adopted). */
export function takeCellsMoved(rows: PlacementRows, visit: (index: number) => boolean) {
  const moved = rows.cellsMoved
  if (!moved?.count) return
  for (const index of moved.take()) if (!visit(index)) moved.mark(index)
}

/** Where row `index` of `rows` lies, none when no cell placed it. */
export const rowCell = (rows: PlacementRows, index: number) => rows.cells?.[index]

/** A row of some rows, as a root or an item is placed at (`ClusterRoot.placement`). */
type RowAt = { readonly rows: PlacementRows; readonly index: number }

/** Where the row `at` lies (`rowCell`), none for no row or one no cell placed. */
export const placementCell = (at: RowAt | undefined) => at && rowCell(at.rows, at.index)

/** `at`, where a row lies, when it lies in a cell file or is a row of an HLOD cell's actor; none
 *  for a copy of a model's one cell (`cellCopies.ts`), which lies in neither — always loaded, drawn
 *  as itself, a world's cell or file words drawing it whatever they say. */
export const filedCell = (at: RowCell | undefined) =>
  at && (at.cell >= 0 || at.actor !== undefined) ? at : undefined

/** The placement of its model the row `at` draws: a partition's row its cell's (`RowCell.instance`),
 *  a loaded model's mesh at one row per placement its rank (`placeModel`); 0 for no row. */
export function rowPlacement(at: RowAt | undefined) {
  const cell = placementCell(at)
  return cell ? cell.instance : (at?.index ?? 0)
}

/** The HLOD level a row lying at `at` draws as, which the HLOD view paints: its instanced actor's
 *  (`RowCell.actor`), 0 its cell's HLOD 0 actor (`RowCell.proxy`), -1 itself or no cell's. */
export const rowDrawnAs = (at: RowCell | undefined) => (at ? (at.actor ?? (at.proxy ? 0 : -1)) : -1)
