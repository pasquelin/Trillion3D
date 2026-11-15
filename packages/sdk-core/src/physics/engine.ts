/**
 * The physics' light door to the rest of the engine, in the core: the module-wide, low-level names
 * — the gravity presets, the water's density and the world's budget, and the words of the layouts
 * the physics' buffers are written in — which the fluids, the character's drive and the world's
 * budget read. What it reaches, the physics worker reaches already. A part's names go through that
 * part's own door (`body/`, `soft/`, `ragdoll/`, `vehicle/`), so reading one part moves no other
 * (`check:module-borders`).
 */
export { GRAVITY_PRESETS, WATER_DENSITY, type PhysicsBudget } from './options.ts'
export {
  BUOYANCY_WORDS,
  CAST_WORDS,
  HEIGHT_FIELD_HOLE,
  HIT_AT,
  HIT_WORDS,
  OP,
  PLANE_WORDS,
} from './layout.ts'
