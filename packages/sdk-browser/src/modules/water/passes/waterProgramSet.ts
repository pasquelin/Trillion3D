// The water's programs swapped in as one set: the passes' own and the blend program's water
// pipelines, made where the image wants the water and told to the frame gate once.
import type { PreparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { compiledOrSwapped, type LandingGate } from '../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import type { WaterPipelines } from '../waterPipelines.ts'
import { waterScenePipelines } from './waterSceneStages.ts'

/** A pipeline's compile (`PreparedPipeline.prepare`): one function, so a set's prepare names no
 *  closure of its own. */
const prepareOf = (pipeline: PreparedPipeline<unknown>) => pipeline.prepare()

/**
 * Programs compiled and swapped in as one (`compiledOrSwapped`): ready once every one is, pending
 * while one compiles, asked, started and prepared together — so their landing tells the frame gate
 * once, not once a program, and the image does not draw again for each. One rule for each reader: a
 * program the device refused for good leaves the set never ready, so the passes draw no water and
 * the subgroup tile list is never started, as nothing can draw the chain it belongs to. A class: its
 * reads on its prototype.
 */
class ProgramSet {
  readonly label = 'Trillion3D water'
  readonly #programs: readonly PreparedPipeline<unknown>[]
  constructor(programs: readonly PreparedPipeline<unknown>[]) {
    this.#programs = programs
  }
  get ready() {
    for (const program of this.#programs) if (!program.ready) return false
    return true
  }
  get pending() {
    for (const program of this.#programs) if (program.pending) return true
    return false
  }
  ask() {
    for (const program of this.#programs) program.ask()
  }
  start() {
    for (const program of this.#programs) program.start()
  }
  prepare() {
    return Promise.all(this.#programs.map(prepareOf))
  }
}

/** Each blend program's water set, with the passes' own on its device. */
const sets = new WeakMap<WaterPipelines, ProgramSet>()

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
    sets.set(pipelines, (set = new ProgramSet([...own, ...pipelines.programs])))
  }
  return compiledOrSwapped(device, set, gate, CAUSE.programLanded)
}
