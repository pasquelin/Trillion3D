/**
 * THE ONE NUMBER THAT MOVES WHEN A ROOT MAY READ OTHERWISE, AND WHAT EACH MOVE NAMED, for a reader
 * that would walk every root each frame to find nothing changed, or one thing
 * (`../../lighting/distanceField/objectTracker.ts`): a world's version, a parked or hidden flag, a
 * mark, whether a placement moves. Each of those has one home that writes it, and that home calls
 * `rootWritten` beside its write, with the rank it wrote at where it wrote one root:
 * `rootsRevision.test.ts` lists them and scans the sources for a write of those names anywhere else,
 * which an alias would escape, so a root is written through its home.
 *
 * It counts for every session of the page, and the last writes are kept for them all: each reader
 * keeps the number it last read and reads from there, which takes nothing from another reader. A
 * rank names a place in a list and no session: another session's write at that rank costs a reader
 * a look at a placement that finds it level, never a change it misses. Only numbers are kept, so a
 * session gone leaves nothing held.
 */
let revision = 0

/** How many of the last writes are kept, a power of two: a reader further behind reads every root. */
const WRITES_KEPT = 1 << 16

const writes = new Int32Array(WRITES_KEPT)

/** @internal What a write that is no one root's names: every reader reads all its roots again. */
export const ANY_RANK = -1

/** A root's world, flags or mark were written, or whether a placement moves: at `rank` of the cut's
 *  roots, or at any. */
export function rootWritten(rank = ANY_RANK) {
  writes[revision++ & (WRITES_KEPT - 1)] = rank
}

/** The number `rootWritten` moves: the same at two reads, no root reads otherwise. */
export const rootsRevision = () => revision

/** The rank write number `write` named, counted as `rootsRevision` counts them: the writes since a
 *  reader's last read are those from the number it read to the one it reads now, less one.
 *  `ANY_RANK` for one that named none, or one no longer kept. */
export const writtenRank = (write: number) =>
  revision - write > WRITES_KEPT ? ANY_RANK : writes[write & (WRITES_KEPT - 1)]
