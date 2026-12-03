import { DEFAULT_PAGE_WORKERS } from './engine/common.ts'
import { configurePageWorkers } from '../geometry/work/host.ts'
import type { ExplorerScene } from './prepare.ts'
import { createPageStreamer, type PageStreaming } from '../geometry/streaming/pageStreamer.ts'
import { createPageCache } from '../geometry/streaming/pageCache.ts'
import { asIndices } from '../geometry/streaming/indexView.ts'
import type { PageQueue } from '../geometry/streaming/types.ts'
import { createDiagnosticChannel } from '../diagnostic/events/channel.ts'
import type { Engine } from './engine/types.ts'
import type { MeasuredWorldOptions } from './options.ts'
import {
  indexManifestBundles,
  indexManifestObjects,
  indexManifestPages,
} from '../scene/manifestPageIndex.ts'
import type { ClusterManifest } from '../../../sdk-core/src/contracts/geometry.ts'
import type { PartitionCells } from '../geometry/partition/cells.ts'
import type { WorldRootsHold } from '../geometry/hlod/worldRoots.ts'

type Progress = (phase: string, completed: number, total: number, message: string) => void

/** Hears a page read of the session that failed, once — when it is given up, or, tried without
 *  end, at its first failure —: its detail and how many reads fail now (`streamFailed`). */
type Stalled = (detail: string, failedPages: number, givenUp: boolean) => void

/** The index pages a session preloads whole (`preload: 'all'`), by url: read by its queue's batch
 *  request (`streamer`), through the page cache, each as it lands; none otherwise. */
async function preloaded(
  streamer: PageStreaming,
  pages: readonly { url: string }[],
  preload: MeasuredWorldOptions['preload'],
  progress: Progress,
) {
  const indices = new Map<string, Uint32Array>()
  if (preload !== 'all') {
    progress('pages', 0, pages.length, 'Hierarchy ready · pages on demand')
    return indices
  }
  const urls = pages.map((page) => page.url)
  await streamer.request(urls, {
    signal: streamer.signal,
    onPage(url, bytes) {
      indices.set(url, asIndices(bytes))
      progress('pages', indices.size, urls.length, 'Reading and checking exact and LOD pages')
    },
  })
  return indices
}

/** The session's page sources: its queue at once (`streamer`), which its scene loads through, and
 *  the rest once the pages it preloads have landed (`sources`), among them the page cache the queue
 *  reads through (`pageCache`) and the index pages preloaded (`indices`). A read that fails is told
 *  to `stalled` once: when it is given up (`givenUp`), or, waiting on a cause that may pass or tried
 *  without end, at its first failure. */
export function openExplorerPageSources(
  metadata: ClusterManifest,
  options: MeasuredWorldOptions,
  base: string,
  signal: AbortSignal | undefined,
  /** The session's engine, once built: the one an evicted page is dropped from. */
  engine: () => Engine | undefined,
  diagnosticChannel: ReturnType<typeof createDiagnosticChannel>,
  progress: Progress,
  stalled: Stalled = () => {},
  /** How many times a read that failed by a cause that would fail again is tried again before its
   *  page is given up, read at each failure (`streamingRetryCount`): the session's setting, written
   *  in place. A cause that may pass never gives a page up. */
  numRetries?: () => number,
) {
  const { pages, geometryPages, pageIdByUrl } = indexManifestPages(metadata)
  const bundles = indexManifestBundles(metadata)
  // The page worker pool never exceeds the already-in-force transfer admission.
  configurePageWorkers(options.pageFetchWorkers ?? DEFAULT_PAGE_WORKERS)
  // The one cache every reader of the session shares — its world's, kept across a device loss, or
  // the session's own —: the texture levels are held among its pages, their files read through
  // it (`createTextureLevelReader`). The session's own cache ends with it: emptied, as the
  // session closes.
  const pageCache = options.pageCache ?? createPageCache()
  if (!options.pageCache) signal?.addEventListener('abort', () => pageCache.clear(), { once: true })
  const streamer = createPageStreamer([...pages, ...geometryPages, ...bundles], base, {
    cache: pageCache,
    signal,
    workerCount: options.pageFetchWorkers ?? DEFAULT_PAGE_WORKERS,
    onEvict: (url) => engine()?.dropPage(url),
    maxTransferBytes: options.maxPageTransferBytes,
    onDiagnostic:
      diagnosticChannel.detail === 'trace' && diagnosticChannel.enabled
        ? diagnosticChannel.emit
        : undefined,
    onStalled: ({ key, cause, givenUp }) =>
      stalled(`${key}: ${String(cause)}`, streamer.stats().failed, givenUp),
    numRetries,
    objectOf: indexManifestObjects(metadata),
  })
  const preload = options.preload ?? 'visible'
  const sources = preloaded(streamer, pages, preload, progress).then((indices) => ({
    ...{ pages, geometryPages, pageIdByUrl, preload, streamer, pageCache, indices },
  }))
  return { streamer, sources }
}

/** What a session reads its pages through, once those it preloads have landed
 *  (`openExplorerPageSources`). */
export type ExplorerPageSources = Awaited<ReturnType<typeof openExplorerPageSources>['sources']>

/** `partitions`' index pages catalogued by `streamer`, and the world roots bound to it. */
export function holdPartitions(
  streamer: PageQueue,
  partitions: readonly PartitionCells[],
  worldRoots: readonly WorldRootsHold[],
) {
  streamer.admit(partitions.flatMap((cells) => cells.pages))
  for (const roots of worldRoots) roots.bind(streamer)
}

/** The scene the session draws — `given`, else the one `load` reads —, read through `streamer`:
 *  its partitions' index pages catalogued, and its world roots bound to the queue. */
export async function sceneThrough<T extends Pick<ExplorerScene, 'partitions' | 'worldRoots'>>(
  streamer: PageQueue,
  given: T | undefined,
  load: () => Promise<T>,
) {
  const scene = given ?? (await load())
  holdPartitions(streamer, scene.partitions, scene.worldRoots)
  return scene
}

/** What an opening keeps of the scene source its load builds, into `owned`, while `opening` runs;
 *  one that lands after the opening failed is released at once (`release`) — the failure path ran
 *  already, no one else would — and once: the source it released stays named, never released
 *  twice. */
export function openingKeeps<T>(
  owned: { source?: T },
  opening: AbortSignal,
  release: (source: T) => void,
) {
  return (source: T) => {
    if (!opening.aborted) return void (owned.source = source)
    if (source === owned.source) return
    owned.source = source
    release(source)
  }
}
