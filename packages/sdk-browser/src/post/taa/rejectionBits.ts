/**
 * The bits of the alpha of a grid texel's rejection word (`REJECTION_FORMAT`):
 * - `resurrected`: the frame a pixel may be resurrected from holds the history better than the last
 *   image's — a render texel takes it where its own reprojection word restarts it (`resolveWgsl.ts`);
 * - `rejected`: the history is rejected below a quarter.
 * The spatial anti-aliaser browses a texel whose history is rejected or restarts, where its own 3×3
 * shows aliasing (`aaAskedWgsl`, `spatialAntiAliasingWgsl.ts`); whether a texel restarts is its
 * reprojection word's (`isRestarted`).
 */
export const REJECTION_BITS = { resurrected: 1, rejected: 2 } as const
