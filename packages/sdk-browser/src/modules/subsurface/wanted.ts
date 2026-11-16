// Whether an image would draw the subsurface scattering with its code, read while the code has not
// arrived (`SUBSURFACE_SLOT.wanted`, `./engine.ts`): from the module's word, the settings and the
// frame's facts alone, so a frame that wants none fetches no byte of the passes.
import {
  SUBSURFACE_SCATTERING_RULES,
  resolveSubsurfaceScattering,
} from '../../../../sdk-core/src/contracts/subsurfaceScatteringOptions.ts'
import {
  settingsWatch,
  type SettingsWatch,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { wantsSubsurface } from '../../materials/surface/subsurface.ts'

/** Whether the subsurface module lets the session's views scatter (`EngineContext.subsurfaceGate`),
 *  read live: a session no world handed a gate scatters, as before the module. The one reading of
 *  the row and the code (`./frame.ts`), so what the row wants follows what the code draws. */
export const subsurfaceRuns = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  rt.context.subsurfaceGate?.drawn !== false

/** A runtime's reading of the settings' switch and scale: resolved again only when one moved, so a
 *  frame that reads them allocates nothing. */
interface Reading {
  readonly watch: SettingsWatch<typeof SUBSURFACE_SCATTERING_RULES>
  enabled: boolean | undefined
}
const readings = new WeakMap<WebgpuPagesRuntime, Reading>()

/** Whether the settings `rt` holds now leave the pass on (`SubsurfaceScatteringSettings.enabled`:
 *  the switch on, a scale above 0). */
function enabledNow(rt: WebgpuPagesRuntime) {
  let reading = readings.get(rt)
  if (!reading) {
    reading = { watch: settingsWatch(SUBSURFACE_SCATTERING_RULES), enabled: undefined }
    readings.set(rt, reading)
  }
  const values = reading.watch.read(rt.context)
  if (reading.watch.moved || reading.enabled === undefined)
    reading.enabled = resolveSubsurfaceScattering(values).enabled
  return reading.enabled
}

/**
 * Whether the image would draw the subsurface scattering, or set the lighting's switches of it: the
 * module runs (`subsurfaceRuns`), the view's surfaces may carry a pixel of a subsurface model —
 * those made (`SurfaceBuffer.hasSubsurface`) or those the resident clusters ask for
 * (`wantsSubsurface`), which the next targets are made with —, and the settings leave the pass on,
 * read now or as the view last read them (`SubsurfaceReading.settings`, which the lighting's
 * switches read an image late). A SUPERSET of what the code draws or writes: its encode makes the
 * profile table and draws the passes, and its switches (`PassSlotCode.switches`) turn the lit
 * program's scattering on, only where the module runs, the view's surfaces carry the model and the
 * view's settings leave the pass on — the lit view, its depth and the programs it asks are its own
 * further conditions.
 */
export function subsurfaceWanted(rt: WebgpuPagesRuntime) {
  if (!subsurfaceRuns(rt)) return false
  if (!rt.gpu.surfaces?.hasSubsurface && !wantsSubsurface(rt)) return false
  return enabledNow(rt) || !!rt.gpu.subsurface?.settings.enabled
}
