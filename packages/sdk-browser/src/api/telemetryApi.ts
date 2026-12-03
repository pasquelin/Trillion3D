import type { StageProfile } from '../../../sdk-core/src/runtime/stageProfile.ts'
import type { Engine } from '../session/engine/types.ts'
import type { EngineProfiler } from '../diagnostic/time/telemetry.ts'

export function createExplorerTelemetryApi(profiler: EngineProfiler, engine: Engine) {
  return {
    /** The session's one profiler: its report (`getReport`, `printReport`) and its log
     *  (`startAutoLog`, `stopAutoLog`). */
    profiler,
    /**
     * Per-step profile of the engine: one row per step, p50 and p95, CPU duration and GPU
     * duration kept separate and never added. "Unmeasured" is `null`, never `0`. Empty as long
     * as `stageProfile: true` was not requested of `openMeasuredWorld`.
     */
    stageProfile: (): StageProfile => engine.stageProfile(),
    /** Transparent clusters the occlusion test rejected on the last frame, with their world
     *  corners and the frame depth: enough to check, cluster by cluster, that each one was
     *  entirely behind the opaque. */
    transparentOcclusionAudit: () => engine.transparentOcclusionAudit(),
    /** What the main view's next image computes, and where: its cut's clusters, its shadow pages,
     *  its reflection rays, its lights and frustums, in world metres (`FrameInspection`). */
    inspectFrame: () => engine.inspectFrame(),
    /** Clears the engine's profile window, to measure only what comes next. */
    resetStageProfile: () => engine.resetStageProfile(),
    /**
     * CPU bounds of the engine over the same window: p50, p95 and max of each named bound
     * (`gateMs`, `worldMs`, `selectionDispatchMs`, …) and its worst images, read once, then
     * forgotten. `null` with none yet.
     */
    cpuSteps: () => engine.cpuSteps(),
    /** A CPU step window of the caller's own (`cpuSteps`'s bounds), which no other reader moves; the
     *  caller must `close()` it when done, or it keeps filing. */
    openCpuSteps: () => engine.openCpuSteps(),
  }
}
