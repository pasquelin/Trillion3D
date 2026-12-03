/**
 * The door of a wheel's ground, which the physics' page side reads after each step through the tyre
 * marks' laying and the vehicle sounds' voicing, never the core: what the ground keeps of a tyre
 * (`readGroundMatter`, into its `GROUND` words) of the mesh `groundMesh` names where the body it
 * touches changes. Apart from the body part's light door (`../body/engine.ts`), which the core
 * reads and which gives the words' layout alone (`GROUND`, `GROUND_WORDS`), so the core holds no
 * reader (`not-in-core.ts`, the simulated vehicle).
 */
export { groundMesh, readGroundMatter, type GroundNamer } from './groundMatter.ts'
