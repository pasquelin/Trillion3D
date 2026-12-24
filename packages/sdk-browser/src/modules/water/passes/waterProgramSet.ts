// The water's programs swapped in as one set: the passes' own and the blend program's water
// pipelines, made where the image wants the water and told to the frame gate once. One rule for
// each reader: a program the device refused for good leaves the set never ready, so the passes draw
// no water and the subgroup tile list is never started, as nothing can draw the chain it belongs to.
import {
  compiledOrSwapped,
  programSwapped,
  type LandingGate,
} from '../../../lighting/deferred/compileLedger.ts'
import { ProgramSet } from '../../../lighting/deferred/programSet.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import type { WaterPipelines } from '../waterPipelines.ts'
import { waterScenePipelines } from './waterSceneStages.ts'

/** Each blend program's water set, with the passes' own on its device. */
const sets = new WeakMap<WaterPipelines, ProgramSet>()
/** Each blend program's shading that writes the separated sun, made as an image first asks it. */
const sunSets = new WeakMap<WaterPipelines, ProgramSet>()

/** Whether the shading that writes the separated sun is compiled, swapped in while it is not (`programSwapped`): the sun is lit with the
 *  water, its shadow the water's own, until it lands. */
export function waterSunLanded(device: GPUDevice, pipelines: WaterPipelines, gate: LandingGate) {
  let set = sunSets.get(pipelines)
  if (!set) {
    set = new ProgramSet('Trillion3D water separated sun', pipelines.sunPrograms)
    sunSets.set(pipelines, set)
  }
  return programSwapped(device, set, gate)
}

/**
 * Whether the water's programs on `device` — the passes' own (`waterScenePipelines`) and the blend
 * program's water pipelines `pipelines` — are compiled; a set that is not is swapped in as one:
 * asked while the session has shown no image — its preparation waits for it —, started after it,
 * no frame held, the image drawn without the water meanwhile and the set's landing telling `gate`
 * once, so a view at rest draws again. A set made once a blend program, then read: allocates nothing.
 */
export function waterProgramsLanded(
  device: GPUDevice,
  pipelines: WaterPipelines,
  gate: LandingGate,
) {
  let set = sets.get(pipelines)
  if (!set) {
    const own = waterScenePipelines(device).programs
    set = new ProgramSet('Trillion3D water', [...own, ...pipelines.programs])
    sets.set(pipelines, set)
  }
  return compiledOrSwapped(device, set, gate, CAUSE.programLanded)
}
