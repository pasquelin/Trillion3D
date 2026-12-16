// The terrain grass's public face: the options a page grows grass by, which the package's public
// index publishes. The engine reads the part through its `engine.ts` door (`check:module-borders`).
export type { GrassBladesChanges, GrassVariety, TerrainGrassOptions } from './grassOptions.ts'
export type { GrassBladeDefaults, GrassModelDefaults } from './varietyDefaults.ts'
export type { PusherOptions } from './blades/pushersApi.ts'
