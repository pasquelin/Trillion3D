// Whether an image would draw the subsurface scattering with its code, read while the code has not
// arrived (`SUBSURFACE_SLOT.wanted`, `./engine.ts`): from the module's word, the settings and the
// frame's facts alone, so a frame that wants none fetches no byte of the passes.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  followSubsurfaceSettings,
  subsurfaceReadingOf,
} from '../../lighting/subsurfaceProfile/viewProfiles.ts'
import { wantsSubsurface } from '../../materials/surface/subsurface.ts'
import { slotGateRuns } from '../../session/moduleGates.ts'

/** Whether the subsurface module lets the session's views scatter (`EngineContext.subsurfaceGate`),
 *  read live: a session no world handed a gate scatters, as before the module. The one reading of
 *  the row and the code (`./frame.ts`), so what the row wants follows what the code draws. */
export const subsurfaceRuns = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  slotGateRuns(rt.context.subsurfaceGate)

/**
 * Whether the image would draw the subsurface scattering, or set the lighting's switches of it: the
 * module runs (`subsurfaceRuns`), the view's surfaces may carry a pixel of a subsurface model —
 * those made (`SurfaceBuffer.hasSubsurface`) or those the resident clusters ask for
 * (`wantsSubsurface`), which the next targets are made with —, and the view's settings leave the
 * pass on, read from the session's as the image reads them (`followSubsurfaceSettings`: the same
 * value the lights' rows, the lit program's switches and the passes read in it). A SUPERSET of what
 * the code draws or writes: its encode makes the profile table and draws the passes, and its
 * switches (`PassSlotCode.switches`) turn the lit program's scattering on, only where the module
 * runs, the view's surfaces carry the model and those settings leave the pass on — the lit view,
 * its depth and the programs it asks are its own further conditions.
 */
export function subsurfaceWanted(rt: WebgpuPagesRuntime) {
  if (!subsurfaceRuns(rt)) return false
  if (!rt.gpu.surfaces?.hasSubsurface && !wantsSubsurface(rt)) return false
  followSubsurfaceSettings(rt)
  return subsurfaceReadingOf(rt).settings.enabled
}
