// The shape of the GGX peak table (`ggxMaxSpec.ts` holds the data), apart from it so that what only sizes a buffer or a shader
// does not carry the table.

/** Texels across (roughness) and down (anisotropy) of the table. */
export const GGX_MAX_SIZE = 32
/** The view cosines a texel holds a value for, and the width of the blend between two of them. */
export const GGX_MAX_VIEW_COSINES = [0, 0.3333, 0.6666, 1] as const
export const GGX_MAX_VIEW_STEP = 0.3333
