import type { WgslDecl } from '../../../../../math/src/wgsl/decl.ts'
import { startedComputeStagesOver } from '../../../gpu/core/computeStages.ts'
import type { LandingGate } from '../../../lighting/deferred/compileLedger.ts'
import { reflectionLayout } from '../../../lighting/rays/view/layouts.ts'
import type { KernelShape } from './kernels.ts'
import { screenStageShader } from './stageShader.ts'
import { addedStageSceneLayout } from './traceSceneWgsl.ts'

/**
 * A STAGE A PASS OF THE FRAME ADDS to the view probes' compute pass, once the rays are traced and filtered: a kernel of its own that reads the probe
 * cache the way the scene stage does (`spCacheRead`, `spCacheGatherOwn`, `spCacheSample`), over what it reads of the scene stage's group 0 (`addedStageSceneLayout`) and the whole reflection group (the depth pyramid, the last lit image, the views),
 * with the resources it brings in group 2. `block` is its WGSL (an entry point `entry`, its resources declared at group 2, `layout`), `encode` binds
 * group 2 and dispatches once the caller has set the pipeline.
 */
export interface ViewProbeStage {
  /** What the stage's code depends on: two stages of one key share a compiled kernel. */
  readonly key: string
  readonly entry: string
  readonly block: WgslDecl
  readonly layout: (device: GPUDevice) => GPUBindGroupLayout
  encode(pass: GPUComputePassEncoder): void
}

/** The kernel of `stage` for the probes of `shape`, compiled off the frame: its pipeline is read once `started`. Its group 0 is the part of the scene stage's it reads (`addedStageSceneLayout`). */
export function startedScreenStage(
  device: GPUDevice,
  shape: Pick<KernelShape, 'side' | 'samples' | 'light'>,
  stage: ViewProbeStage,
) {
  const label = `Trillion3D VIEW_PROBE_STAGE ${stage.key}`
  const stages = startedComputeStagesOver(
    device,
    label,
    [addedStageSceneLayout(device, shape.light), reflectionLayout(device), stage.layout(device)],
    screenStageShader(shape, stage.block),
    [stage.entry],
  )
  return {
    /** Whether the kernel is compiled, started while it is not, no image held (`ComputeStages.started`, #1677): what the view
     *  probes' frame reads. */
    started: (gate: LandingGate) => stages.started(gate),
    pipeline: () => stages.pipelineOf(stage.entry),
  }
}

/** The compiled kernel of a stage (`startedScreenStage`). */
export type StartedScreenStage = ReturnType<typeof startedScreenStage>
