/**
 * THE RANKS WHOSE COPY'S DATA MOVED, one list a session (`WebgpuVisState.copyMoves`): a root whose
 * row's random number, fade group or centre changed (`PlacementRows.instanceMoved`, followed by
 * `webgpuPlacements.ts`) is noted once, and each reader — the copy words of a scene trace
 * (`../lighting/rays/sceneTrace/sceneCopies.ts`) — writes those ranks again from its mark, never the
 * whole table. Past a bound the notes are let go: a reader whose mark they held writes its table
 * whole, as does every reader at a compaction of the ranks, whose notes name other roots
 * (`letCopyMovesGo`).
 */
export interface CopyMoves {
  /** The ranks noted since `base`. */
  readonly ranks: number[]
  /** The mark of the first rank held: every mark before it was let go. */
  base: number
  /** What a reader reads past its mark (`copyMovesSince`), written in place: an image allocates
   *  nothing, whether a copy moved or not. */
  readonly since: CopyMovesSince
}

/** The ranks noted past a mark: those of `ranks` from `from` on, read at once — the next note or
 *  question writes over them —, and the mark they reach (`reach`, the reader's next mark: a name
 *  of its own, no root's `mark`). */
export interface CopyMovesSince {
  readonly ranks: readonly number[]
  readonly from: number
  readonly reach: number
}

/** No rank moved. */
export function createCopyMoves(): CopyMoves {
  const ranks: number[] = []
  return { ranks, base: 0, since: { ranks, from: 0, reach: 0 } }
}

/** The notes a session holds at most before they are let go: a growth of many copies is written
 *  whole, once, rather than walked rank by rank. */
const MOST_NOTES = 1 << 14

/** Every note let go: a reader whose mark they held writes its table whole. */
export function letCopyMovesGo(moves: CopyMoves) {
  moves.base += moves.ranks.length
  moves.ranks.length = 0
}

/** Rank `rank`'s copy's data moved. */
export function noteCopyMoved(moves: CopyMoves, rank: number) {
  if (moves.ranks.length >= MOST_NOTES) letCopyMovesGo(moves)
  moves.ranks.push(rank)
}

/** The ranks noted past `mark`, and the mark they reach (`CopyMoves.since`, the one answer, written
 *  over); none where the notes past it were let go. A mark at or past the last reads no rank. */
export function copyMovesSince(moves: CopyMoves, mark: number): CopyMovesSince | undefined {
  if (mark < moves.base) return undefined
  const since = moves.since as { from: number; reach: number },
    end = moves.base + moves.ranks.length
  since.from = Math.min(mark, end) - moves.base
  since.reach = end
  return moves.since
}
