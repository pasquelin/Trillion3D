/**
 * The physics' kit, in the core: what the tests, the fixtures and the benches outside the module
 * read of it beyond its other doors — the step and the restitution threshold, the command writer,
 * the layout's words, a body's record, a shape's resolution and a material's preset matter. A part's own fixtures and internals are in that
 * part's kit, so reading one part loads no other. Test code (`*.fixture.ts`): no bundle and no
 * production gate reads it, and only a test, a fixture, `bench/`, `scripts/` or `tests/` may import
 * it — a build generator (`scripts/build/`) for its fixtures alone (`check:module-borders`).
 */
export { DEFAULT_RESTITUTION_THRESHOLD, PHYSICS_STEP, presetMatterOf } from './options.ts'
export { CommandWriter } from './commands.ts'
export {
  ADD_WORDS,
  ANGULAR_DAMPING,
  BODY_INDEX,
  BUILT_IN_FILTER,
  CAST_AT,
  HEIGHT_FIELD_WRITTEN,
  LINEAR_DAMPING,
  MOTION,
  SHAPE,
} from './layout.ts'
export type { BodyRecord } from './bodyRecord.ts'
export { resolveShape } from './shape.ts'
