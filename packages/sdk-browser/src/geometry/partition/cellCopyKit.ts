/**
 * WHAT A PARTITION LENDS THE COPIES OF ITS ONE CELL (`cellCopies.ts`). The copies' code is a family
 * of its own, fetched with the first `object.instances` of a model that is one cell
 * (`session/world/models/modelCopiesCode.ts`): a page that copies none downloads none of it. That
 * code imports nothing of the cells' own — a module both reached would leave the scene's chunk for
 * one they share, one more file each scene's load fetches —: the scene's load hands it the cells'
 * row machinery and decoder (`cellCopyKit`, through `../../scene/drive/scene.ts`, whose family has
 * arrived with the model), and each partition its inputs and its placements' share (`partsOf`),
 * lent at its making. The same functions place a cell's rows and a copy's: no second mechanism.
 */
import type { PartitionShare } from './cellShare.ts'
import { summedNeeds } from './cellShare.ts'
import { cellRows, decodeCellFile, rootParentsByNode } from './cellDecode.ts'
import { parkRow, rowSource, seatRow } from './placements.ts'
import { capacityOf, sizeRows, takeRow, type PlacedMesh, type StreamedMeshes } from './rows.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'

/** What a partition's copies read of it: where its nodes hang, its placed meshes, its streamed core
 *  nodes' host meshes (`cells.ts`, `Inputs`), and the share its placements size their rows in. */
export type CopyParts = {
  readonly inputs: {
    readonly root: Object3D
    readonly parents: readonly Object3D[]
    readonly meshes: ReadonlyMap<number, PlacedMesh>
    readonly streamed?: StreamedMeshes
  }
  readonly share: PartitionShare
}

/** Each partition's parts, lent at its making (`cells.ts`). */
const lent = new WeakMap<object, CopyParts>()

/** `cells`, a partition just made, lends `parts` to the copies of its one cell. */
export const lendCopyParts = (cells: object, parts: CopyParts) => void lent.set(cells, parts)

/** The cells' row machinery and decoder the copies' code is handed, and each partition's parts. */
export const cellCopyKit = {
  partsOf: (cells: object) => lent.get(cells),
  seatRow,
  rowSource,
  parkRow,
  takeRow,
  sizeRows,
  capacityOf,
  summedNeeds,
  rootParentsByNode,
  decodeCellFile,
  cellRows,
}

export type CellCopyKit = typeof cellCopyKit
