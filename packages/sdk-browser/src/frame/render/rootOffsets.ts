import type { RootOffsetRow } from '../../geometry/rows/page/offsetRow.ts'
import { placementStoredChannelsOf } from '../../geometry/dag/info/placementInfoLayout.ts'
import { compactList, renumberRanks, type Renumbering } from '../../placement/ranks/rankMap.ts'

/** The light groups the object of `row` is stored in, 0 for the default's. */
const channelsOf = (row: RootOffsetRow | undefined) => placementStoredChannelsOf(row?.bits ?? 0)
/** Whether the object of `row` is in a light group set other than the default's. */
const isChannelled = (row: RootOffsetRow | undefined) => channelsOf(row) !== 0
const asksMarkedDepth = (row: RootOffsetRow | undefined) => (row?.markedDepth ?? 0) !== 0
const asksAlways = (row: RootOffsetRow | undefined) => row?.cache === 'always'
/** Whether two rows say the same. */
const same = (a: RootOffsetRow | undefined, b: RootOffsetRow | undefined) =>
  a === b || (!!a && !!b && sameWords(a, b))
const sameWords = (a: RootOffsetRow, b: RootOffsetRow) =>
  a.bits === b.bits &&
  a.markedDepth === b.markedDepth &&
  a.order === b.order &&
  a.evaluate === b.evaluate &&
  a.velocity === b.velocity &&
  a.disable === b.disable &&
  a.most === b.most &&
  a.worn === b.worn &&
  a.always === b.always &&
  a.cache === b.cache &&
  a.centre.every((value, k) => value === b.centre[k])

/** Root `rank`, which held `previous`, among the roots asking for the marked depth (`asking`) and
 *  those asking `always`, in the order they were first held, as `row` says. Returns whether
 *  `asking` changed. */
function holdAsks(
  asking: Set<number>,
  always: number[],
  rank: number,
  row: RootOffsetRow | undefined,
  previous: RootOffsetRow | undefined,
) {
  if (asksAlways(row) && !asksAlways(previous)) always.push(rank)
  else if (!asksAlways(row) && asksAlways(previous)) always.splice(always.indexOf(rank), 1)
  if (asksMarkedDepth(row) === asksMarkedDepth(previous)) return false
  if (asksMarkedDepth(row)) asking.add(rank)
  else asking.delete(rank)
  return true
}

/** The rows follow a compaction of the session's ranks: those of the roots let go dropped, in one
 *  pass; every row that stays, the roots asking `always` and those asking for the marked depth at
 *  their new ranks, the order kept. Returns how many of the rows dropped were channelled. */
function renumberRows(
  rows: (RootOffsetRow | undefined)[],
  always: number[],
  asking: Set<number>,
  r: Renumbering,
) {
  let dropped = 0
  for (let old = 0; old < rows.length; old++) if (r.of(old) < 0) dropped += +isChannelled(rows[old])
  compactList(rows, r)
  always.length = renumberRanks(always, r)
  const asked = [...asking]
  asking.clear()
  for (const old of asked) if (r.of(old) >= 0) asking.add(r.of(old))
  return dropped
}

/**
 * WHAT THE ROOTS OF A SESSION HOLD OF THEIR OFFSETS (`offsetReach.ts` writes it, the page-row writer
 * reads it): by the root's rank, the row of words its object says of the offsets its surfaces move
 * vertices by (`RootOffsetRow`) and of the object itself (its bits) — none for a root that says nothing —, and the ranks of the
 * rows that ask `always`, in the order they were first held, which is all the image walks. Also held: how many
 * of the rows say their object is in a light group other than the default's (`channelled`, which the
 * lit programs' channel cut reads). The rows follow a compaction of the session's ranks
 * (`renumber`, held by `holdRanks` on the layout): until the next scan reads the roots again
 * (`followOffsets`), what a root's rank reads is its own row.
 */
export function createRootOffsets() {
  const rows: (RootOffsetRow | undefined)[] = []
  const always: number[] = []
  let channelled = 0
  // The roots whose objects ask for the marked depth, and a count that moves whenever the set does.
  const asking = new Set<number>()
  let askRevision = 0
  // A count that moves whenever the light groups of a row do: what a reader of them compares before it walks
  // them.
  let channelsRevision = 0
  const offsets = {
    /** Root `rank`'s row, none for a root that says nothing. */
    rowOf: (rank: number) => rows[rank],
    /** The ranks of the roots whose objects keep their shadows `always`. */
    always: (): readonly number[] => always,
    /** How many roots' objects are in a light group other than the default's. */
    channelled: () => channelled,
    /** The ranks of the roots whose objects ask for the marked depth, and a count that moves with the set. */
    askingMarkedDepth: (): ReadonlySet<number> => asking,
    markedDepthRevision: () => askRevision,
    /** A count that moves whenever the light groups of a row change or the rows are cleared: the same at two
     *  reads, every row's channels read the same. */
    channelsRevision: () => channelsRevision,
    /** Root `rank` takes `row` (none: it says nothing). True when it changed what a placement, a page or an item holds. */
    hold(rank: number, row: RootOffsetRow | undefined) {
      const previous = rows[rank]
      // Always the row last read: what it says of who carries it is no word of the record.
      rows[rank] = row
      if (same(previous, row)) return false
      if (channelsOf(row) !== channelsOf(previous)) channelsRevision++
      channelled += +isChannelled(row) - +isChannelled(previous)
      if (holdAsks(asking, always, rank, row, previous)) askRevision++
      return true
    },
    /** The roots from rank `count` on forgotten: the session holds fewer roots than it did. */
    shrink(count: number) {
      for (let rank = count; rank < rows.length; rank++)
        if (rows[rank]) offsets.hold(rank, undefined)
      rows.length = Math.min(rows.length, count)
    },
    /** The rows follow a compaction of the session's ranks (`renumberRows`), the channelled count
     *  without the roots let go; each count moves, its ranks naming others. */
    renumber(r: Renumbering) {
      channelled -= renumberRows(rows, always, asking, r)
      askRevision++
      channelsRevision++
    },
    /** Every root forgotten: the session's roots were laid again. */
    clear() {
      rows.length = 0
      always.length = 0
      channelled = 0
      asking.clear()
      askRevision++
      channelsRevision++
    },
  }
  return offsets
}

export type RootOffsets = ReturnType<typeof createRootOffsets>
