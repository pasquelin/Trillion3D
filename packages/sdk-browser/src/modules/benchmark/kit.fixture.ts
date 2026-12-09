// The hardware benchmark's kit: what the tests outside its folder read of it beyond its door
// (`./engine.ts`) — the record kept of a result, as the page's storage holds it, a result of given
// indices, and the type of the run its family loads. Light: no code of the run.
export { keptRecord } from '../../../../sdk-core/src/modules/benchmark/benchmarkResult.ts'
export { benchmarkResult } from '../../../../sdk-core/src/modules/benchmark/benchmarkResult.fixture.ts'
export type { runHardwareBenchmark } from './hardwareBenchmark.ts'
