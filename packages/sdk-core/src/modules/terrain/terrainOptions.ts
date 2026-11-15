/**
 * The numbers a terrain's shape is read by (`packages/sdk-browser/src/modules/terrain/grid.ts`),
 * and the schema of its tools (`../../llm/terrainSchema.ts`): one place for both.
 */

/** The quads a component's side may hold: 2^n from 16 to 256, as the reference's component sizes.
 *  Any other is refused (`TERRAIN_GRAIN`): the terrain never resamples. */
export const TERRAIN_GRAINS: readonly number[] = [16, 32, 64, 128, 256]

/** The quads a component's side holds when none is named. */
export const DEFAULT_TERRAIN_GRAIN = 64

/** Metres between two neighbouring samples when none is named. */
export const DEFAULT_TERRAIN_QUAD = 1

/** The most layers a terrain paints: four textures of four weights each a sample. */
export const MAX_TERRAIN_LAYERS = 16
