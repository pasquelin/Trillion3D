/**
 * The bits of the alpha of a render texel's rejection word (`REJECTION_FORMAT`):
 * - `resurrected`: the history is the frame the pixel is resurrected from, not the last image's;
 * - `aliased`: aliasing is visible, the input's box past the anti-aliaser's luma contrast;
 * - `rejected`: the history is rejected below a quarter.
 * The spatial anti-aliaser browses an aliased texel whose history is rejected or restarts
 * (`spatialAntiAliasingWgsl.ts`); whether a texel restarts is its reprojection word's
 * (`isRestarted`).
 */
export const REJECTION_BITS = { resurrected: 1, aliased: 2, rejected: 4 } as const
