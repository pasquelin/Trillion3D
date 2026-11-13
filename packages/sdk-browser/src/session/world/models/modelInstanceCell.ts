import { entryOf } from '../../../../../math/src/sequence/counts.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { PlacementGrowth } from '../../../placement/engineSceneUpdates.ts'
import type { RowCell } from '../../../geometry/partition/rowCells.ts'
import type {
  CellCopies,
  CopiedNode,
  CopiedRowsOwner,
} from '../../../geometry/partition/cellCopies.ts'
import { families } from '../../host/families.ts'
import { placementIndex, placementRows, type LoadedModel, type ModelRecord } from './loadedModel.ts'
import { isModelInstances, type ModelInstances } from './modelInstances.ts'

/**
 * THE ONE CELL A MODEL'S INSTANCES COPY (`modelInstances.ts`): a model its compile partitioned
 * whole into one cell (`modelCellRead.ts`) is that cell's nodes, every copy placing each on a row
 * of its mesh beside the rows its record's cells place (`../../../geometry/partition/cellCopies.ts`,
 * the copies' family, with what the partition lends them, `cellCopyKit.ts`). The copies of a record
 * are made once its cell is read, of the partition its manifest was read for; each model's
 * instances take their rows as their world places them, or once the cell arrives after
 * (`models.ts`, `place`, `joinCells`), write them with their meshes' (`modelInstanceCellRows.ts`)
 * and give them back destroyed. Code of the copies' family (`modelCopiesCode.ts`): the core asks
 * it through `families.modelCopies`, fetched with the cell, so a page that copies none loads none.
 */

/** The copies each record's one cell is placed at, made at the first ask. */
const copiesOf = new WeakMap<ModelRecord, CellCopies>()
/** The rows each model's instances took: copy `c`'s node `j` at `c · nodes + j`. */
const taken = new WeakMap<ModelInstances, Int32Array>()
/** Those each model's instances gave back, destroyed — never placed again —: told written once
 *  parked (`eachCellRow`), never written again. */
const given = new WeakMap<ModelInstances, Int32Array>()

/** The copies of `record`'s one cell once read — the copies' family and the scene's arrived with
 *  it —; none for a record whose cell is still to read, streams by cells, or that has none. */
function cellCopiesOf(record: ModelRecord): CellCopies | undefined {
  const { cell } = record
  if (!cell || !('rows' in cell)) return undefined
  const code = families.modelCopies.get(),
    kit = families.sceneDrive.get()?.cellCopyKit,
    parts = kit?.partsOf(record.scene.partitions[0]!)
  if (!code || !kit || !parts) return undefined
  return entryOf(copiesOf, record, () => code.createCellCopies(kit, parts, cell.rows, cell.url))
}

/** The nodes of the cell `model` copies and the rows it took for them, copy `c`'s node `j` at
 *  `c · nodes.length + j`; none before its world placed it, or for a model it copies no cell of. */
export function copiedCell(
  model: ModelInstances,
): { nodes: readonly CopiedNode[]; rows: Int32Array } | undefined {
  const rows = taken.get(model),
    copies = rows && cellCopiesOf(model.record)
  return copies && { nodes: copies.nodes, rows }
}

/** `model`, a model's instances its world places, takes a row of every node of its model's one
 *  cell for each of its copies, the meshes' rows grown in place under `grow` — the session reading
 *  them —; the refusal by name when that session grows none, nothing taken. Nothing for a model
 *  copying no cell, or rows taken already. */
export function takeCellRows(model: ModelInstances, grow?: PlacementGrowth): string | undefined {
  const copies = cellCopiesOf(model.record)
  if (!copies || taken.has(model)) return undefined
  const rows = copies.take(model, placementIndex(model), placementRows(model), grow)
  if (!rows) return `the session grows no row for the copies of ${model.record.manifestUrl}`
  taken.set(model, rows)
  return undefined
}

/** Every row `model` took of its model's one cell parked and given back, once. */
export function giveCellRows(model: ModelInstances) {
  const rows = taken.get(model)
  if (!rows) return
  cellCopiesOf(model.record)?.give(model, rows)
  taken.delete(model)
  given.set(model, rows)
}

/** Each row `model` took of its model's one cell for copies `from` to `to` — or gave back,
 *  destroyed —, in the rows of each primitive of its node's mesh, handed to `visit` with the owner
 *  of those rows; none for a model copying no cell. */
export function eachCellRow(
  model: LoadedModel,
  from: number,
  to: number,
  visit: (owner: CopiedRowsOwner, row: number) => void,
) {
  const rows = isModelInstances(model) ? (taken.get(model) ?? given.get(model)) : undefined
  const nodes = rows && cellCopiesOf(model.record)?.nodes
  if (!nodes) return
  const last = Math.min(to, rows.length / Math.max(1, nodes.length) - 1)
  for (let copy = Math.max(0, from); copy <= last; copy++)
    for (let node = 0; node < nodes.length; node++) {
      const { owners } = nodes[node]
      for (let k = 0; k < owners.length; k++) visit(owners[k]!, rows[copy * nodes.length + node])
    }
}

/** Each row copy `to` of `model` took of its model's one cell, in the rows of each primitive of its
 *  node's mesh, handed to `visit` with the owner of those rows and the row copy `from` took of the
 *  same node there — -1 where `from` is -1 (`../poses/poseSlots.ts`, `NEWCOMER`) —; none for a
 *  model copying no cell, or a copy past the rows it took. */
export function eachCellRowMoved(
  model: LoadedModel,
  to: number,
  from: number,
  visit: (owner: CopiedRowsOwner, row: number, was: number) => void,
) {
  const rows = isModelInstances(model) ? taken.get(model) : undefined
  const nodes = rows && cellCopiesOf(model.record)?.nodes
  if (!rows || !nodes?.length) return
  const copies = rows.length / nodes.length
  if (to >= copies || from >= copies) return
  for (let node = 0; node < nodes.length; node++) {
    const { owners } = nodes[node],
      row = rows[to * nodes.length + node],
      was = from < 0 ? -1 : rows[from * nodes.length + node]
    for (let k = 0; k < owners.length; k++) visit(owners[k]!, row, was)
  }
}

/** The graph node a row of `model`'s copies, lying at `at`, hangs from (`nodeRows.ts`,
 *  `rowAnchor`): the node its cell's node hangs under; none for a model copying no cell. O(1). */
export function copiedAnchor(model: LoadedModel, at: RowCell): Object3D | undefined {
  if (!isModelInstances(model) || !taken.has(model)) return undefined
  return cellCopiesOf(model.record)?.nodes[at.node]?.parent
}
