/**
 * What a partition's frame reads of its session (`CellFrameIo`), and the run of frames a session's
 * open waits on (`primeFrames`): the cells the plan wants read, decoded and placed before the
 * engines read the rows (#575).
 */
import type { PlacementGrowth } from '../../placement/engineSceneUpdates.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import type { StreamPage } from '../streaming/types.ts'
import type { CellRows } from './cellDecode.ts'
import type { PageBody } from './cellIndex.ts'
import type { CellFrame } from './follow.ts'
import type { WorldCells } from '../dag/worlds/worldCells.ts'
import type { WorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import type { HlodCellView } from '../hlod/hlodCellView.ts'
import type { PartitionFeed } from './sourceFeed.ts'

/** Kept internal as `budget` is: the streamer's verified bytes and their decode off the main
 *  thread, those refused for good, requests, catalogue, rows, else the owner told. */
export type CellFrameIo = {
  /** The verified bytes of `url` held by the streamer, or `undefined` while there are none. */
  bytes(url: string): Uint8Array | undefined
  /** Decodes the bytes of a cell into its rows, off the main thread. */
  decode: (bytes: Uint8Array, url: string) => Promise<CellRows>
  /** Decodes the bytes of a page into its body, off the main thread. */
  decodePage: (bytes: Uint8Array, url: string) => Promise<PageBody>
  /** Whether a read of `url` is refused for good (`PageStreamer.failed`). */
  failed(url: string): boolean
  /** Asks `urls` of the streamer, by `priority` when given (`cellPriority`), else the view's own
   *  (`PRIORITY_VISIBLE`). */
  request(urls: readonly string[], priority?: number): void
  /** Admits the pages read into the catalogue. */
  admit(pages: readonly StreamPage[]): void
  /** Drops `urls` from the catalogue. */
  forget(urls: readonly string[]): void
  /** Tells the owner the rows from `from` to `to` were written. */
  update(rows: PlacementRows, from: number, to: number): void
  /** The session's growth, under which the rows of a running session grow in place. */
  grow?: PlacementGrowth
  /** The session's composition (`Engine.composePlacements`): rows linked to the scene's frame
   *  follow it on the GPU (`CellFrame`). */
  compose?: CellFrame['compose']
  /** Called when the rows cannot grow to fit the frame's views: the owner asks to open again. */
  outgrown?: () => void
  /** The cut's world cells while it packs the world DAG of this partition's world
   *  (`GpuSelection.world`). */
  world?: WorldCells
  /** Whether the frame runs in the initial load — the opening's (`primeFrames`), or a frame before
   *  the session's first image is shown (`Engine.initialLoad`) —, which holds no cell back from
   *  loading and weighs no slow streaming (`slowStreaming.ts`). */
  initialLoad?: boolean
  /** The clock of the session in seconds, what the view's velocity is measured by (`sourceVelocity.ts`);
   *  absent, the view is taken as standing still. */
  time?: number
  /** How the view streams the cells, the session's settings as they stand
   *  (`WORLD_STREAMING_SETTINGS`): taken from this frame, every default when none is given. */
  streaming?: WorldStreaming
  /** The HLOD cell the view shows alone or over the rest (`world.diagnostic.hlodCell`), none when
   *  absent (`../hlod/hlodSolo.ts`). */
  hlodCell?: HlodCellView | null
  /** The world's streaming sources and what hears its cells (`world.partition()`): absent, the
   *  camera streams alone and nothing is told. */
  partition?: PartitionFeed
}

/** Structurally a `FrameBudget`, kept internal. */
/** A frame's page budget: `admits()` says if it has room, `spend()` takes one. */
export type CellBudget = {
  /** Whether the frame has room for one more page. */
  admits(): boolean
  /** Takes one page from the frame's room. */
  spend(): void
}

/** Kept internal as a frame's: the streamer's verified read, the decodes, the catalogue; and, for
 *  a partition joining a running session (`running`), the session's growth and update. */
export type CellPrimeIo = Pick<
  CellFrameIo,
  'decode' | 'decodePage' | 'admit' | 'forget' | 'streaming' | 'partition'
> & {
  /** Reads `url` through the streamer, at `priority` when given; a failed read throws. */
  read(url: string, priority?: number): Promise<Uint8Array>
  /** The session a partition joins, whose engines read the rows already — those it shares with
   *  another placement of its model among them (`PartitionCells.placement`): they grow in place
   *  under its growth (`grow`) and the rows written are told it (`update`), as at any frame.
   *  Absent at an open: the engines read the rows whole once they are placed. */
  running?: Required<Pick<CellFrameIo, 'grow' | 'update'>>
}

/** Runs `frame` from `eye` to completion on an unbounded budget, as the initial load — no cell held
 *  back from loading —, what it asks read through `io.read` — a failure throws, the open fails —,
 *  each round waiting on the reads and the `decodes` it asked, under the running session's growth
 *  and update when it joins one (`running`); the bytes read. */
export async function primeFrames(
  eye: ArrayLike<number>,
  io: CellPrimeIo,
  frame: (eye: ArrayLike<number>, io: CellFrameIo, budget: CellBudget) => boolean,
  decodes: () => readonly Promise<unknown>[],
) {
  let bytes = 0
  const landed = new Map<string, Uint8Array>(),
    reads: Promise<void>[] = []
  const read = (url: string, priority?: number) =>
    io.read(url, priority).then((got) => void ((bytes += got.byteLength), landed.set(url, got)))
  const port: CellFrameIo = {
    ...io,
    bytes: (url: string) => landed.get(url),
    failed: () => false,
    request(urls: readonly string[], priority?: number) {
      for (const url of urls) if (!landed.has(url)) reads.push(read(url, priority))
    },
    update: io.running?.update ?? (() => {}),
    grow: io.running?.grow,
    initialLoad: true,
  }
  for (;;) {
    const later = frame(eye, port, { admits: () => true, spend() {} })
    const waits = [...reads.splice(0), ...decodes()]
    if (!later && !waits.length) break
    await Promise.all(waits)
  }
  return bytes
}
