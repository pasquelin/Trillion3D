// Whether an image may draw the hair strands: read by their row of the pass slots while their code
// is absent (`./engine.ts`, `HAIR_SLOT`) and by their code at each image (`./frame.ts`), one rule
// for both. Read side, always loaded: the module's word, the session's file and a setting read, no
// pass.
import { readHairStrandsSetting } from '../../../../sdk-core/src/contracts/hairStrandsOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { slotGateRuns } from '../../session/moduleGates.ts'

/** Whether the image of `rt` may draw strands: the hair module runs (`EngineContext.hairGate`, the
 *  world's word read live — on where no world opened the session), the session's cache carries
 *  some (`EngineContext.hairStrandsFile`) and the strands are on (`hairStrands`). The module is a
 *  switch over the setting, not the setting itself: off, none is drawn whatever it says; on, the
 *  setting decides as a saved scene, the page or the editor wrote it. The one reading of the
 *  module's word. Allocation-free. */
export const hairWanted = (rt: WebgpuPagesRuntime) =>
  slotGateRuns(rt.context.hairGate) &&
  !!rt.context.hairStrandsFile &&
  readHairStrandsSetting(rt, 'hairStrands')
