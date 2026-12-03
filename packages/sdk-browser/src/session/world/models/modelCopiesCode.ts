/**
 * THE COPIES OF MODELS, a family of their own (`../../host/families.ts`, `modelCopies`): what each
 * copy of a model's instances carries — its random number, its object's fade group, whether the
 * foliage's density draws it (`copyData.ts`, `copyFades.ts`, `copyDensity.ts`, drawn again at a turn
 * of the foliage module: `densityTurned`) —, and for a model that is one cell the
 * read of that cell (`modelCell.ts`), its rows at every copy
 * (`../../../geometry/partition/cellCopies.ts`), each model's instances' share of them
 * (`modelInstanceCell.ts`) and their writer (`modelInstanceCellRows.ts`); fetched with the first
 * `object.instances` of a model. A page that copies none downloads none of it, no model's load
 * waits for it, and the core's writers and walks ask it nothing until it has arrived.
 */
export { readModelCell } from './modelCell.ts'
export { createCellCopies } from '../../../geometry/partition/cellCopies.ts'
export {
  copiedAnchor,
  eachCellRow,
  eachCellRowMoved,
  giveCellRows,
  takeCellRows,
} from './modelInstanceCell.ts'
export { cellRowsWriter } from './modelInstanceCellRows.ts'
export { copyData, forgetCopies, keptCopies } from './copyData.ts'
export { densityTurned } from './copyDensity.ts'
export { fadeTable } from './copyFades.ts'
