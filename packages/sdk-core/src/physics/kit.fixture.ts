/**
 * The physics' kit, in the core: what the tests, the fixtures, the benches and the build's tools
 * outside the module read of it beyond its other doors — the step and the densities, the command
 * writer, the layout's words (whole, for the tools that print them), a body's record, a shape's
 * resolution, the layout's digest and a matter's reading. A part's own fixtures and internals are
 * in that part's kit, so reading one part loads no other. Test code (`*.fixture.ts`): no build,
 * no bundle and no production gate reads it, and only a test, a fixture, `bench/`, `scripts/` or
 * `tests/` may import it (`check:module-borders`).
 */
export { DEFAULT_RESTITUTION_THRESHOLD, PHYSICS_STEP, SHAPE_DENSITY } from './options.ts'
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
export * as physicsLayout from './layout.ts'
export type { BodyRecord } from './bodyRecord.ts'
export { resolveShape } from './shape.ts'
export { PHYSICS_LAYOUT_DIGEST } from './layoutDigest.ts'
export { physicsMatterOf } from './matter.ts'
