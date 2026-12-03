// The table of an image's CPU bounds, alone: the timing state reads its names without the
// frame code that fills them, nor the profiler that sums them (`profiler.ts`).
import { WEBGPU_STAGES, type WebgpuStage } from './passDeclaration.ts'

/**
 * An ordered declaration of an engine's CPU bounds: for each, the public name and the
 * profile stage it deposits to — `null` for a sum, which is not deposited, or it would
 * count a second time what its parts already deposited. Names, stages and write indices
 * all come from the same table: they cannot silently misalign.
 */
function cpuStepTable<Table extends ReadonlyArray<readonly [string, string | null]>>(
  table: Table,
): {
  names: readonly string[]
  stages: ReadonlyArray<string | null>
  /** Index of a bound in the profile row, read by its name and never written by hand. */
  at: Record<Table[number][0], number>
} {
  return {
    names: table.map(([name]) => name),
    stages: table.map(([, stage]) => stage),
    // `fromEntries` cannot yield literal keys: the declared name carries them.
    at: Object.fromEntries(table.map(([name], index) => [name, index])) as Record<
      Table[number][0],
      number
    >,
  }
}

/**
 * CPU bounds of an image, in order: for each, its public name and the profile stage it deposits
 * into. Name, stage and write index all come from this one table. The first five cover what the
 * image does before opening its own timer; the four after encode are sampled by the host, which
 * deposits them by name. `tilesPumpMs` is the streamer's pass: an image whose feedback named no
 * tile writes `NaN` there, which the profiler drops, so the stage stays unmeasured rather than zero.
 * The six shadow bounds split the shadow work the encode bounds already hold: planning (the plan
 * around the scheduler, reading the request report, admitting pages) and encoding (the batches
 * around their regions and passes, each batch's regions, each batch's passes). They deposit on no
 * stage, which would count them a second time, and an image that ran no shadow step files `NaN`.
 */
const CPU = cpuStepTable([
  ['physicsMs', 'physics'],
  ['gateMs', 'animations'],
  ['tilesPumpMs', 'textures'],
  ['worldMs', 'animations'],
  ['blendWorldMs', 'transparents'],
  ['adoptCutMs', 'cutAdoption'],
  ['transparentPrepareMs', 'transparents'],
  ['transparentDrawMs', 'transparents'],
  ['transparentEncodeMs', null],
  ['admissionMs', 'residency'],
  ['residencyQueueMs', 'residency'],
  ['syncClustersMs', 'uploads'],
  ['residencyUploadMs', 'uploads'],
  ['selectionDispatchMs', 'selection'],
  ['encodeRestMs', 'encode'],
  ['queueSubmitMs', 'submit'],
  ['arrivalsMs', 'residency'],
  ['pendingMs', 'hostPages'],
  ['retainMs', 'hostPages'],
  ['submitMs', 'submit'],
  ['encodeSubmitMs', null],
  ['totalMs', null],
] as const)
export const CPU_STEP_NAMES = CPU.names
export const CPU_STEP = CPU.at
/** Stage of each bound, in profile-row order; `null` for a sum. */
export const CPU_STEP_STAGES = CPU.stages

/** Each bound's stage, by its index in `WEBGPU_STAGES`; -1 for a sum: what `sumByStage` adds a
 *  bound row by. */
export const CPU_STEP_STAGE = Int32Array.from(CPU.stages, (stage) =>
  stage === null ? -1 : WEBGPU_STAGES.indexOf(stage as WebgpuStage),
)
/** The stages of `WEBGPU_STAGES` a bound deposits into, in the profile's order. */
export const CPU_STAGE_NAMES = WEBGPU_STAGES.filter((stage) => CPU.stages.includes(stage))
