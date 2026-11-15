/**
 * The particles' GPU part's kit: what the tests, the fixtures, the fake device and the GPU proofs
 * outside the module read of the step and the draw — their shaders and words, the arenas' layout,
 * the renderer made alone, a step run and a batched world. Test code (`*.fixture.ts`): only a test,
 * a fixture, `bench/`, `scripts/` or `tests/` may import it (`check:module-borders`).
 */
export { createWebgpuParticles } from './webgpuParticles.ts'
export {
  DISC_TOPOLOGY,
  DISC_VERTICES,
  particleDrawShader,
  particleGroups,
} from './particlesWgsl.ts'
export { stepWgsl } from './stepWgsl.ts'
export { boundWgsl } from './boundWgsl.ts'
export { planWgsl } from './planWgsl.ts'
export { reframeWgsl } from './reframeWgsl.ts'
export { depthSortWgsl, SORT_STEP, SORTED_HEAD } from './depthSortWgsl.ts'
export { stepModules, type DrawModules, type StepModules } from './moduleSet.ts'
export type { ShapeKind } from './spawnWgsl.ts'
export { writeParams } from './paramWords.ts'
export { PARAMS, SET_HEAD, STEP } from './stepLayout.ts'
export { stepLayouts } from './particleStep.ts'
export { ARENA_HEAD_BYTES, ARENA_MEMBERS, NO_TALLY, WINDOW_BYTES } from './stateWgsl.ts'
export { PARTICLE_BYTES, partialsAt, SET_ARGS_FIRST, setArgsAt } from './arena.ts'
export { slotsOf } from './arenas.ts'
export { WORDS_PAST } from './stepGroups.ts'
export { stepRun, structOf } from './stepRun.fixture.ts'
export { BATCHED, instancesOf, placeOf } from './batchedWorld.fixture.ts'
