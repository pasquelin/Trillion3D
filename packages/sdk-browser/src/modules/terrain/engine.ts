/**
 * The terrain's light door to the rest of the engine, in the browser: the node and its options the
 * family's page word names, the layers a saved scene's form names, the level a component is drawn
 * at, which the shadows read, and the world's terrains its module builds and releases. The core
 * reads it, so every file it reaches by a value is one the core holds for the module
 * (`scripts/build/not-in-core.ts`); the saved scene's reader has a door of its own
 * (`saved/engine.ts`), and the terrain's code loads behind the code families
 * (`check:module-borders`).
 */
export type { Terrain, TerrainOptions } from './terrain.ts'
export type { TerrainLayer, TerrainPhysicalMaterial } from './layers.ts'
export { levelAt } from './lod.ts'
export { createWorldTerrains, type WorldTerrains } from './worldTerrains.ts'
