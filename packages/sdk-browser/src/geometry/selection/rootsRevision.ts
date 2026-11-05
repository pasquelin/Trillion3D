/**
 * THE ONE NUMBER THAT MOVES WHEN A ROOT MAY READ OTHERWISE, for a reader that would walk every root
 * each frame to find nothing changed (`../../lighting/distanceField/objectTracker.ts`): a world's
 * version, a parked or hidden flag, a mark, whether a placement moves. Each of those has one home
 * that writes it, and that home calls `rootWritten` beside its write: `rootsRevision.test.ts` lists
 * them and scans the sources for a write of those names anywhere else, which an alias would escape,
 * so a root is written through its home. It counts for every session of the page: one session's
 * write costs another's reader a walk that finds nothing, never a change it misses.
 */
let revision = 0

/** A root's world, flags or mark were written, or whether a placement moves. */
export function rootWritten() {
  revision++
}

/** The number `rootWritten` moves: the same at two reads, no root reads otherwise. */
export const rootsRevision = () => revision
