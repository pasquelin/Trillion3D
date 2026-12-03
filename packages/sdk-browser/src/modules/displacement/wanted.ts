// Whether a session may tessellate its displaced surfaces, read while the code has not arrived
// (`DISPLACEMENT_SLOT.wanted`, `./engine.ts`) and by every reader of the image's tessellation
// through `tessellationWanted` (`../../visibility/tessellation/wanted.ts`): from the module's word,
// the settings and the material table alone, so a session whose scene displaces nothing, or whose
// module is off, fetches no byte of it.
import { readTessellationSetting } from '../../../../sdk-core/src/contracts/tessellationOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { displacementRuns } from './world/gate.ts'

/** Whether the session of `rt` tessellates what its scene displaces: the displacement module runs
 *  (`displacementRuns`, the world's word read live — on where no world opened the session) and the
 *  `tessellation` setting is on — a switch over the setting, never in its place. What the material
 *  table's rows read ahead wait for of the displaced shading variants, and the rule below.
 *  Allocation-free. */
export const displacementOn = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  displacementRuns(rt.context) && readTessellationSetting(rt, 'tessellation')

/** Whether the session of `rt` may tessellate: the module runs and the setting is on
 *  (`displacementOn`), and the scene holds a displaced surface (`materialTable.displaced`). The rule
 *  of the displacement's row of the pass slots, a SUPERSET of what its code draws — the image
 *  tessellates once the code arrived (`tessellationWanted`). Allocation-free. */
export const displacementWanted = (rt: WebgpuPagesRuntime) =>
  displacementOn(rt) && rt.vis.materialTable.displaced.count > 0
