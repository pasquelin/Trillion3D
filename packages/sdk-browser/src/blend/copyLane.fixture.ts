// The words of a copy in the translucent programs (`stageText.test.ts`, `programText.test.ts`).
import type { CopyWord } from '../gpu/core/copyWords.fixture.ts'
import { BLEND_COPY_ITEM_WGSL } from './items.ts'

/** What the translucent programs of a session that draws copies declare and read: the item record
 *  with a copy's words named (`BLEND_COPY_ITEM_WGSL`), the lane the vertex stage hands them over in
 *  and the fragment reads them from (`blendCopyLane`, `blendCopyOf`, `copyLane.ts`). */
export const BLEND_COPY_WORDS: readonly CopyWord[] = [
  BLEND_COPY_ITEM_WGSL.text,
  /\bblendCopyLane\(/,
  /\bblendCopyOf\(/,
]
