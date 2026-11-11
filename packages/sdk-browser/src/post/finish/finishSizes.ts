// The sizes of the display finishing's resources, apart from its layouts and its grain's generator:
// the memory budget the CDN core splits at a world's creation reserves them (`finishBytes.ts`) from
// these alone.

/** Cells deep of the local exposure's grid: the log luminance's 32 bands. */
export const GRID_DEPTH = 32
/** Half-size pixels one tile of the grid covers on a side. */
export const GRID_TILE = 64
/** The level of the scene's chain whose luminance is blurred: the fifth, 1/32 of the image. */
export const BLURRED_LEVEL = 4
/** Side of the grain's texture, in texels. */
export const GRAIN_TEXTURE_SIDE = 128
/** Channels of a grain texel: the grain's three, and a coverage that is read by nothing. */
export const GRAIN_CHANNELS = 4
/** Bytes the grain's texture holds (`grain.ts`). */
export const GRAIN_BYTES = GRAIN_TEXTURE_SIDE * GRAIN_TEXTURE_SIDE * GRAIN_CHANNELS
