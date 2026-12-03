// The terrain's public face: the types of a terrain's options, grid, streaming, layers and surface
// a page names, which the package's public index publishes beside the family's word
// (`api/terrainFamily.ts`). The engine reads the module through its `engine.ts` doors
// (`check:module-borders`).
export type { TerrainOptions } from './terrain.ts'
export type { TerrainGrid, TerrainRegion } from './grid.ts'
export type { TerrainStreamingEvent } from './state.ts'
export type { TerrainLayer, TerrainPhysicalMaterial, TerrainSurface } from './layers.ts'
