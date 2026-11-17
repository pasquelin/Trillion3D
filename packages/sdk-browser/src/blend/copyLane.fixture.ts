// What declares a copy in the translucent programs (`stageText.test.ts`, `programText.test.ts`).
import { fieldNames, type CopyDeclarations } from '../gpu/core/copyWords.fixture.ts'
import { BLEND_COPY_FIELDS, BLEND_COPY_ITEM_WGSL, BLEND_ITEM_WGSL } from './items.ts'
import { PAGE_COPY_FIELDS, PAGE_INFO, PAGE_INFO_PLAIN } from '../visibility/pageInfo.ts'
import { BLEND_COPY_OF_WGSL } from './copyLane.ts'

/** The item record and the page record the vertex stage reads its item into, each as a plain
 *  program and a copies' one declare it (`BLEND_ITEM_WGSL`, `BLEND_COPY_ITEM_WGSL`; `PAGE_INFO`),
 *  and the function the fragment reads a copy's lane through (`blendCopyOf`, `copyLane.ts`): what
 *  reads a copy is derived of them (`copyWords.fixture.ts`). */
export const BLEND_COPY_DECLARATIONS: CopyDeclarations = {
  records: [
    {
      plain: BLEND_ITEM_WGSL.text,
      copies: BLEND_COPY_ITEM_WGSL.text,
      fields: fieldNames(BLEND_COPY_FIELDS),
    },
    { plain: PAGE_INFO_PLAIN.wgsl, copies: PAGE_INFO.wgsl, fields: fieldNames(PAGE_COPY_FIELDS) },
  ],
  doors: [BLEND_COPY_OF_WGSL.name],
}
