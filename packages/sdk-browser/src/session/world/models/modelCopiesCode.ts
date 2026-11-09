/**
 * THE COPIES OF A MODEL THAT IS ONE CELL, a family of their own (`../../host/families.ts`,
 * `modelCopies`): the read of that cell (`modelCell.ts`), its rows at every copy
 * (`../../../geometry/partition/cellCopies.ts`), each model's instances' share of them
 * (`modelInstanceCell.ts`) and their writer (`modelInstanceCellRows.ts`), fetched with the first
 * `object.instances` of such a model. A page that copies none downloads none of it, no model's load
 * waits for it, and the core's writers and walks ask it nothing until it has arrived.
 */
export { readModelCell } from './modelCell.ts'
export { createCellCopies } from '../../../geometry/partition/cellCopies.ts'
export { copiedAnchor, eachCellRow, giveCellRows, takeCellRows } from './modelInstanceCell.ts'
export { cellRowsWriter } from './modelInstanceCellRows.ts'
