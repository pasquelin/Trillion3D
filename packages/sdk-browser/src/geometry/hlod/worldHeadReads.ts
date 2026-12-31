import { PRIORITY_VISIBLE } from '../streaming/priority.ts'
import type { PageQueue } from '../streaming/types.ts'
import { appendTo, countBy } from '../../../../math/src/sequence/counts.ts'
import type { WorldHeads } from './worldHeads.ts'
import type { WorldHold } from './worldBundles.ts'

/** What the session does with a cell's records before its bundles are held: resolved once it can
 *  draw them. */
export type HeadArrival = (cell: number) => void | Promise<void>
/** A session told the heads that come, and each cell whose last hold went, landed or not. */
type HeadFollower = { arrived: HeadArrival; left?: (cell: number) => void }

/** The sessions that follow the heads: each head that lands is told to all, and waited for in all;
 *  each cell no hold keeps any more, too. */
function createFollowers() {
  const followers = new Set<HeadFollower>()
  return {
    arrived: (cell: number) => Promise.all([...followers].map(({ arrived }) => arrived(cell))),
    left(cell: number) {
      for (const { left } of followers) left?.(cell)
    },
    /** Each head that arrives is told `arrived` from now on, each cell no hold keeps any more
     *  `left`; returns what stops both. */
    follow(arrived: HeadArrival, left?: HeadFollower['left']) {
      const follower = { arrived, left }
      followers.add(follower)
      return () => void followers.delete(follower)
    },
  }
}

type OnBound = <T>(
  signal: AbortSignal | undefined,
  use: (session: PageQueue) => Promise<T>,
) => Promise<T>

/** A cell's head in, read as asked when it is not, its pages in the catalogue. */
const createLanding =
  (heads: WorldHeads, onBound: OnBound) =>
  (cell: number, { signal, priority = PRIORITY_VISIBLE }: WorldHold) =>
    onBound(signal, async (session) => {
      if (heads.at(cell)) return
      const own = signal ?? session.signal,
        bytes = await session.readBytes(heads.addressOf(cell), own, priority)
      own.throwIfAborted()
      if (!heads.at(cell)) session.admit(heads.land(cell, bytes))
    })

/** The keeps of `heads`: a hold's, and a session's beside them. What a head brought leaves the catalogue
 *  of the queue bound (`bound`) with its last keep; `left` is told each cell whose last hold went. */
function createKeeps(
  heads: WorldHeads,
  bound: () => PageQueue | undefined,
  left: (cell: number) => void,
) {
  /** Per cell, what lets each hold's keep of its head go. */
  const keeps = new Map<number, (() => string[])[]>()
  const forget = (gone: string[]) => void (gone.length && bound()?.forget(gone))
  return {
    /** Whether a hold keeps `cell`'s head, in or on its way. */
    has: (cell: number) => keeps.has(cell),
    /** A hold more keeps `cell`'s head. */
    take: (cell: number) => appendTo(keeps, cell, heads.keep(cell)),
    /** A hold of `cell` lets its head go. */
    drop(cell: number) {
      const own = keeps.get(cell)
      forget(own?.pop()?.() ?? [])
      if (!own || own.length) return
      keeps.delete(cell)
      left(cell)
    },
    /** `cell`'s head, in now, kept beside the holds till what this gives is called: a session draws
     *  from its records past the last hold. */
    keep(cell: number) {
      const leave = heads.keep(cell)
      return () => forget(leave())
    },
  }
}

/** The reads of `heads`, each cell's before its bundles are held, through the queue bound (`onBound`), whose
 *  catalogue lets go of what a head brought (`bound`):
 *  a read its session's close stopped is asked again of the next session's. A cell's holds are alike:
 *  one let go while the head is on its way is any of those that wait on it. */
export function createHeadReads(
  heads: WorldHeads,
  onBound: OnBound,
  bound: () => PageQueue | undefined,
) {
  /** Per cell, the holds that wait on its head; the cells kept for the world's life; the sessions told
   *  each head that arrives; the keeps of the holds. */
  const waiting = new Map<number, number>(),
    standing = new Set<number>(),
    followers = createFollowers(),
    keeps = createKeeps(heads, bound, followers.left)
  const landed = createLanding(heads, onBound)
  return {
    follow: followers.follow,
    /** Whether a hold keeps `cell`'s head, in or on its way, or the world does. */
    wanted: (cell: number) => standing.has(cell) || keeps.has(cell),
    keep: keeps.keep,
    /** `cell`'s head read as `asked` and taken by the session: whether its hold still stands. */
    async read(cell: number, asked: WorldHold) {
      countBy(waiting, cell, 1)
      keeps.take(cell)
      asked.signal?.throwIfAborted()
      await landed(cell, asked)
      await followers.arrived(cell)
      if (!waiting.has(cell)) return false
      countBy(waiting, cell, -1)
      return true
    },
    /** The head of bundle `bundle`'s cell, which a hold keeps, in: read as `asked` when it is not. */
    landedOf: (bundle: number, asked: WorldHold) => landed(heads.cellOf(bundle), asked),
    /** The heads of `cells`, in for the world's life. */
    async always(cells: readonly number[], signal?: AbortSignal) {
      for (const cell of cells) {
        heads.keep(cell)
        standing.add(cell)
      }
      await Promise.all(cells.map((cell) => landed(cell, { signal })))
    },
    /** A hold of `cell` let go: whether one that still waited on its head was. */
    letGo(cell: number) {
      if (!waiting.has(cell)) return false
      countBy(waiting, cell, -1)
      keeps.drop(cell)
      return true
    },
    /** A hold of `cell` whose head was in let go. */
    left: keeps.drop,
  }
}
