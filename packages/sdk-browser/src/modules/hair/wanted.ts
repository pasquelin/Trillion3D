// Whether an image may draw the hair strands: read by their row of the pass slots while their code
// is absent (`./engine.ts`, `HAIR_SLOT`) and by their code at each image (`./frame.ts`), one rule
// for both. Read side, always loaded: the session's file and a setting read, no pass.
import { readHairStrandsSetting } from '../../../../sdk-core/src/contracts/hairStrandsOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** Whether the image of `rt` may draw strands: the session's cache carries some
 *  (`EngineContext.hairStrandsFile`) and the strands are on (`hairStrands`). Allocation-free. */
export const hairWanted = (rt: WebgpuPagesRuntime) =>
  !!rt.context.hairStrandsFile && readHairStrandsSetting(rt, 'hairStrands')
