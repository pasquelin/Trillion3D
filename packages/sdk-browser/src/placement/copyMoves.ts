/**
 * THE RANKS WHOSE COPY'S DATA MOVED, one list a session (`WebgpuVisState.copyMoves`): a root whose
 * row's random number, fade group or centre changed (`PlacementRows.instanceMoved`, followed by
 * `webgpuPlacements.ts`) is noted once, and each reader — the copy words of a scene trace
 * (`../lighting/rays/sceneTrace/sceneCopies.ts`) — writes those ranks again from its mark, never the
 * whole table. Past a bound the notes are let go: a reader whose mark they held writes its table
 * whole.
 */
export interface CopyMoves {
  /** The ranks noted since `base`. */
  readonly ranks: number[]
  /** The mark of the first rank held: every mark before it was let go. */
  base: number
  /** What a reader at the last mark reads — no rank, that mark —, made once a mark: an image where
   *  no copy moved allocates nothing. */
  still?: { readonly ranks: readonly number[]; readonly mark: number }
}

/** No rank. */
const NO_RANK: readonly number[] = []

/** No rank moved. */
export const createCopyMoves = (): CopyMoves => ({ ranks: [], base: 0 })

/** The notes a session holds at most before they are let go: a growth of many copies is written
 *  whole, once, rather than walked rank by rank. */
const MOST_NOTES = 1 << 14

/** Rank `rank`'s copy's data moved. */
export function noteCopyMoved(moves: CopyMoves, rank: number) {
  if (moves.ranks.length >= MOST_NOTES) {
    moves.base += moves.ranks.length
    moves.ranks.length = 0
  }
  moves.ranks.push(rank)
}

/** The ranks noted past `mark`, and the mark they reach; none where the notes past it were let go.
 *  A mark at or past the last reads no rank, the same answer for as long as nothing is noted. */
export function copyMovesSince(moves: CopyMoves, mark: number) {
  if (mark < moves.base) return undefined
  const end = moves.base + moves.ranks.length
  if (mark < end) return { ranks: moves.ranks.slice(mark - moves.base), mark: end }
  if (moves.still?.mark !== end) moves.still = { ranks: NO_RANK, mark: end }
  return moves.still
}
