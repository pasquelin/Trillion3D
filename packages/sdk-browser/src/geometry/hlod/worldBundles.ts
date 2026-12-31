/**
 * THE WORLD BUNDLES THE HLOD CELLS HOLD, READ THROUGH THE SESSION'S QUEUE.
 *
 * An HLOD cell whose actor is loaded holds the bundles of its actor's roots
 * (`WorldRoots.hlod`), each counted once whatever the cells sharing it, and lets them go when it is
 * released (`hlodCells.ts`). Each bundle is a page of the session's one read queue
 * (`worldRuns.ts`), asked by each hold with its own signal at the priority its cell holds with —
 * its unit's turn, in the cells' lane ahead of the view's pages (`cellPriority`) —, so no more than
 * the queue's transfers are in flight whatever the cells in reach, and the bundles queued end to
 * end in the binary are one request. The queue is the one shared read: a bundle on its way is one
 * read whoever asks it, and one no hold waits on is dropped unread while it waits. A read that
 * fails is asked again at once by the queue, the holds still waiting, as many times as its tries
 * allow (`../streaming/failures.ts`); one that failed past them is refused at once. A hold whose session
 * closed while it read waits for the next session's queue (`bind`), and reads there.
 *
 * A bundle held is pinned in the page cache of the session it was read through, its pages served
 * from it by the one reader every page goes through (`worldRuns.ts`); a session that binds pins
 * again what the holds keep. The cells whose actor is always loaded — a chain's top
 * (`src/hlod/cells.rs`) — hold theirs as any other, with no budget of their own: always loaded is
 * loaded whatever it weighs.
 *
 * Who follows the cells' bundles watches each as the first cell holds it, the last lets it go, or
 * its read is refused for good (`watch`, `BundleMove`): the roots they carry join the cut's cache
 * cover while held, and are given up once refused (`../../frame/prepare/heldCover.ts`).
 *
 * A world whose cells have heads (`worldHeads.ts`) names a cell's bundles in its head: a hold reads
 * the head first — one read, of which the rows and the root bundles are slices —, then its bundles
 * are held as any other's, once the session has what the records bring (`takeHeads`). Till then the
 * cell holds nothing and no watcher hears of it: it is still missing.
 *
 * Cost, for C cells in reach holding b bundles each, K transfers and t the time of one read: at
 * most K requests in flight and K / t started a second whatever C, each bundle read once while it
 * is held or on its way, O(b) work per hold or release and none per frame. Floor: the first view's
 * reads take ⌈reads / K⌉ round trips beside their bytes over the bandwidth.
 */
import type { WorldRoots } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import { waited } from '../../../../sdk-core/src/runtime/sharedRead.ts'
import { createListeners, type Listeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import { PRIORITY_VISIBLE } from '../streaming/priority.ts'
import type { PageQueue, StreamPage } from '../streaming/types.ts'
import { readWhole, worldBundleAddress, worldPages } from './worldRuns.ts'
import type { WorldHeads } from './worldHeads.ts'
import { createHeadReads, createLanding, type HeadArrival } from './worldHeadReads.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { countBy } from '../../../../math/src/sequence/counts.ts'

/** How a cell holds: the read priority of its bundles, and the signal that lets its hold go — the
 *  session's life when it names none. */
export type WorldHold = { signal?: AbortSignal; priority?: number }
/** A bundle held: how many cells hold it, the most urgent priority a hold asked it at, and the
 *  session whose cache pins it once read. */
type Held = {
  cells: number
  priority: number
  pinnedIn?: PageQueue
  /** The name it is pinned under. */
  address?: string
  failed?: boolean
}
/** What became of a bundle the cells hold, as its watchers hear it: held by a first cell
 *  (`held`), let go by the last (`released`), or its read refused for good while held (`failed`):
 *  its roots never come. */
export type BundleMove = 'held' | 'released' | 'failed'
/** Told what became of `bundle` (`BundleMove`). */
type Watcher = (bundle: number, move: BundleMove) => void
/** Told that `cell` holds its actor (`held`), by a first hold, or that its last let it go. */
type CellWatcher = (cell: number, held: boolean) => void

/** How the bundles of a world are named in its catalogue: what a read of each asks, what holds it in
 *  the page cache, and every entry the catalogue takes at a bind. */
type Names = {
  read(bundle: number): string
  holder(bundle: number): string
  bytes(bundle: number): number
  pages(): StreamPage[]
}
/** The names of `table`'s bundles in its binary at `url`, each read with its cell's head where it
 *  lies in one of `heads`. */
function bundleNames(table: WorldRoots, url: string, heads?: WorldHeads): Names {
  const read = (bundle: number) => worldBundleAddress(table, url, bundle)
  return {
    read,
    holder: heads ? heads.holderOf : read,
    bytes: (bundle) => table.bundles[bundle].bytes,
    pages: heads ? heads.pages : () => worldPages(table, url),
  }
}

/** The bundles of `table` the cells hold, each counted once whatever the cells sharing it; and
 *  each cell's bundles, listed on its first hold. Its `watchers` hear each bundle the cells start
 *  or stop holding. */
function createBundleCounts(
  names: Names,
  watchers: Listeners<Parameters<Watcher>>,
  cellWatchers: Listeners<Parameters<CellWatcher>>,
  cellBundles: (cell: number) => readonly number[],
) {
  const held = new Map<number, Held>()
  /** Each cell held: its holds, each released once. */
  const cells = new Map<number, number>()
  const counts = {
    held,
    cells: cells as ReadonlyMap<number, number>,
    /** `bundle` held by one more cell. */
    take(bundle: number) {
      let own = held.get(bundle)
      if (!own) held.set(bundle, (own = { cells: 0, priority: Infinity }))
      if (own.cells++ === 0) watchers.emit(bundle, 'held')
      return own
    },
    /** `bundle` held by one cell less: let go, unpinned, with the last. One refused for good was
     *  told so (`failed`): its leave tells nothing more, a later hold telling it held anew. */
    letGo(bundle: number) {
      const own = held.get(bundle)
      if (!own || --own.cells > 0) return
      if (!own.failed) watchers.emit(bundle, 'released')
      held.delete(bundle)
      if (own.pinnedIn && !own.pinnedIn.signal.aborted) own.pinnedIn.unpin(own.address!)
    },
    /** `bundle`'s read failed for good: its cells still hold it till they leave, but its roots,
     *  which can never load, are told given up at once (`failed`), never as a release. */
    failed(bundle: number) {
      const own = held.get(bundle)
      if (!own || own.failed) return
      own.failed = true
      watchers.emit(bundle, 'failed')
    },
    /** Whether who follows the cells' bundles holds `bundle`: a cell does, its read not refused. */
    followed: (bundle: number) => held.has(bundle) && !held.get(bundle)!.failed,
    /** `cell` left: its bundles are let go, once. */
    release(cell: number) {
      const holds = cells.get(cell)
      if (!holds) return
      for (const bundle of cellBundles(cell)) counts.letGo(bundle)
      countBy(cells, cell, -1)
      if (holds === 1) cellWatchers.emit(cell, false)
    },
    /** `cell`'s bundles, counted once more. */
    listed(cell: number) {
      const first = !cells.has(cell)
      countBy(cells, cell, 1)
      if (first) cellWatchers.emit(cell, true)
      return cellBundles(cell)
    },
  }
  return counts
}

/** The queue a world's bundles are read through: bound by each session — or a world's model as it
 *  loads —, its catalogue given every bundle and page and what `kept` holds pinned in its cache;
 *  let go as it closes; a read asked while none is bound waits for the next (`next`). */
function createBinding(names: Names, kept: (session: PageQueue) => void) {
  let queue: PageQueue | undefined,
    bound = createDeferred<PageQueue>()
  /** `session` closed: a read asked from now on waits for the next one. */
  const closed = (session: PageQueue) => {
    if (queue !== session) return
    queue = undefined
    bound = createDeferred<PageQueue>()
  }
  return {
    /** The queue bound now, none while the last one bound is closed. */
    bound: () => (queue?.signal.aborted ? undefined : queue),
    /** The queue bound now, else the next one bound, waited on till `signal` lets go: a closed
     *  queue is never handed out. */
    next(signal?: AbortSignal) {
      if (queue?.signal.aborted) closed(queue)
      return queue ? Promise.resolve(queue) : waited(bound.promise, signal)
    },
    /** `session` reads the bundles from now on; one already closed — its device lost before it
     *  bound — is refused. */
    bind(session: PageQueue) {
      if (queue === session || session.signal.aborted) return
      session.admit(names.pages())
      kept(session)
      queue = session
      bound.resolve(session)
      session.signal.addEventListener('abort', () => closed(session), { once: true })
    },
  }
}

type BundleCounts = ReturnType<typeof createBundleCounts>

/** The bundles of `bundles` not read yet, held as `owns`, read through `session` as `asked` and
 *  pinned there by `pinIn`. A bundle of no bytes holds no page: nothing to read. */
const readOn = (
  names: Names,
  counts: BundleCounts,
  pinIn: (own: Held, bundle: number, session: PageQueue) => void,
  session: PageQueue,
  bundles: readonly number[],
  owns: Held[],
  asked: WorldHold,
) => {
  const signal = asked.signal ?? session.signal,
    priority = asked.priority ?? PRIORITY_VISIBLE
  const reads = owns.map((own, at) =>
    own.pinnedIn || names.bytes(bundles[at]) === 0
      ? undefined
      : session.readBytes(names.read(bundles[at]), signal, priority).then(
          () => pinIn(own, bundles[at], session),
          (error: unknown) => {
            // Refused for good, not let go: no read of this session would pass.
            if (!signal.aborted && !session.signal.aborted) counts.failed(bundles[at])
            throw error
          },
        ),
  )
  return Promise.all(reads)
}

/** The reads of the bundles `counts` holds, through the queue each session binds. */
function createBundleReads(names: Names, counts: BundleCounts) {
  const { held } = counts
  /** `own`, bundle `bundle` read, pinned in `session`'s cache: there alone. */
  const pinIn = (own: Held, bundle: number, session: PageQueue) => {
    if (own.pinnedIn === session || !held.has(bundle)) return
    if (own.pinnedIn && !own.pinnedIn.signal.aborted) own.pinnedIn.unpin(own.address!)
    session.pin((own.address = names.holder(bundle)))
    own.pinnedIn = session
  }
  // A session that binds pins again what the holds read before it.
  const binding = createBinding(names, (session) => {
    for (const [bundle, own] of held) if (own.pinnedIn) pinIn(own, bundle, session)
  })
  /** What `use` reads through the queue bound now, else the next one bound, till `signal` lets
   *  go: a read its session's close stopped is asked again of the next session's queue. */
  const onBound = async <T>(
    signal: AbortSignal | undefined,
    use: (session: PageQueue) => Promise<T>,
  ) => {
    for (;;) {
      const session = await binding.next(signal)
      try {
        return await use(session)
      } catch (error) {
        if (!session.signal.aborted || signal?.aborted) throw error
      }
    }
  }
  return {
    binding,
    onBound,
    /** The pages of `bundles`, held as `owns`, read as `asked`. */
    read: (bundles: readonly number[], owns: Held[], asked: WorldHold) =>
      onBound(asked.signal, (session) =>
        readOn(names, counts, pinIn, session, bundles, owns, asked),
      ),
  }
}

/** The bytes read through the queue bound (`onBound`) for a reader of its own. */
const bytesThrough = (
  names: Names,
  onBound: ReturnType<typeof createBundleReads>['onBound'],
  heads?: WorldHeads,
  landing = heads && createLanding(heads, onBound),
) => ({
  /** The file `page` names — the world's DAG —, read whole through the queue bound on `signal`
   *  (`readWhole`). */
  file: (page: StreamPage, signal?: AbortSignal) =>
    onBound(signal, (session) => readWhole(session, page, signal ?? session.signal)),
  /** The bytes of bundle `bundle`, read through the queue bound on `signal` at `priority` — one
   *  read with a hold's on its way, served from the cache once it is pinned —: an actor's rows,
   *  which its cell holds with its root pages (`hlodRows.ts`). Its cell's head, which that hold
   *  keeps, comes first: it alone says where the bundle lies. */
  async bytesOf(bundle: number, signal?: AbortSignal, priority = PRIORITY_VISIBLE) {
    if (heads) await landing!(heads.cellOf(bundle), { signal, priority })
    signal?.throwIfAborted()
    return onBound(signal, (session) =>
      session.readBytes(names.read(bundle), signal ?? session.signal, priority),
    )
  },
})

/** What a session asks of the heads `arrivals` reads. */
const headsThrough = (arrivals: ReturnType<typeof createHeadReads> | undefined) => ({
  /** The heads of `cells` read, and in for the world's life (`worldHeads.ts`). */
  keepHeads: (cells: readonly number[], signal?: AbortSignal) => arrivals?.always(cells, signal),
  /** Each head that arrives is told `arrived`, before its cell is held (`HeadArrival`), and each
   *  cell whose last hold went `left`: a session's, each its own; returns what stops them. None of
   *  a world read whole. */
  takeHeads: (arrived: HeadArrival, left?: (cell: number) => void) =>
    arrivals?.follow(arrived, left),
  /** Whether a hold keeps `cell`'s head, and a session's own keep of it (`worldHeadReads.ts`). */
  wantsHead: (cell: number) => arrivals?.wanted(cell) ?? true,
  keepHead: (cell: number) => arrivals?.keep(cell),
})

/** The bundles of `table`'s binary at `url` the HLOD cells hold, read through the queue each
 *  session binds (`bind`). */
export function createWorldBundles(table: WorldRoots, url: string, heads?: WorldHeads) {
  const names = bundleNames(table, url, heads)
  // Per HLOD cell, the bundles of its actor's roots: the table's own list.
  const cellBundles = (cell: number): readonly number[] => table.hlod[cell] ?? []
  const watchers = createListeners<Parameters<Watcher>>(),
    cellWatchers = createListeners<Parameters<CellWatcher>>(),
    counts = createBundleCounts(names, watchers, cellWatchers, cellBundles),
    { held, take, listed } = counts
  const { binding, onBound, read } = createBundleReads(names, counts)
  const arrivals = heads && createHeadReads(heads, onBound, binding.bound)
  return {
    /** `cell` holds its actor's roots: their bundles are held, those neither read nor on their way
     *  read. Each hold is released once (`release`), landed or not: a hold
     *  that failed keeps its bundles wanted till then, and one whose `signal` aborted stops waiting,
     *  its bundles read on for another hold that waits on them. */
    async hold(cell: number, asked: WorldHold = {}) {
      if (arrivals && !(await arrivals.read(cell, asked))) return
      const bundles = listed(cell),
        owns = bundles.map(take),
        priority = asked.priority ?? PRIORITY_VISIBLE
      for (const own of owns) own.priority = Math.min(own.priority, priority)
      asked.signal?.throwIfAborted()
      await read(bundles, owns, asked)
    },
    /** The most urgent priority a hold asked `bundle` at: the root cover loads in that order. */
    priorityOf: (bundle: number) => held.get(bundle)?.priority ?? Infinity,
    /** `cell` let go: a bundle no held cell needs any more is let go. */
    release(cell: number) {
      if (arrivals?.letGo(cell)) return
      counts.release(cell)
      arrivals?.left(cell)
    },
    ...headsThrough(arrivals),
    ...bytesThrough(names, onBound, heads),
    /** The bundles the cells hold now, ascending, those refused for good left out. */
    held: () => [...held.keys()].filter(counts.followed).sort((a, b) => a - b),
    /** Tells `watcher` what becomes of each bundle the cells hold from now on, those held already
     *  first — each held, or refused for good —; returns what stops it. */
    watch(watcher: Watcher) {
      const stop = watchers.subscribe(watcher)
      for (const [bundle, own] of held) watcher(bundle, own.failed ? 'failed' : 'held')
      return stop
    },
    /** The cells that hold their actor now, whoever holds them. */
    cells: () => counts.cells.keys(),
    /** Whether `cell` is one of them. */
    holdsCell: (cell: number) => counts.cells.has(cell),
    /** Tells `watcher` each cell that starts or stops holding its actor from now on; returns what
     *  stops it. */
    watchCells: (watcher: CellWatcher) => cellWatchers.subscribe(watcher),
    /** The session's queue the bundles are read through: they join its catalogue, once. */
    bind: binding.bind,
  }
}
