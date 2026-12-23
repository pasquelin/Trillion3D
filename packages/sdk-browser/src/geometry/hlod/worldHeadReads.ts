import { PRIORITY_VISIBLE } from '../streaming/priority.ts'
import type { PageQueue } from '../streaming/types.ts'
import { appendTo, countBy } from '../../../../math/src/sequence/counts.ts'
import type { WorldHeads } from './worldHeads.ts'
import type { WorldHold } from './worldBundles.ts'

/** What the session does with a cell's records before its bundles are held: resolved once it can
 *  draw them. */
export type HeadArrival = (cell: number) => void | Promise<void>

/** The reads of `heads`, each cell's before its bundles are held, through the queue bound (`onBound`), whose
 *  catalogue lets go of what a head brought (`bound`):
 *  a read its session's close stopped is asked again of the next session's. A cell's holds are alike:
 *  one let go while the head is on its way is any of those that wait on it. */
export function createHeadReads(
  heads: WorldHeads,
  onBound: <T>(
    signal: AbortSignal | undefined,
    use: (session: PageQueue) => Promise<T>,
  ) => Promise<T>,
  bound: () => PageQueue | undefined,
) {
  /** Per cell, the holds that wait on its head, and what lets each hold's keep of it go. */
  const waiting = new Map<number, number>(),
    keeps = new Map<number, (() => string[])[]>()
  const drop = (cell: number) => {
    const own = keeps.get(cell),
      gone = own?.pop()?.() ?? []
    if (own && !own.length) keeps.delete(cell)
    if (gone.length) bound()?.forget(gone)
  }
  /** `cell`'s head in, read as `asked` when it is not, its pages in the catalogue. */
  const landed = (cell: number, { signal, priority = PRIORITY_VISIBLE }: WorldHold) =>
    onBound(signal, async (session) => {
      if (heads.at(cell)) return
      const own = signal ?? session.signal,
        bytes = await session.readBytes(heads.addressOf(cell), own, priority)
      own.throwIfAborted()
      if (!heads.at(cell)) session.admit(heads.land(cell, bytes))
    })
  const reads = {
    arriving: undefined as HeadArrival | undefined,
    /** `cell`'s head read as `asked` and taken by the session: whether its hold still stands. */
    async read(cell: number, asked: WorldHold) {
      countBy(waiting, cell, 1)
      appendTo(keeps, cell, heads.keep(cell))
      asked.signal?.throwIfAborted()
      await landed(cell, asked)
      await reads.arriving?.(cell)
      if (!waiting.has(cell)) return false
      countBy(waiting, cell, -1)
      return true
    },
    /** The heads of `cells`, in for the world's life. */
    async always(cells: readonly number[], signal?: AbortSignal) {
      for (const cell of cells) heads.keep(cell)
      await Promise.all(cells.map((cell) => landed(cell, { signal })))
    },
    /** A hold of `cell` let go: whether one that still waited on its head was. */
    letGo(cell: number) {
      if (!waiting.has(cell)) return false
      countBy(waiting, cell, -1)
      drop(cell)
      return true
    },
    /** A hold of `cell` whose head was in let go. */
    left: drop,
  }
  return reads
}
