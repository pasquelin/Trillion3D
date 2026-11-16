// The hardware benchmark's public face in the core: what a run found, as it is kept between visits
// (`world.quality.hardware`, `sdk-core/src/index.ts`). The browser's is
// `sdk-browser/src/modules/benchmark/index.ts`. Types alone.
export type { HardwareBenchmarkResult } from './benchmarkResult.ts'
