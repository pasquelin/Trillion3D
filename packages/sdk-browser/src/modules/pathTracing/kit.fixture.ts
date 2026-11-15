// The path tracer's kit: what the tests and fixtures outside its folder read of it beyond its doors
// — the texts of its trace, its finish and the shade of its hits, which other proofs run beside
// their own, and every program of it the engine's shader inventory lists.
export { ptFinishProgram, ptTraceProgram } from './traceProgram.ts'
export { shadeHitProgram } from './shadeHitWgsl.ts'
export { PATH_TRACING_SHADERS } from './shaders.fixture.ts'
