// The path tracer's kit: what the tests and fixtures outside its folder read of it beyond its doors
// — the texts of its trace, its finish and the shade of its hits, which other proofs run beside
// their own, every program of it the engine's shader inventory lists, and the file that lists
// them —, and its code loaded as its family loads it.
export { ptFinishProgram, ptTraceProgram } from './traceProgram.ts'
export { shadeHitProgram } from './shadeHitWgsl.ts'
export { PATH_TRACING_SHADERS } from './shaders.fixture.ts'

/** The file of the path tracer's part of the engine's shader inventory (`PATH_TRACING_SHADERS`):
 *  for the test that reads, in the inventory's own text, which programs it lists. */
export const PATH_TRACING_SHADERS_SOURCE = new URL('./shaders.fixture.ts', import.meta.url)

/** The path tracer's code, loaded as its family loads it (`session/host/families.ts`): for a test
 *  that serves the family itself (`frame/slots/passSlot.fixture.ts`, `servedFamily`). */
export const loadPathTracingCode = () => import('./pathTracingCode.ts')
