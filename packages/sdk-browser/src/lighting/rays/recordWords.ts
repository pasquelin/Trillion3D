import { writeRanges, type RangeTarget } from '../../geometry/dag/runWrites.ts'

/** Words of a record of the table: its pool slot plus one (zero out of the pool), its flags and its
 *  coplanar layer's depth units (`RECORD_DEPTH_SHIFT`), the first vertex of its float geometry, its
 *  corners, and a sprite's rotation in radians, the bits of an f32 (`RECORD_ROTATION`, 0 on any
 *  other surface). */
export const RECORD_WORDS = 5

/** The records of a piece. */
const PIECE_SHIFT = 14,
  PIECE = 1 << PIECE_SHIFT

/**
 * The words of the rays' records (`rayRecords.ts`) on the host, in pieces of one size: a table that
 * takes more records — the cut's slots grown (`../../geometry/dag/slotGrowth.ts`) — makes pieces and
 * moves none.
 */
export function createRecordWords() {
  let pieces: Uint32Array<ArrayBuffer>[] = [],
    count = 0
  const table = {
    /** The records held. */
    get count() {
      return count
    },
    /** `records` records, every one zero. */
    make(records: number) {
      pieces = []
      count = 0
      table.hold(records)
    },
    /** `records` records at least, those past the ones held zero. */
    hold(records: number) {
      count = Math.max(count, records)
      while (pieces.length * PIECE < count) pieces.push(new Uint32Array(PIECE * RECORD_WORDS))
    },
    /** Record `n`'s words. */
    put(n: number, words: ArrayLike<number>) {
      pieces[n >>> PIECE_SHIFT].set(words, (n & (PIECE - 1)) * RECORD_WORDS)
    },
    /** Record `n`'s word `word`. */
    word: (n: number, word: number) =>
      pieces[n >>> PIECE_SHIFT][(n & (PIECE - 1)) * RECORD_WORDS + word],
    /** The increasing records `changed` sent through `target`, or every one, a piece at a time. */
    send(target: RangeTarget, changed?: Int32Array) {
      for (let k = 0, at = 0; k < pieces.length; k++) {
        const data = pieces[k],
          first = k * PIECE,
          base = first * RECORD_WORDS
        if (!changed) {
          const held = Math.min(PIECE, count - first) * RECORD_WORDS
          target(base * 4, data.buffer, 0, held * 4)
          continue
        }
        const from = at
        while (at < changed.length && changed[at] < first + PIECE) at++
        if (at === from) continue
        writeRanges(target, changed.subarray(from, at), at - from, {
          ...{ data, sourceBase: -base, targetBase: 0, stride: RECORD_WORDS },
        })
      }
    },
  }
  return table
}
export type RecordWords = ReturnType<typeof createRecordWords>
