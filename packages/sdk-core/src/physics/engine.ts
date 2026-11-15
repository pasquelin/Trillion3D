/**
 * The physics' light door to the rest of the engine, in the core: the module-wide, low-level names
 * — the gravity presets, the water's density and the words of the layouts the physics' buffers are
 * written in. What it reaches, the physics worker reaches already: the fluids and the character's
 * drive read it there. A part's names go through that part's own door (`body/`, `soft/`,
 * `ragdoll/`), so reading one part moves no other (`check:module-borders`).
 */
export { GRAVITY_PRESETS, WATER_DENSITY } from './options.ts'
export {
  BUOYANCY_WORDS,
  CAST_WORDS,
  HEIGHT_FIELD_HOLE,
  HIT_AT,
  HIT_WORDS,
  OP,
  PLANE_WORDS,
} from './layout.ts'
