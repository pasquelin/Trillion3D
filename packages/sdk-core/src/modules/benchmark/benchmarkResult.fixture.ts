import type { HardwareBenchmarkResult } from './benchmarkResult.ts'

/** A benchmark result of indices `cpu` and `gpu`, the processor's measured steps `cpuSteps`, at a
 *  work scale of 10 and no multiplier. */
export const benchmarkResult = (
  cpu: number | null,
  gpu: number | null,
  cpuSteps: number[] = [],
): HardwareBenchmarkResult => ({
  cpuIndex: cpu,
  gpuIndex: gpu,
  cpuSteps,
  gpuSteps: [],
  workScale: 10,
  gpuWorkScale: 10,
  gpuMultiplier: 1,
})
