// Whether an image would draw with the traced reflections' code, read while the code has not arrived
// (`REFLECTIONS_SLOT.wanted`, `./engine.ts`) and by the code's ask of its kernels
// (`askReflectionKernels`): from the module's word, the view and the settings alone, so a frame that
// cannot trace — a raw view, an unlit one, a view with no reflection made — fetches no byte of the
// trace nor asks its kernels.
import { tracedTranslucencyOn } from '../../../../sdk-core/src/contracts/tracedTranslucencyOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { wantsContractLighting } from '../../frame/prepare/lit.ts'
import { createReflectionSettingsReader } from '../../lighting/reflections/settings.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { reflectionsRun } from './world/gate.ts'

/** Each session's reading of the reflections' settings as the module's word sets them, its trace's
 *  readiness aside (`createReflectionSettingsReader` made with none): made once a session, so a
 *  frame that reads it allocates nothing. */
const readers = new WeakMap<object, ReturnType<typeof createReflectionSettingsReader>>()

/** The reflections' settings of `rt` as the module's word sets them: what its images trace once the
 *  session holds the code and the kernels. */
function settingsOf(rt: WebgpuPagesRuntime) {
  let read = readers.get(rt)
  if (!read) readers.set(rt, (read = createReflectionSettingsReader()))
  return read(rt.context)
}

/**
 * Whether an image of `rt` would draw with the traced reflections' code: the module runs
 * (`reflectionsRun`), the active view holds its reflection and draws light by the contract's lighting
 * (`wantsContractLighting`, `drawsLit` — a raw view traces nothing, as the view's staging reads it),
 * and the settings trace the reflections or the see-through surfaces (`tracedTranslucencyOn`). A
 * SUPERSET of what the code draws: the trace and the traced translucency stand behind the same
 * facts. Allocation-free.
 */
export function reflectionsWanted(rt: WebgpuPagesRuntime) {
  if (!reflectionsRun(rt.context) || !rt.gpu.reflection) return false
  if (!wantsContractLighting(rt) || !drawsLit(rt.run.diagnostic)) return false
  const settings = settingsOf(rt)
  return settings.enabled || tracedTranslucencyOn(settings.traced)
}
