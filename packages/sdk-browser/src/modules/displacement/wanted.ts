// Whether a session may tessellate its displaced surfaces, read while the code has not arrived
// (`DISPLACEMENT_SLOT.wanted`, `./engine.ts`) and by every reader of the image's tessellation
// through `tessellationWanted` (`../../visibility/tessellation/wanted.ts`): from the settings and the
// material table alone, so a session whose scene displaces nothing fetches no byte of it.
import { readTessellationSetting } from '../../../../sdk-core/src/contracts/tessellationOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** Whether the session of `rt` may tessellate: the `tessellation` setting is on and the scene holds
 *  a displaced surface (`materialTable.displaced`). The rule of the displacement's row of the pass
 *  slots, a SUPERSET of what its code draws — the image tessellates once the code arrived
 *  (`tessellationWanted`). Allocation-free. */
export const displacementWanted = (rt: WebgpuPagesRuntime) =>
  readTessellationSetting(rt, 'tessellation') && rt.vis.materialTable.displaced.count > 0
