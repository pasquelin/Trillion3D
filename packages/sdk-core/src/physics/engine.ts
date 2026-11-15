/**
 * The physics' light door to the rest of the engine, in the core: the module-wide, low-level names
 * — the gravity presets, the water's density, the step, a shape's density and the world's budget,
 * and the words of the layouts the physics' buffers are written in, by name and whole
 * (`physicsLayout`), with their digest — which the fluids, the character's drive and the world's
 * budget read, and the build's generators print into the module's header and the cook's rules.
 * What it reaches, the physics worker reaches already; the digest is a pure declaration, which a
 * bundle that reads none drops. A part's names go through that part's own door (`body/`, `soft/`,
 * `ragdoll/`, `vehicle/`), so reading one part moves no other (`check:module-borders`).
 */
export {
  GRAVITY_PRESETS,
  PHYSICS_STEP,
  SHAPE_DENSITY,
  WATER_DENSITY,
  type PhysicsBudget,
} from './options.ts'
export {
  BUOYANCY_WORDS,
  CAST_WORDS,
  HEIGHT_FIELD_HOLE,
  HIT_AT,
  HIT_WORDS,
  OP,
  PLANE_WORDS,
} from './layout.ts'
export * as physicsLayout from './layout.ts'
export { PHYSICS_LAYOUT_DIGEST } from './layoutDigest.ts'
