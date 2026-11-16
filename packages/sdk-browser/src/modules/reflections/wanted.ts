// Whether an image would draw with the traced reflections' code, read while the code has not arrived
// (`REFLECTIONS_SLOT.wanted`, `./engine.ts`), and whether it would trace the reflections themselves,
// read by the code's ask of its kernels (`askReflectionKernels`): from the module's word, the view and
// the settings alone, so a frame that cannot trace — a raw view, an unlit one, a view with no
// reflection made — fetches no byte of the trace nor asks its kernels.
import { tracedTranslucencyOn } from '../../../../sdk-core/src/contracts/tracedTranslucencyOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { wantsContractLighting } from '../../frame/prepare/lit.ts'
import { wordSettingsOf } from '../../lighting/reflections/settings.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { reflectionsRun } from './world/gate.ts'

/** Whether an image of `rt` could draw with the traced reflections' code at all: the module runs
 *  (`reflectionsRun`), the active view holds its reflection and draws light by the contract's
 *  lighting (`wantsContractLighting`, `drawsLit` — a raw view traces nothing, as the view's staging
 *  reads it). */
const viewTraces = (rt: WebgpuPagesRuntime) =>
  reflectionsRun(rt.context) &&
  !!rt.gpu.reflection &&
  wantsContractLighting(rt) &&
  drawsLit(rt.run.diagnostic)

/**
 * Whether an image of `rt` would draw with the traced reflections' code: its view could trace
 * (`viewTraces`) and the settings trace the reflections or the see-through surfaces
 * (`tracedTranslucencyOn`). A SUPERSET of what the code draws: the trace and the traced
 * translucency stand behind the same facts. Allocation-free.
 */
export function reflectionsWanted(rt: WebgpuPagesRuntime) {
  if (!viewTraces(rt)) return false
  const settings = wordSettingsOf(rt)
  return settings.enabled || tracedTranslucencyOn(settings.traced)
}

/** Whether an image of `rt` would trace the reflections themselves: its view could trace
 *  (`viewTraces`) and the settings trace them (`ReflectionSettings.enabled`) — what the trace's
 *  kernels are asked for (`askReflectionKernels`); the see-through surfaces traced alone bind none
 *  of them. Allocation-free. */
export const reflectionKernelsWanted = (rt: WebgpuPagesRuntime) =>
  viewTraces(rt) && wordSettingsOf(rt).enabled
