import type { ReadRange } from '../cluster/ranged.ts'
import type { EngineDiagnostic } from '../../diagnostic/events/types.ts'
import type { PageCache } from './pageCache.ts'
import type { LazyDiagnostic } from '../../diagnostic/events/engineDiagnostic.ts'
import type { TransferQueue } from './queueRanges.ts'
import type { ReadFailures } from './failures.ts'

/**
 * What a frame tells the page cache it keeps: a REQUEST RANK delta, not an address list.
 * Rank is set once and for all by the catalogue, `urls` translates it, and only entries and
 * exits are walked — a cut of fifteen thousand pages that changes only ten therefore
 * costs no ten thousand string hashes per frame. `held` carries full membership: it is
 * used to take over when another engine wrote the pins.
 */
export interface HostRetentionDelta {
  /** Request rank → address. The same table for the life of the scene: its identity names the emitter. */
  readonly urls: readonly string[]
  /** Pages that entered. */
  readonly entered: Int32Array
  /** How many entered. */
  readonly enteredCount: number
  /** Pages that left. */
  readonly exited: Int32Array
  /** How many left. */
  readonly exitedCount: number
  /** Pages held. */
  readonly held: Int32Array
  /** How many held. */
  readonly heldCount: number
}

/** How `request` reads a batch: its owner's signal, its priority, and what runs as each page
 *  lands, handed its bytes. */
export interface BatchRead {
  /** Lets the batch's reads go: a read no one waits on any more is dropped while it waits. */
  signal: AbortSignal
  /** Queue priority, 1 by default. */ priority?: number
  /** Runs as each page's read lands, not after the whole batch. */
  onPage?: (url: string, bytes: Uint8Array) => unknown
}

/** One page a streamer fetches: where, how big, and its fingerprint. */
export interface StreamPage {
  /** Where it is read, or its name in the catalogue when it is a `range` of another file. */
  url: string
  /** Its size. */
  bytes: number
  /** Its size once inflated, for a bundle stored as raw DEFLATE: `bytes` is then what is read and
   *  proven, and the cache holds `decodedBytes`. Absent, the bytes are held as read. */
  decodedBytes?: number
  /** Fingerprint of its bytes, which its read checks with its size. */
  sha256: string
  /** A page that is the `bytes` of the file at `file` from `offset`, read by an HTTP Range: the
   *  queue reads the ranges queued end to end in one file by one request (`queueRanges.ts`). */
  range?: { file: string; offset: number }
  /** A page that is `bytes` from `offset` of the bundle the catalogue names `url`: never read on
   *  its own, served from that bundle's one read, kept and dropped with it. */
  bundle?: { url: string; offset: number }
  /** False for a page whoever asks it keeps what it decodes: read for those who join its read,
   *  never kept in the page cache, its bytes held once. */
  kept?: boolean
  /** A cell's head (`../hlod/worldHeads.ts`): read in the heads' lane, `HEADS_IN_FLIGHT` at once at
   *  most (`queueRanges.ts`). */
  head?: boolean
}
/** The pages a resource mounted in the open session brings: `admit`-ted before they are
 *  read, `forget`-ten with their bytes once it is unmounted. */
type PageCatalogue = {
  admit(pages: readonly StreamPage[]): void
  forget(urls: readonly string[]): void
}
/** What a scene's readers ask of the session's queue (`createPageStreamer`): pages admitted, read
 *  at a priority with the signal that lets the asker go, and let go; `signal` its life, aborted
 *  once it is disposed. */
export type PageQueue = PageCatalogue & {
  readBytes(url: string, signal: AbortSignal, priority?: number): Promise<Uint8Array>
  /** One more owner of `url`'s page in the cache, till `unpin` lets it go. */
  pin(url: string): void
  unpin(url: string): void
  /** Bytes of a file outside the catalogue, by an HTTP Range through the page cache. */
  readRange: ReadRange
  readonly signal: AbortSignal
}
/** How a page streamer reads (`createPageStreamer`): through `cache`, its owner's, which reserves
 *  its manifest tables and its transfer queue beside its pages; every other member has a
 *  default. */
export interface PageStreamerOptions {
  /** The page cache it reads through, its owner's: it outlives the streamer. */
  cache: PageCache
  /** Cancels every read once aborted. */
  signal?: AbortSignal
  /** Reads running at once; `DEFAULT_PAGE_WORKERS` by default, the streaming pages that may be
   *  pending (`../../session/engine/common.ts`). */
  workerCount?: number
  /** Hears each page that leaves the cache. */
  onEvict?: (url: string) => void
  /** Bytes the transfer queue may hold; `DEFAULT_PAGE_TRANSFER_BYTES` by default, those pending
   *  streaming pages at their most bytes each. */
  maxTransferBytes?: number
  /** Hears each step of every read. */
  onDiagnostic?: (diagnostic: EngineDiagnostic) => void
  /** Hears a read that fails, by its page's url: waiting on a cause that may pass or tried without
   *  end, at its first failure in a row; and when it is given up (`givenUp`); a read that landed is
   *  heard again at its next failure (`./failures.ts`). */
  onStalled?: (failure: { key: string; cause: unknown; givenUp: boolean }) => void
  /** How many times a read that failed by a cause that would fail again is tried again before its
   *  page is given up, read at each failure (`streamingRetryCount`); negative, without end.
   *  `DEFAULT_STREAMING_RETRY_COUNT` by default. A cause that may pass never gives a page up. */
  numRetries?: () => number
  /** The object a page's url belongs to, when it belongs to one: a page given up makes its object
   *  invalid, and no page of it is read again (`failures.ts`). */
  objectOf?: (url: string) => number | undefined
}
export type Job = {
  url: string
  priority: number
  order: number
  /** The bytes its transfer holds in flight. */
  bytes: number
  /** Its place in the queue's heap, −1 out of it (`queueOrder.ts`). */
  slot: number
  /** The range of a file it reads, when its page is one (`StreamPage.range`). */
  range?: StreamPage['range']
  /** Whether it reads a cell's head (`StreamPage.head`). */
  head: boolean
  /** `waiting`: its last read failed and its server asked a wait, queued again once it ends
   *  (`failures.ts`); a read asked again at once is `queued` again as it fails. */
  state: 'queued' | 'active' | 'waiting'
  /** How many wait on it (`waitShared`). */
  askers: number
  promise: Promise<Uint8Array>
  resolve: (value: Uint8Array) => void
  reject: (reason: unknown) => void
}

export type StreamContext = {
  base: string
  catalog: Map<string, StreamPage>
  /** The decoded-page cache the streamer reads through. */
  store: PageCache
  jobs: Map<string, Job>
  queue: TransferQueue
  /** The pages kept, each with its count of owners (`streamingPins.ts`). */
  pinned: Map<string, number>
  failures: ReadFailures
  abort: AbortController
  limit: number
  maxTransferBytes: number
  onEvict?: (url: string) => void
  onDiagnostic?: (diagnostic: EngineDiagnostic) => void
  state: {
    order: number
    active: number
    activeBytes: number
    requested: number
    hits: number
    misses: number
    bytesRead: number
    loaded: number
    evictions: number
    admissionBlocked: number
    /** CPU bytes the catalogue's tables hold (`manifestTables.ts`), as pages join and leave it. */
    tableBytes: number
    disposed: boolean
    /** Bytes the engine's own tables take from the cache's share (`reserve`), as last told:
     *  those tables follow the view. */
    engineBytes: number
  }
  /** `undefined` when nobody listens: `emit?.(…)` then builds nothing (`lazyDiagnostic`). */
  emit: LazyDiagnostic | undefined
}
